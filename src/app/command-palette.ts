import { HttpClient } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { FfButton, FfKbd } from '@frankframework/ui-angular';
import { Observable, Subscription, finalize, forkJoin, from } from 'rxjs';
import { Aggregator } from './aggregator';
import { ALL_MEMBERS, ClusterService, MEMBER_CONTEXT, POLL_INTERVAL, memberHost } from './cluster';
import { ConfigurationsApi } from './configurations-api';
import { Confirmation, ConfirmDialog } from './confirm-dialog';
import { FrankApi } from './frank-api';
import {
  Impact,
  adapterImpact,
  loadingImpact,
  reloadImpact,
  unknownImpact,
  withInstances,
  withStage,
} from './impact';
import { ImpactData } from './impact-data';
import { PaletteAction, buildActions, confirmationFor, mutating } from './palette-actions';
import { RecentItems, recentEntries } from './recent-items';
import { Watchlist } from './watchlist';
import { RecentTargets } from './recent-targets';
import { SettingsService } from './settings/settings.service';
import { Icon } from './wearefrank/icon';
import { GROUPS, SearchResult, SearchSource, buildIndex, search } from './search-index';

interface AdapterSummary {
  configuration: string;
  name: string;
  state?: string;
  receivers?: Array<{ name: string; transactionalStores?: Record<string, { name: string }> }>;
}

type Objects = Pick<SearchSource, 'configurations'> & {
  adapters?: ReadonlyArray<
    NonNullable<SearchSource['adapters']>[number] & {
      state?: string;
      instance?: { key: string; label: string; memberId: string };
    }
  >;
};

@Component({
  selector: 'app-command-palette',
  imports: [ConfirmDialog, FfButton, FfKbd, Icon],
  templateUrl: './command-palette.html',
  styleUrl: './command-palette.css',
  host: { '(document:keydown)': 'shortcut($event)' },
})
export class CommandPalette {
  private readonly http = inject(HttpClient);
  private readonly api = inject(FrankApi);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly recent = inject(RecentTargets);
  private readonly cluster = inject(ClusterService);
  private readonly aggregator = inject(Aggregator);
  private readonly visits = inject(RecentItems);
  private readonly watchlist = inject(Watchlist);
  private readonly settings = inject(SettingsService);
  private readonly configurationsApi = inject(ConfigurationsApi);
  private readonly impactData = inject(ImpactData);
  /** All instances: namen uit de gedeelde aggregator, elke adapter met zijn instantie. */
  private readonly aggregatedObjects = computed<Objects>(() => ({
    configurations: this.aggregator.configurations().map(({ name, type }) => ({ name, type })),
    adapters: this.aggregator.adapters().map((adapter) => ({
      configuration: adapter.configuration,
      name: adapter.name,
      state: adapter.state,
      receivers: (adapter.receivers ?? []).map((receiver) => receiver.name),
      stores: (adapter.receivers ?? []).flatMap((receiver) =>
        Object.values(receiver.transactionalStores ?? {}).map((store) => ({
          receiver: receiver.name,
          state: store.name,
        })),
      ),
      instance: adapter.instance
        ? {
            key: adapter.instance.memberKey,
            label: adapter.instance.memberLabel,
            memberId: adapter.instance.memberId,
          }
        : undefined,
    })),
  }));
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private request?: Subscription;
  private opener: HTMLElement | null = null;

  readonly environment = input<SearchSource['environment']>();
  readonly open = signal(false);
  readonly query = signal('');
  readonly active = signal(0);
  readonly loading = signal(false);
  readonly failed = signal(false);
  private readonly objects = signal<Objects>({});
  /** Muterende actie die op bevestiging wacht. */
  readonly pending = signal<{ action: PaletteAction; confirmation: Confirmation } | null>(null);
  readonly pendingMember = computed(() => {
    const action = this.pending()?.action;
    return action?.kind === 'adapter' ? (action.instance?.memberId ?? null) : null;
  });
  /** Uitkomst van de laatste actie, voorgelezen via role=status. */
  readonly notice = signal('');
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private readonly jobs = signal<NonNullable<SearchSource['jobs']>>([]);
  /** Koppelt de glyph uit de zoekindex aan het outline-iconenset van de navigatie. */
  protected iconName(glyph: string): string {
    return (
      (
        {
          '◷': 'status',
          '≋': 'logging',
          '▤': 'configurations',
          '◴': 'scheduler',
          '◉': 'monitors',
          '⚗': 'testing',
          '▥': 'stats',
          '▣': 'empty',
        } as Record<string, string>
      )[glyph] ?? 'grid'
    );
  }

