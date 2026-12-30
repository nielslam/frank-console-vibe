import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { combineLatest, forkJoin, Subscription, timer } from 'rxjs';
import { FrankApi } from './frank-api';
import { StorageSource, describeStore, storePath } from './message-store';
import { Icon } from './wearefrank/icon';
import { StatusChip } from './wearefrank/status-chip';

interface Configuration {
  name: string;
  state: string;
}
interface Receiver {
  name: string;
  state: string;
  messages?: { received?: number; rejected?: number; retried?: number };
  threadCount?: number;
  maxThreadCount?: number;
  threadCountControllable?: boolean;
  transactionalStores?: Record<string, { name: string; numberOfMessages: number }>;
}
interface Pipe {
  name: string;
  hasMessageLog?: boolean;
  messageLogCount?: string | number;
  isSenderTransactionalStorage?: boolean;
}
interface Adapter {
  configuration: string;
  name: string;
  state: string;
  configured: boolean;
  started: boolean;
  description?: string | null;
  receivers?: Receiver[];
  messages?: Array<{ level: string; message: string; date: number }>;
  messagesProcessed?: number;
  messagesInError?: number;
  errorStoreMessageCount?: number;
  messageLogMessageCount?: number;
  pipes?: Pipe[];
}
interface Metric {
  name?: string;
  count: number;
  avg?: number;
  min?: number;
  max?: number;
}
interface AdapterStatistics {
  totalMessageProccessingTime?: Metric;
  receivers?: Array<{ name: string; messagesReceived?: number; messagesRetried?: number }>;
  durationPerPipe?: Metric[] | Record<string, Metric>;
  hourly?: Array<{ time: string; count: number }>;
}
type Lifecycle = 'start' | 'stop' | 'incthread' | 'decthread';
type Filter = '' | 'attention' | 'started' | 'stopped';

