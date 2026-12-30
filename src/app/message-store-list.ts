import { plural } from './plural';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable, Subscription, combineLatest, of, switchMap, map } from 'rxjs';
import { ClusterService } from './cluster';
import {
  ErrorGroup,
  GROUP_LOAD_LIMIT,
  GROUP_PAGE_SIZE,
  groupMessages,
  uniqueMessages,
} from './error-groups';
import { ViewMode } from './settings/view-mode';
import { FrankApi } from './frank-api';
import { MessageAction, MessageActionDialog } from './message-action-dialog';
import { messageImpact, withInstances, withStage } from './impact';
import {
  DATE_FILTERS,
  PAGE_SIZES,
  StoreField,
  StoreList,
  StoreLocation,
  StoreQuery,
  StoredMessage,
  TEXT_FILTERS,
  bannerStatus,
  describeStore,
  readQuery,
  storePath,
  truncate,
  writeQuery,
} from './message-store';
import { MessageStoreApi, failureText, isDenied, locationFrom } from './message-store-api';
import {
  FfButton,
  FfCheckbox,
  FfCode,
  FfEmptyState,
  FfFormField,
  FfPageBanner,
  FfPanel,
  FfSelect,
  FfTable,
  FfTableCell,
  FfTableContainer,
  FfTableHeaderCell,
  FfTableHeaderRow,
  FfTableRow,
  FfTextInput,
  FfToggle,
} from '@frankframework/ui-angular';
import type { SelectOption } from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';
import { StatusChip } from './wearefrank/status-chip';

/** Kolommen in vaste volgorde; `position` en de selectie staan er altijd. */
const COLUMNS: ReadonlyArray<{ property: keyof StoredMessage; label: string; date?: boolean }> = [
  { property: 'insertDate', label: 'Time', date: true },
  { property: 'id', label: 'Storage ID' },
  { property: 'originalId', label: 'Original message ID' },
  { property: 'correlationId', label: 'Correlation ID' },
  { property: 'type', label: 'Type' },
  { property: 'host', label: 'Host' },
  { property: 'label', label: 'Label' },
  { property: 'expiryDate', label: 'Expires', date: true },
  { property: 'comment', label: 'Comment' },
];
const HIDDEN_BY_DEFAULT = ['type', 'host', 'expiryDate', 'originalId'];

/** Groep waarop een bulkactie werkt; alleen reden en aantal, nooit payload. */
interface PendingGroup {
  reason: string;
  basis: number;
}

type Pending = (
  | { kind: 'resend'; ids: string[] }
  | { kind: 'delete'; ids: string[] }
  | { kind: 'move'; ids: string[]; target: string }
) & { group?: PendingGroup };

/** Geladen berichten voor 'Load all', met de query waarvoor ze gelden. */
interface LoadedAll {
  key: string;
  messages: StoredMessage[];
  total: number;
}