  readonly shortcutLabel = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';

  private readonly instances = computed(() =>
    this.cluster.members().map((member) => ({
      key: this.cluster.key(member),
      label: this.cluster.label(member),
      host: member.attributes?.name ?? memberHost(member),
      address: member.address,
      version: member.attributes?.version,
    })),
  );

  readonly results = computed(() => {
    const permissions = this.api.permissions();
    const objects = this.cluster.aggregated() ? this.aggregatedObjects() : this.objects();
    const environment = this.environment();
    const selected = this.cluster.selected();
    const index = [
      ...buildIndex({
        permissions,
        environment,
        ...objects,
        jobs: this.jobs(),
        recent: this.recent.items(),
        visited: recentEntries(this.visits.visits(), permissions, this.instances()),
        instances: this.instances(),
      }),
      ...buildActions({
        can: (permission, memberId) => this.cluster.can(permission, memberId),
        environment: environment ? `${environment.instance} · ${environment.stage}` : '',
        adapters: (objects.adapters ?? []).map((adapter) => ({
          configuration: adapter.configuration,
          name: adapter.name,
          state: adapter.state,
          errorReceiver: adapter.stores?.find((store) => store.state === 'Error')?.receiver,
          instance: adapter.instance,
        })),
        // Zelfde bron als de objecten: alleen met leesrecht op adapterstatus bekend.
        configurations: permissions.has('getAdapters') ? objects.configurations : [],
        aggregated: this.cluster.aggregated(),
        view: this.settings.value('appearance.view')(),
        instances: this.instances(),
        pins: this.watchlist.pins(),
        current: this.cluster.aggregated()
          ? ALL_MEMBERS
          : selected
            ? this.cluster.key(selected)
            : '',
      }),
    ];
    return search(index, this.query());
  });
  readonly groups = computed(() =>
    GROUPS.map((name) => ({
      name,
      items: this.results().filter((result) => result.group === name),
    })).filter((group) => group.items.length),
  );
  readonly activeId = computed(() => this.results()[this.active()]?.id);

  // Namen bevatten spaties; een IDREF voor aria-activedescendant mag dat niet.
  optionId(result: SearchResult): string {
    return 'palette-opt-' + this.results().indexOf(result);
  }