@Component({
  selector: 'app-adapter-status',
  imports: [DatePipe, Icon, RouterLink, StatusChip],
  templateUrl: './adapter-status.html',
  styleUrl: './adapter-status.css',
})
export class AdapterStatus implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly api = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private statisticsRequest?: Subscription;
  private statusRequest?: Subscription;

  readonly configurations = signal<Configuration[]>([]);
  readonly adapters = signal<Adapter[]>([]);
  readonly loaded = signal(false);
  readonly refreshing = signal(false);
  readonly loadedAt = signal<number | null>(null);
  private readonly now = signal(Date.now());
  readonly error = signal('');
  readonly notice = signal('');
  readonly configuration = signal('');
  readonly selected = signal('');
  readonly search = signal('');
  readonly filter = signal<Filter>('');
  readonly limit = signal(50);
  readonly activeAction = signal('');
  readonly statistics = signal<AdapterStatistics | null>(null);
  readonly statisticsLoading = signal(false);
  readonly statisticsError = signal('');
  readonly statisticsMode = signal(false);
  readonly permissions = this.api.permissions;
  readonly stale = computed(() => {
    const timestamp = this.loadedAt();
    return (
      this.loaded() && (!!this.error() || (timestamp !== null && this.now() - timestamp >= 120_000))
    );
  });
  readonly knownConfiguration = computed(() =>
    this.configurations().some((config) => config.name === this.configuration()),
  );
  readonly filteredAdapters = computed(() => {
    const query = this.search().trim().toLocaleLowerCase();
    return this.adapters().filter((adapter) => {
      if (this.configuration() && adapter.configuration !== this.configuration()) return false;
      if (this.statisticsMode() && adapter.name !== this.selected()) return false;
      if (this.filter() === 'attention' && !this.attention(adapter)) return false;
      if (this.filter() === 'started' && adapter.state !== 'started') return false;
      if (this.filter() === 'stopped' && adapter.state !== 'stopped') return false;
      return (
        !query ||
        [adapter.name, ...(adapter.receivers ?? []).map((receiver) => receiver.name)].some((name) =>
          name.toLocaleLowerCase().includes(query),
        )
      );
    });
  });
  readonly visibleAdapters = computed(() => {
    const matches = this.filteredAdapters();
    const page = matches.slice(0, this.limit());
    const selected = this.selectedAdapter();
    return selected && !page.includes(selected) && matches.includes(selected)
      ? [...page.slice(0, -1), selected]
      : page;
  });
  readonly selectedAdapter = computed(() =>
    this.adapters().find(
      (adapter) =>
        adapter.configuration === this.configuration() && adapter.name === this.selected(),
    ),
  );
  readonly pipeStats = computed(() => {
    const value = this.statistics()?.durationPerPipe;
    if (Array.isArray(value)) return value;
    return Object.entries(value ?? {}).map(([name, metric]) => ({ ...metric, name }));
  });

  ngOnInit(): void {
    timer(15_000, 15_000)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(() => this.now.set(Date.now()));
    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(([path, query]) => {
        const previous = this.selected();
        const configuration = path.get('configuration');
        const name = path.get('name');
        this.statisticsMode.set(!!(configuration && name));
        this.configuration.set(configuration ?? query.get('configuration') ?? '');
        this.selected.set(name ?? query.get('adapter') ?? '');
        this.search.set(name ? '' : (query.get('q') ?? ''));
        const state = query.get('state');
        this.filter.set(
          name
            ? ''
            : state === 'attention' || state === 'started' || state === 'stopped'
              ? state
              : '',
        );
        if (configuration && name && (previous !== name || !this.statistics())) {
          this.loadStatistics(configuration, name);
        }
      });
    this.refresh();
  }

  showMore(): void {
    this.limit.update((value) => value + 50);
  }

  chooseConfiguration(value: string): void {
    this.limit.set(50);
    this.updateQuery({ configuration: value || null, adapter: null });
  }

  changeSearch(value: string): void {
    this.search.set(value);
    this.limit.set(50);
    this.updateQuery({ q: value || null });
  }

  changeFilter(value: string): void {
    this.limit.set(50);
    this.updateQuery({ state: value || null });
  }

  toggleDetails(adapter: Adapter): void {
    const current = this.selectedAdapter();
    const closing =
      current?.configuration === adapter.configuration && current.name === adapter.name;
    this.updateQuery({
      configuration: adapter.configuration,
      adapter: closing ? null : adapter.name,
    });
  }

  attention(adapter: Adapter): boolean {
    return (
      !adapter.configured ||
      !adapter.started ||
      adapter.state !== 'started' ||
      (adapter.messagesInError ?? 0) > 0 ||
      (adapter.errorStoreMessageCount ?? 0) > 0 ||
      !!adapter.messages?.some((message) => ['WARN', 'ERROR'].includes(message.level)) ||
      !!adapter.receivers?.some((receiver) => receiver.state !== 'started')
    );
  }

  /** Opslag van een receiver in vaste volgorde: fouten eerst, dan wachtrijen, dan auditlog. */
  stores(receiver: Receiver) {
    const order = ['Error', 'Available', 'InProcess', 'Hold', 'Done'];
    return Object.values(receiver.transactionalStores ?? {}).sort(
      (a, b) => (order.indexOf(a.name) + 1 || 99) - (order.indexOf(b.name) + 1 || 99),
    );
  }

  storeLabel(state: string): string {
    return describeStore({ source: 'receivers', processState: state }).title;
  }

  storeLink(adapter: Adapter, source: StorageSource, name: string, state: string): string {
    return storePath({
      configuration: adapter.configuration,
      adapter: adapter.name,
      source,
      sourceName: name,
      processState: state,
    });
  }

  loggedPipes(adapter: Adapter): Pipe[] {
    return adapter.pipes?.filter((pipe) => pipe.hasMessageLog) ?? [];
  }

  /** Eerste foutopslag met berichten, voor de snelkoppeling in de adapterrij. */
  errorStore(adapter: Adapter): string | null {
    const receiver = adapter.receivers?.find(
      (r) => (r.transactionalStores?.['ERROR']?.numberOfMessages ?? 0) > 0,
    );
    return receiver ? this.storeLink(adapter, 'receivers', receiver.name, 'Error') : null;
  }

  warnings(adapter: Adapter) {
    return adapter.messages?.filter((message) => ['WARN', 'ERROR'].includes(message.level)) ?? [];
  }

  stateLabel(state: string): string {
    const labels: Record<string, string> = {
      started: 'Actief',
      stopped: 'Gestopt',
      starting: 'Starten…',
      stopping: 'Stoppen…',
      error: 'Fout',
      exception: 'Fout',
    };
    return labels[state] ?? state;
  }

  stateTone(state: string): 'good' | 'warn' | 'error' | 'neutral' {
    if (state === 'started') return 'good';
    if (state === 'error' || state === 'exception') return 'error';
    if (state === 'starting' || state === 'stopping') return 'warn';
    return 'neutral';
  }

  duration(value?: number): string {
    return value == null
      ? '—'
      : `${value.toLocaleString('nl-NL', { maximumFractionDigits: 2 })} ms`;
  }

  refreshAll(): void {
    this.refresh();
    if (this.statisticsMode()) this.loadStatistics(this.configuration(), this.selected());
  }

  refresh(): void {
    this.statusRequest?.unsubscribe();
    this.refreshing.set(true);
    this.statusRequest = forkJoin({
      configurations: this.http.get<Configuration[]>(this.api.apiRoot + 'server/configurations'),
      adapters: this.http.get<Record<string, Adapter>>(this.api.apiRoot + 'adapters', {
        params: { expanded: 'all' },
      }),
    })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: ({ configurations, adapters }) => {
          this.configurations.set(configurations);
          this.adapters.set(Object.values(adapters));
          this.loadedAt.set(Date.now());
          this.loaded.set(true);
          this.refreshing.set(false);
          this.error.set('');
        },
        error: (error: HttpErrorResponse) => {
          this.refreshing.set(false);
          this.error.set(
            `Adapterstatus kon niet worden geladen (${error.status || 'netwerkfout'}).`,
          );
        },
      });
  }

  control(adapter: Adapter, action: Lifecycle, receiver?: Receiver): void {
    const permission = receiver ? 'updateReceiver' : 'updateAdapter';
    if (!this.permissions().has(permission) || this.activeAction() || this.stale()) return;
    const target = receiver
      ? `receiver “${receiver.name}” van adapter “${adapter.name}”`
      : `adapter “${adapter.name}”`;
    const label: Record<Lifecycle, string> = {
      start: 'Start',
      stop: 'Stop',
      incthread: 'Verhoog het aantal threads van',
      decthread: 'Verlaag het aantal threads van',
    };
    if (!window.confirm(`${label[action]} ${target} in configuratie “${adapter.configuration}”?`))
      return;
    this.activeAction.set(target);
    this.notice.set('');
    const path =
      this.adapterPath(adapter.configuration, adapter.name) +
      (receiver ? '/receivers/' + encodeURIComponent(receiver.name) : '');
    this.http
      .put(path, { action }, { observe: 'response' })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.notice.set(
            'Frank heeft de opdracht geaccepteerd. De status hieronder komt uit de volgende servercontrole.',
          );
          this.refresh();
          // One delayed refresh covers asynchronous transitions without continuous polling.
          timer(900)
            .pipe(takeUntilDestroyed(this.destroy))
            .subscribe(() => {
              this.activeAction.set('');
              this.refresh();
            });
        },
        error: (error: HttpErrorResponse) => {
          this.activeAction.set('');
          this.notice.set(
            error.status === 403
              ? 'Frank heeft deze actie geweigerd.'
              : 'De opdracht kon niet worden uitgevoerd.',
          );
          this.refresh();
        },
      });
  }

  private loadStatistics(configuration: string, name: string): void {
    if (!this.permissions().has('getAdapterStatistics')) return;
    this.statisticsRequest?.unsubscribe();
    this.statistics.set(null);
    this.statisticsError.set('');
    this.statisticsLoading.set(true);
    this.statisticsRequest = this.http
      .get<AdapterStatistics>(this.adapterPath(configuration, name) + '/statistics')
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (value) => {
          this.statistics.set(value);
          this.statisticsLoading.set(false);
        },
        error: (error: HttpErrorResponse) => {
          this.statisticsLoading.set(false);
          this.statisticsError.set(
            `Statistieken konden niet worden geladen (${error.status || 'netwerkfout'}).`,
          );
        },
      });
  }

  private updateQuery(queryParams: Record<string, string | null>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private adapterPath(configuration: string, name: string): string {
    return (
      this.api.apiRoot +
      'configurations/' +
      encodeURIComponent(configuration) +
      '/adapters/' +
      encodeURIComponent(name)
    );
  }
}
