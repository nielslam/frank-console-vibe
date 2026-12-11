import { plural } from './plural';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, combineLatest } from 'rxjs';
import { FrankApi } from './frank-api';
import { MessageAction, MessageActionDialog } from './message-action-dialog';
import {
  DATE_FILTERS,
  PAGE_SIZES,
  StoreField,
  StoreList,
  StoreLocation,
  StoreQuery,
  StoredMessage,
  TEXT_FILTERS,
  describeStore,
  readQuery,
  storePath,
  truncate,
  writeQuery,
} from './message-store';
import { MessageStoreApi, failureText, isDenied, locationFrom } from './message-store-api';
import { Icon } from './wearefrank/icon';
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

type Pending =
  | { kind: 'resend'; ids: string[] }
  | { kind: 'delete'; ids: string[] }
  | { kind: 'move'; ids: string[]; target: string };

@Component({
  selector: 'app-message-store-list',
  imports: [DatePipe, Icon, MessageActionDialog, RouterLink, StatusChip],
  templateUrl: './message-store-list.html',
  styleUrl: './message-store.css',
})
export class MessageStoreList implements OnInit {
  private readonly store = inject(MessageStoreApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly permissions = inject(FrankApi).permissions;
  private request?: Subscription;

  protected readonly textFilters = TEXT_FILTERS;
  protected readonly dateFilters = DATE_FILTERS;
  protected readonly pageSizes = PAGE_SIZES;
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
    const pending = this.pending();
    const location = this.location();
    if (!pending || !location) return null;
    const count = pending.ids.length;
    const many = count === 1 ? 'this message' : `these ${count} messages`;
    const base = {
      source: this.sourceRows(location),
      messages: pending.ids,
    };
    if (pending.kind === 'resend')
      return {
        ...base,
        title: count === 1 ? 'Resend message' : `Resend ${count} messages`,
        consequence: `Frank offers ${many} to adapter “${location.adapter}” again. The full processing, including sending to other systems, is run again. If it succeeds, the message disappears from the error store.`,
        confirmLabel: 'Resend',
      };
    if (pending.kind === 'delete')
      return {
        ...base,
        title: count === 1 ? 'Delete message' : `Delete ${count} messages`,
        consequence: `Frank permanently deletes ${many} from the error store. This cannot be undone; download the message first if you want to keep it.`,
        confirmLabel: 'Delete permanently',
        danger: true,
      };
    return {
      ...base,
      title: `Move to ${describeStore({ source: 'receivers', processState: pending.target }).title}`,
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
        this.load();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.notice.set({ tone: 'danger', text: failureText(error, 'The action') });
        this.load();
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
    return [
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