@Component({
  selector: 'app-message-store-list',
  imports: [
    DatePipe,
    FfButton,
    FfCheckbox,
    FfCode,
    FfEmptyState,
    FfFormField,
    FfPageBanner,
    FfPanel,
    FfSelect,
    FfTable,
    FfTableCell,
    FfTableContainer,
    FfTableHeaderCell,
    FfTableHeaderRow,
    FfTableRow,
    FfTextInput,
    FfToggle,
    Icon,
    MessageActionDialog,
    NgTemplateOutlet,
    PageHeader,
    RouterLink,
    StatusChip,
  ],
  templateUrl: './message-store-list.html',
  styleUrl: './message-store.css',
})
export class MessageStoreList implements OnInit {
  private readonly store = inject(MessageStoreApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly frank = inject(FrankApi);
  private readonly permissions = this.frank.permissions;
  private readonly cluster = inject(ClusterService);
  private readonly view = inject(ViewMode);
  private loadAllRequest?: Subscription;
  private request?: Subscription;

  protected readonly textFilters = TEXT_FILTERS;
  protected readonly dateFilters = DATE_FILTERS;
  protected readonly sortOptions: SelectOption[] = [
    { value: 'DESC', label: 'Newest first' },
    { value: 'ASC', label: 'Oldest first' },
  ];
  protected readonly sizeOptions: SelectOption[] = PAGE_SIZES.map((size) => ({
    value: String(size),
    label: String(size),
  }));
  protected readonly bannerStatus = bannerStatus;
  protected readonly truncate = truncate;

  readonly location = signal<StoreLocation | null>(null);
  readonly query = signal<StoreQuery>(readQuery({ get: () => null }));
  readonly fields = signal<StoreField[]>([]);
  readonly data = signal<StoreList | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly denied = signal(false);
  readonly notice = signal<{
    tone: 'success' | 'warn' | 'danger';
    text: string;
    details?: string[];
  } | null>(null);
  readonly selected = signal<ReadonlySet<string>>(new Set());
  readonly busy = signal(false);
  readonly pending = signal<Pending | null>(null);
  /** `?groupBy=`: 'error', 'none' of leeg (standaard: aan in Simple voor foutopslag). */
  readonly groupParam = signal<string | null>(null);
  /** `?group=`: hash van de gekozen handtekening. */
  readonly groupHash = signal<string | null>(null);
  readonly loadedAll = signal<LoadedAll | null>(null);
  readonly loadingAll = signal(false);
  protected readonly groupLimit = GROUP_LOAD_LIMIT;

  readonly grouping = computed(() => {
    const param = this.groupParam();
    if (param === 'error') return true;
    if (param === 'none') return false;
    return this.errorStore() && this.view.simple();
  });
  /** Basis voor de groepering: alle geladen berichten voor deze query, anders de huidige pagina. */
  readonly groupBasis = computed(() => {
    const all = this.loadedAll();
    if (all && all.key === this.queryKey()) return { messages: all.messages, all: true };
    return { messages: this.data()?.messages ?? [], all: false };
  });
  readonly groups = computed<ErrorGroup[]>(() =>
    this.grouping() ? groupMessages(this.groupBasis().messages) : [],
  );
  readonly activeGroup = computed(
    () => this.groups().find((group) => group.hash === this.groupHash()) ?? null,
  );
  /** Totaal volgens de server voor deze filters; om nooit volledige dekking te suggereren. */
  readonly groupTotal = computed(() => this.data()?.recordsFiltered ?? 0);
  readonly groupCovers = computed(() => this.groupBasis().messages.length >= this.groupTotal());
  readonly loadAllCount = computed(() => Math.min(this.groupTotal(), GROUP_LOAD_LIMIT));
  /** Naam van de instantie voor bevestigingen; in een cluster het gekozen member. */
  readonly instance = computed(() =>
    this.cluster.active() && this.cluster.selected()
      ? this.cluster.label(this.cluster.selected())
      : this.frank.instanceName(),
  );
  private readonly queryKey = computed(() => {
    const location = this.location();
    const query = this.query();
    return location ? JSON.stringify([storePath(location), query.filters, query.sort]) : '';
  });

  readonly description = computed(() => {
    const location = this.location();
    return location ? describeStore(location) : null;
  });
  readonly can = (name: string) => this.permissions().has(name);
  /** Herstelacties bestaan alleen voor receivers; pipes hebben enkel een auditlog. */
  readonly receiverStore = computed(() => this.location()?.source === 'receivers');
  readonly errorStore = computed(
    () => this.receiverStore() && this.location()?.processState === 'Error',
  );
  readonly targetStates = computed(() =>
    this.receiverStore() ? Object.values(this.data()?.targetStates ?? {}).map((s) => s.name) : [],
  );
  readonly columns = computed(() => {
    // Toon alleen kolommen die deze opslag kent, in de volgorde van COLUMNS.
    const known = new Set(this.fields().map((field) => field.property));
    return COLUMNS.filter((column) => !known.size || known.has(column.property));
  });
  readonly visibleColumns = computed(() => {
    const hidden = this.hiddenColumns();
    return this.columns().filter((column) => !hidden.has(column.property));
  });
  readonly hiddenColumns = computed(
    () => new Set(this.query().hidden.length ? this.query().hidden : HIDDEN_BY_DEFAULT),
  );
  readonly activeFilters = computed(() => Object.keys(this.query().filters).length);
  readonly pageIds = computed(() => (this.data()?.messages ?? []).map((message) => message.id));
  readonly allSelected = computed(
    () => this.pageIds().length > 0 && this.pageIds().every((id) => this.selected().has(id)),
  );
  readonly range = computed(() => {
    const data = this.data();
    if (!data || !data.messages.length) return null;
    const first = data.skipMessages + 1;
    return {
      first,
      last: data.skipMessages + data.messages.length,
      filtered: data.recordsFiltered,
    };
  });
  readonly lastPage = computed(() =>
    Math.max(1, Math.ceil((this.data()?.recordsFiltered ?? 0) / this.query().size)),
  );
  readonly dialog = computed<MessageAction | null>(() => {
    const action = this.dialogText();
    const pending = this.pending();
    const location = this.location();
    if (!action || !pending || !location) return null;
    const impact = messageImpact({
      action: pending.kind,
      count: pending.ids.length,
      store: `${location.processState} store of ${location.sourceName}`,
      target: pending.kind === 'move' ? pending.target : undefined,
    });
    return {
      ...action,
      impact: withInstances(
        withStage(impact, {
          stage: this.frank.stage(),
          destructive: pending.kind === 'delete',
          name: location.adapter,
        }),
        this.cluster.active() ? [this.instance()] : [],
      ),
    };
  });

  private readonly dialogText = computed<MessageAction | null>(() => {
    const pending = this.pending();
    const location = this.location();
    if (!pending || !location) return null;
    const count = pending.ids.length;
    const group = pending.group;
    const many = group
      ? `all ${count} ${count === 1 ? 'message' : 'messages'} in this error group`
      : count === 1
        ? 'this message'
        : `these ${count} messages`;
    const rows = this.sourceRows(location);
    if (group)
      rows.push(
        { label: 'Error group', value: group.reason },
        {
          label: 'Scope',
          value: `${count} of ${plural(group.basis, 'loaded message')} (${this.groupTotal()} in storage for these filters)`,
        },
      );
    const base = {
      source: rows,
      messages: pending.ids,
    };
    const suffix = group ? ` in group (${count})` : count === 1 ? ' message' : ` ${count} messages`;
    if (pending.kind === 'resend')
      return {
        ...base,
        title: group
          ? `Resend ${count} messages in group`
          : count === 1
            ? 'Resend message'
            : `Resend ${count} messages`,
        consequence: `Frank offers ${many} to adapter “${location.adapter}” again. The full processing, including sending to other systems, is run again. If it succeeds, the message disappears from the error store.`,
        confirmLabel: 'Resend',
      };
    if (pending.kind === 'delete')
      return {
        ...base,
        title: group
          ? `Delete ${count} messages in group`
          : count === 1
            ? 'Delete message'
            : `Delete ${count} messages`,
        consequence: `Frank permanently deletes ${many} from the error store. This cannot be undone; download the message first if you want to keep it.`,
        confirmLabel: 'Delete permanently',
        danger: true,
      };
    return {
      ...base,
      title: `Move${group ? suffix : ''} to ${describeStore({ source: 'receivers', processState: pending.target }).title}`,
      consequence: `Frank moves ${many} from “${location.processState}” to “${pending.target}”.${
        location.processState === 'InProcess'
          ? ' Messages may still be processed in the background.'
          : ''
      }${pending.target === 'Available' ? ' The receiver then picks them up again for processing.' : ''}`,
      confirmLabel: 'Move',
    };
  });

  ngOnInit(): void {
    // Melding na een actie vanuit de berichtdetails (navigatiestatus, niet in de URL).
    const notice = (history.state as { notice?: unknown } | null)?.notice;
    if (typeof notice === 'string') this.notice.set({ tone: 'success', text: notice });
    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(([params, query]) => {
        const location = locationFrom(params);
        const changed =
          !location || !this.location() || storePath(location) !== storePath(this.location()!);
        this.location.set(location);
        this.query.set(readQuery(query));
        this.groupParam.set(query.get('groupBy'));
        this.groupHash.set(query.get('group'));
        if (!location) return;
        if (changed) {
          this.selected.set(new Set());
          this.fields.set([]);
          this.loadFields(location);
        }
        this.load();
      });
  }

  load(): void {
    const location = this.location();
    if (!location) return;
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set('');
    this.request = this.store
      .list(location, this.query())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => {
          this.data.set(data);
          if (data.fields?.length && !this.fields().length) this.fields.set(data.fields);
          // Selectie beperken tot berichten die nog bestaan op deze pagina.
          const ids = new Set(data.messages.map((m) => m.id));
          this.selected.update((current) => new Set([...current].filter((id) => ids.has(id))));
          this.loading.set(false);
          this.denied.set(false);
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.denied.set(isDenied(error));
          this.error.set(failureText(error, 'Fetching the message list'));
        },
      });
  }

  applyFilters(form: HTMLFormElement, event: Event): void {
    event.preventDefault();
    const values = new FormData(form);
    const filters: Record<string, string> = {};
    for (const [name, value] of values.entries()) {
      const text = String(value).trim();
      if (text) filters[name] = text;
    }
    this.navigate({ ...this.query(), filters, page: 1 });
  }

  clearFilters(): void {
    this.navigate({ ...this.query(), filters: {}, page: 1 });
  }

  goToPage(page: number): void {
    this.navigate({ ...this.query(), page: Math.min(Math.max(1, page), this.lastPage()) });
  }

  changeSize(value: string): void {
    this.navigate({ ...this.query(), size: Number(value), page: 1 });
  }

  changeSort(value: string): void {
    this.navigate({ ...this.query(), sort: value === 'ASC' ? 'ASC' : 'DESC', page: 1 });
  }

  toggleColumn(property: string, visible: boolean): void {
    const hidden = new Set(this.hiddenColumns());
    if (visible) hidden.delete(property);
    else hidden.add(property);
    // Een lege set zou de standaard herstellen; '-' betekent expliciet alles zichtbaar.
    this.navigate({ ...this.query(), hidden: hidden.size ? [...hidden] : ['-'] });
  }

  toggle(id: string, checked: boolean): void {
    this.selected.update((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  toggleAll(checked: boolean): void {
    this.selected.set(checked ? new Set(this.pageIds()) : new Set());
  }

  ask(pending: Pending): void {
    if (!pending.ids.length || this.busy()) return;
    this.pending.set(pending);
  }

  confirm(): void {
    const pending = this.pending();
    const location = this.location();
    this.pending.set(null);
    if (!pending || !location) return;
    // Was de groepering gebaseerd op 'Load all', laad dan na de actie opnieuw alles.
    const reloadAll = this.groupBasis().all;
    const after = () => {
      this.load();
      if (reloadAll) this.loadAll();
    };
    this.busy.set(true);
    this.notice.set(null);
    const request =
      pending.kind === 'resend'
        ? this.store.resend(location, pending.ids)
        : pending.kind === 'delete'
          ? this.store.remove(location, pending.ids)
          : this.store.move(location, pending.ids, pending.target);
    const verb =
      pending.kind === 'resend'
        ? 'resent'
        : pending.kind === 'delete'
          ? 'deleted'
          : `moved to ${pending.target}`;
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: ({ failures }) => {
        this.busy.set(false);
        this.selected.set(new Set());
        this.loadedAll.set(null);
        this.notice.set(
          failures.length
            ? {
                tone: 'warn',
                text: `${pending.ids.length - failures.length} of ${plural(pending.ids.length, 'message')} ${verb}. Frank reported errors for the other messages:`,
                details: failures,
              }
            : {
                tone: 'success',
                text: `${pending.ids.length === 1 ? 'Message' : pending.ids.length + ' messages'} ${verb}. The list below comes from the next server check.`,
              },
        );
        after();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.loadedAll.set(null);
        this.notice.set({ tone: 'danger', text: failureText(error, 'The action') });
        after();
      },
    });
  }

  setGrouping(on: boolean): void {
    this.selected.set(new Set());
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { groupBy: on ? 'error' : 'none', group: null },
      queryParamsHandling: 'merge',
    });
  }

  openGroup(hash: string | null): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { groupBy: 'error', group: hash },
      queryParamsHandling: 'merge',
    });
  }

  /** Bulkactie op een hele groep, via dezelfde bevestiging en rechten als de selectie. */
  askGroup(group: ErrorGroup, kind: 'resend' | 'delete' | 'move', target = ''): void {
    const meta = { reason: group.reason, basis: this.groupBasis().messages.length };
    const ids = [...group.ids];
    this.ask(kind === 'move' ? { kind, ids, target, group: meta } : { kind, ids, group: meta });
  }

  /** Haalt alle berichten voor deze filters op (tot GROUP_LOAD_LIMIT), pagina voor pagina. */
  loadAll(): void {
    const location = this.location();
    if (!location || this.loadingAll()) return;
    const key = this.queryKey();
    const query = this.query();
    const wanted = this.loadAllCount();
    const pages = Math.max(1, Math.ceil(wanted / GROUP_PAGE_SIZE));
    const collected: StoredMessage[] = [];
    const fetchPage = (page: number): Observable<StoreList> =>
      this.store.list(location, { ...query, size: GROUP_PAGE_SIZE, page }).pipe(
        switchMap((data) => {
          collected.push(...data.messages);
          const done =
            page >= pages || !data.messages.length || collected.length >= GROUP_LOAD_LIMIT;
          return done ? of(data) : fetchPage(page + 1);
        }),
      );
    this.loadAllRequest?.unsubscribe();
    this.loadingAll.set(true);
    this.loadAllRequest = fetchPage(1)
      .pipe(
        map((data) => data.recordsFiltered),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe({
        next: (total) => {
          this.loadingAll.set(false);
          this.loadedAll.set({
            key,
            messages: uniqueMessages(collected).slice(0, GROUP_LOAD_LIMIT),
            total,
          });
        },
        error: (error: HttpErrorResponse) => {
          this.loadingAll.set(false);
          this.notice.set({ tone: 'danger', text: failureText(error, 'Loading all messages') });
        },
      });
  }

  downloadSelection(): void {
    const location = this.location();
    const ids = [...this.selected()];
    if (!location || !ids.length) return;
    this.busy.set(true);
    this.store
      .downloadZip(location, ids)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.notice.set({
            tone: 'success',
            text: `${plural(ids.length, 'message')} downloaded as ZIP.`,
          });
        },
        error: (error: HttpErrorResponse) => {
          this.busy.set(false);
          this.notice.set({ tone: 'danger', text: failureText(error, 'Downloading') });
        },
      });
  }

  stateTitle(state: string): string {
    return describeStore({ source: 'receivers', processState: state }).title;
  }

  cell(message: StoredMessage, property: keyof StoredMessage): string {
    const value = message[property];
    return value == null || value === '' ? '—' : String(value);
  }

  statusLink(location: StoreLocation) {
    return { configuration: location.configuration, adapter: location.adapter };
  }

  private sourceRows(location: StoreLocation) {
    const instance = this.instance();
    return [
      ...(instance ? [{ label: 'Instance', value: instance }] : []),
      { label: 'Configuration', value: location.configuration },
      { label: 'Adapter', value: location.adapter },
      { label: location.source === 'pipes' ? 'Pipe' : 'Receiver', value: location.sourceName },
      { label: 'Storage', value: `${describeStore(location).title} (${location.processState})` },
    ];
  }

  private loadFields(location: StoreLocation): void {
    if (!this.can('getFields')) return;
    this.store
      .fields(location)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (fields) => this.fields.set(fields), error: () => undefined });
  }

  private navigate(query: StoreQuery): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: writeQuery(query),
      queryParamsHandling: 'merge',
    });
  }
}