  shortcut(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (this.open()) this.close();
      else this.show();
    }
  }

  show(): void {
    if (this.open()) return;
    this.opener = document.activeElement as HTMLElement | null;
    this.query.set('');
    // Direct leegmaken: de [value]-binding ziet '' niet altijd als wijziging.
    this.field().nativeElement.value = '';
    this.active.set(0);
    this.open.set(true);
    this.dialog().nativeElement.showModal();
    this.field().nativeElement.focus();
    this.load();
  }

  /** Openen met tekst die al getypt werd voordat het venster bestond. */
  showWith(text: string, submit = false): void {
    this.show();
    if (!text) return;
    this.field().nativeElement.value = text;
    this.changeQuery(text);
    const result = submit ? this.results()[0] : undefined;
    if (result) this.choose(result);
  }

  close(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.request?.unsubscribe();
    this.dialog().nativeElement.close();
    this.opener?.focus();
  }

  changeQuery(value: string): void {
    this.query.set(value);
    this.active.set(0);
  }

  key(event: KeyboardEvent): void {
    const count = this.results().length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (count)
        this.active.update(
          (index) => (index + (event.key === 'ArrowDown' ? 1 : -1) + count) % count,
        );
    } else if (event.key === 'Home' || event.key === 'End') {
      if (!count) return;
      event.preventDefault();
      this.active.set(event.key === 'Home' ? 0 : count - 1);
    } else if (event.key === 'Escape') {
      // Chrome wist anders eerst het zoekveld; Escape sluit altijd direct.
      event.preventDefault();
      this.close();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const result = this.results()[this.active()];
      if (result) this.choose(result);
    }
  }

  /** Opent een link of voert een actie uit; muterende acties eerst via de bevestiging. */
  choose(result: SearchResult, event?: MouseEvent): void {
    if (result.disabled) {
      event?.preventDefault();
      return;
    }
    const action = result.action;
    if (!action) return this.go(result.url, event);
    event?.preventDefault();
    if (action.kind === 'navigate') return this.go(action.url);
    this.opener = null;
    this.close();
    if (mutating(action)) {
      const confirmation = confirmationFor(
        action,
        this.cluster.active() ? '' : this.api.instanceName(),
      );
      if (confirmation) {
        this.pending.set({
          action,
          confirmation: { ...confirmation, impact: this.finish(action, loadingImpact()) },
        });
        void this.loadImpact(action);
      }
      return;
    }
    if (action.kind === 'pin') {
      const pinned = this.watchlist.isPinned(action.pin);
      if (pinned !== action.on) this.watchlist.toggle(action.pin);
      this.announce(
        action.on
          ? `Pinned ${action.pin.adapter} to Watching.`
          : `Unpinned ${action.pin.adapter} from Watching.`,
      );
    } else if (action.kind === 'refresh') window.location.reload();
    else if (action.kind === 'view') {
      this.settings.set('appearance.view', action.to);
      this.announce(`Switched to the ${action.to === 'simple' ? 'Simple' : 'Advanced'} view.`);
    } else if (action.kind === 'instance')
      void this.router.navigate([], {
        queryParams: { member: action.key },
        queryParamsHandling: 'merge',
      });
  }

  confirms(action: PaletteAction): boolean {
    return mutating(action);
  }

  private finish(action: PaletteAction, impact: Impact): Impact {
    if (action.kind !== 'adapter' && action.kind !== 'reload') return impact;
    const staged = withStage(impact, {
      stage: this.api.stage(),
      destructive: action.kind === 'reload' || action.verb === 'stop',
      name: action.kind === 'adapter' ? action.adapter : action.configuration,
    });
    return action.kind === 'adapter' && action.instance
      ? withInstances(staged, [action.instance.label])
      : staged;
  }

  /** Impactvoorbeeld voor de wachtende actie: verse adapterstatus en berichten in verwerking. */
  private async loadImpact(action: PaletteAction): Promise<void> {
    let impact: Impact;
    if (action.kind === 'adapter') {
      const memberId = action.instance?.memberId;
      const adapter = await this.impactData.adapter(action.configuration, action.adapter, memberId);
      const inProcess = adapter
        ? await this.impactData.inProcess(action.configuration, action.adapter, memberId)
        : null;
      impact = adapter
        ? adapterImpact({ adapter, action: action.verb, inProcess })
        : unknownImpact('the current adapter status could not be fetched.');
    } else if (action.kind === 'reload') {
      const adapters = await this.impactData.adapters();
      const inProcess = adapters
        ? await this.impactData.inProcessAll(
            adapters.filter((a) => a.configuration === action.configuration),
          )
        : null;
      impact = adapters
        ? reloadImpact({ configuration: action.configuration, adapters, inProcess })
        : unknownImpact('the adapter list could not be fetched.');
    } else return;
    const pending = this.pending();
    if (pending?.action !== action) return;
    this.pending.set({
      ...pending,
      confirmation: { ...pending.confirmation, impact: this.finish(action, impact) },
    });
  }

  cancelPending(): void {
    this.pending.set(null);
  }

  /** Voert de bevestigde actie uit met dezelfde calls en rechten als de knoppen op de schermen. */
  confirmPending(): void {
    const pending = this.pending();
    this.pending.set(null);
    if (!pending) return;
    const action = pending.action;
    let request: Observable<unknown>;
    let label: string;
    if (action.kind === 'adapter') {
      const memberId = action.instance?.memberId;
      if (!this.cluster.can('updateAdapter', memberId)) return;
      label = `${action.verb === 'stop' ? 'Stop' : 'Start'} adapter “${action.adapter}”`;
      const path =
        this.api.apiRoot +
        'configurations/' +
        encodeURIComponent(action.configuration) +
        '/adapters/' +
        encodeURIComponent(action.adapter);
      const body = { action: action.verb };
      // In 'All instances' gaat de actie naar het member van de rij, niet naar het sessiedoel.
      request = memberId
        ? from(
            this.cluster.forMember(memberId, () =>
              this.http.put(path, body, { observe: 'response', context: MEMBER_CONTEXT }),
            ),
          ).pipe(
            finalize(() => {
              this.aggregator.invalidate(memberId);
              void this.cluster.restore();
            }),
          )
        : this.http.put(path, body, { observe: 'response' });
    } else if (action.kind === 'reload') {
      if (!this.cluster.can('updateConfiguration')) return;
      label = `Reload configuration “${action.configuration}”`;
      request = this.configurationsApi.reload(action.configuration);
    } else return;
    this.announce(`${label}: sending…`);
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => this.announce(`${label}: Frank accepted the command.`),
      error: (error: { status?: number }) =>
        this.announce(
          `${label}: ` +
            (error.status === 403 ? 'Frank refused this action.' : 'the command failed.'),
        ),
    });
  }

  private announce(text: string): void {
    clearTimeout(this.noticeTimer);
    this.notice.set(text);
    this.noticeTimer = setTimeout(() => this.notice.set(''), 8000);
  }

  go(url: string, event?: MouseEvent): void {
    // Een gewone klik blijft in de app; Ctrl/Cmd-klik opent de directe link elders.
    if (event && (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0)) return;
    event?.preventDefault();
    this.opener = null;
    this.close();
    void this.router.navigateByUrl(url);
  }

  href(url: string): string {
    return '#' + url;
  }

  /** Alleen groep en naam van jobs; meldingen en jobdata blijven buiten de index. */
  private loadJobs(): void {
    if (!this.api.permissions().has('getSchedules')) {
      this.jobs.set([]);
      return;
    }
    this.http
      .get<{ jobs?: Record<string, Array<{ name: string; group?: string }>> }>(
        this.api.apiRoot + 'schedules',
      )
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) =>
          this.jobs.set(
            Object.entries(data.jobs ?? {}).flatMap(([group, jobs]) =>
              jobs.map((job) => ({ group: job.group ?? group, name: job.name })),
            ),
          ),
        error: () => this.jobs.set([]),
      });
  }

  private load(): void {
    if (this.cluster.aggregated()) {
      // Geen calls op een willekeurig sessiedoel: jobs zijn per instantie, adapters uit de aggregator.
      this.jobs.set([]);
      if (this.api.permissions().has('getAdapters')) void this.aggregator.refresh(POLL_INTERVAL);
      return;
    }
    this.loadJobs();
    if (!this.api.permissions().has('getAdapters')) {
      this.objects.set({});
      return;
    }
    this.loading.set(true);
    this.failed.set(false);
    this.request = forkJoin({
      configurations: this.http.get<Array<{ name: string; type?: string }>>(
        this.api.apiRoot + 'server/configurations',
      ),
      // Alleen receivers: berichten en payloads worden niet opgevraagd.
      adapters: this.http.get<Record<string, AdapterSummary>>(this.api.apiRoot + 'adapters', {
        params: { expanded: 'receivers' },
      }),
    })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: ({ configurations, adapters }) => {
          // Neem alleen namen over, zodat overige velden nooit in de index belanden.
          this.objects.set({
            configurations: configurations.map(({ name, type }) => ({ name, type })),
            adapters: Object.values(adapters).map((adapter) => ({
              configuration: adapter.configuration,
              name: adapter.name,
              state: adapter.state,
              receivers: (adapter.receivers ?? []).map((receiver) => receiver.name),
              stores: (adapter.receivers ?? []).flatMap((receiver) =>
                Object.values(receiver.transactionalStores ?? {}).map((store) => ({
                  receiver: receiver.name,
                  state: store.name,
                })),
              ),
            })),
          });
          this.loading.set(false);
        },
        error: () => {
          // Geweigerd of mislukt: oude namen niet doorzoekbaar laten.
          this.objects.set({});
          this.loading.set(false);
          this.failed.set(true);
        },
      });
  }
}
