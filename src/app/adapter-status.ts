import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { combineLatest, forkJoin, Subscription, timer } from 'rxjs';
import { FrankApi } from './frank-api';
import { StorageSource, describeStore, storePath } from './message-store';
import {
  BarChart,
  BarDatum,
  StackRow,
  StackedBar,
  Stat,
  compact,
  formatValue,
} from './wearefrank/chart';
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
  receivers?: Array<{
    name: string;
    messagesReceived?: number;
    messagesRejected?: number;
    messagesRetried?: number;
  }>;
  durationPerPipe?: Metric[] | Record<string, Metric>;
  sizePerPipe?: Metric[] | Record<string, Metric>;
  waitTimePerPipe?: Metric[] | Record<string, Metric>;
  pipeline?: { processed?: number; inError?: number; inProcess?: number };
  hourly?: Array<{ time: string; count: number }>;
}

/** Upstream levert per pipe een lijst of (oudere versies) een object; altijd als lijst. */
export function metrics(
  value?: Metric[] | Record<string, Metric>,
): Array<Metric & { name: string }> {
  if (Array.isArray(value)) return value.map((metric) => ({ ...metric, name: metric.name ?? '' }));
  return Object.entries(value ?? {}).map(([name, metric]) => ({ ...metric, name }));
}

/** Staafdata per pipe; alleen pipes met metingen, optioneel traagste eerst. */
export function pipeBars(list: Array<Metric & { name: string }>, slowestFirst = false): BarDatum[] {
  const bars = list
    .filter((metric) => metric.count > 0)
    .map((metric) => ({
      label: metric.name,
      value: metric.avg ?? 0,
      min: metric.min,
      max: metric.max,
      detail: `${metric.count.toLocaleString('nl-NL')} metingen`,
    }));
  return slowestFirst ? [...bars].sort((a, b) => b.value - a.value) : bars;
}
type Lifecycle = 'start' | 'stop' | 'incthread' | 'decthread';
type Filter = '' | 'attention' | 'started' | 'stopped';

@Component({
  selector: 'app-adapter-status',
  imports: [BarChart, DatePipe, Icon, NgTemplateOutlet, RouterLink, StackedBar, Stat, StatusChip],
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
  readonly pipeStats = computed(() => metrics(this.statistics()?.durationPerPipe));
  readonly slowestFirst = signal(false);
  readonly durationBars = computed(() => pipeBars(this.pipeStats(), this.slowestFirst()));
  readonly sizeBars = computed(() =>
    pipeBars(metrics(this.statistics()?.sizePerPipe)).map((bar) => ({
      ...bar,
      min: undefined,
      max: undefined,
    })),
  );
  readonly waitBars = computed(() => pipeBars(metrics(this.statistics()?.waitTimePerPipe)));
  readonly hourlyBars = computed<BarDatum[]>(() =>
    (this.statistics()?.hourly ?? []).map((hour) => ({
      label: `${hour.time} UTC`,
      short: hour.time.slice(0, 2),
      value: hour.count,
    })),
  );
  readonly outcome = computed<StackRow[]>(() => {
    const pipeline = this.statistics()?.pipeline;
    if (!pipeline) return [];
    const errors = pipeline.inError ?? 0;
    return [
      {
        label: 'Pipeline',
        segments: [
          {
            key: 'ok',
            label: 'Zonder fout',
            value: Math.max(0, (pipeline.processed ?? 0) - errors),
            tone: 'series',
          },
          { key: 'error', label: 'In fout', value: errors, tone: 'error' },
        ],
      },
    ];
  });
  readonly receiverBars = computed(() =>
    (this.statistics()?.receivers ?? []).map((receiver) => ({
      name: receiver.name,
      bars: [
        { label: 'Ontvangen', value: receiver.messagesReceived ?? 0 },
        { label: 'Afgewezen', value: receiver.messagesRejected ?? 0 },
        { label: 'Opnieuw', value: receiver.messagesRetried ?? 0 },
      ],
    })),
  );

  // Kop van /status: alleen uit de al geladen adapterlijst, geen extra verzoeken.
  readonly totals = computed(() => {
    const adapters = this.adapters();
    const count = (state: string) => adapters.filter((adapter) => adapter.state === state).length;
    const errorStates = adapters.filter(
      (a) => a.state === 'error' || a.state === 'exception',
    ).length;
    return {
      adapters: adapters.length,
      started: count('started'),
      stopped: adapters.length - count('started') - errorStates,
      error: errorStates,
      processed: adapters.reduce((sum, adapter) => sum + (adapter.messagesProcessed ?? 0), 0),
      inError: adapters.reduce((sum, adapter) => sum + (adapter.messagesInError ?? 0), 0),
      errorStore: adapters.reduce((sum, adapter) => sum + (adapter.errorStoreMessageCount ?? 0), 0),
    };
  });
  readonly stateRows = computed<StackRow[]>(() => {
    const adapters = this.adapters();
    const row = (label: string, list: Adapter[], configuration?: string): StackRow => {
      const errors = list.filter((a) => a.state === 'error' || a.state === 'exception').length;
      const started = list.filter((a) => a.state === 'started').length;
      const query = (state?: string) => ({
        ...(configuration ? { configuration } : {}),
        ...(state ? { state } : {}),
      });
      return {
        label,
        segments: [
          {
            key: 'started',
            label: 'Actief',
            value: started,
            tone: 'ok',
            link: { path: '/status', query: query('started') },
          },
          {
            key: 'stopped',
            label: 'Gestopt of bezig',
            value: list.length - started - errors,
            tone: 'neutral',
            link: { path: '/status', query: query('stopped') },
          },
          {
            key: 'error',
            label: 'Fout',
            value: errors,
            tone: 'error',
            link: { path: '/status', query: query('attention') },
          },
        ],
      };
    };
    const names = [...new Set(adapters.map((adapter) => adapter.configuration))];
    if (names.length <= 1) return [row('Alle adapters', adapters)];
    return names
      .sort((a, b) => a.localeCompare(b))
      .map((name) =>
        row(
          name,
          adapters.filter((adapter) => adapter.configuration === name),
          name,
        ),
      );
  });
  /** Hoogstens vijf adapters met de meeste foutberichten in opslag, daarna op toestand. */
  readonly needsAttention = computed(() =>
    this.adapters()
      .filter((adapter) => this.attention(adapter))
      .sort(
        (a, b) =>
          (b.errorStoreMessageCount ?? 0) - (a.errorStoreMessageCount ?? 0) ||
          Number(a.state === 'started') - Number(b.state === 'started') ||
          (b.messagesInError ?? 0) - (a.messagesInError ?? 0) ||
          a.name.localeCompare(b.name),
      )
      .slice(0, 5),
  );
  readonly attentionCount = computed(
    () => this.adapters().filter((adapter) => this.attention(adapter)).length,
  );
  /** De kop staat alleen op het onbewerkte overzicht, niet bij een filter of gekozen adapter. */
  readonly overview = computed(
    () => !this.statisticsMode() && !this.configuration() && !this.search() && !this.filter(),
  );
  readonly shortcuts = computed(() =>
    [
      {
        path: '/test-pipeline',
        label: 'Pipeline testen',
        icon: 'testing',
        permission: 'testPipeLine',
      },
      {
        path: '/testing/larva',
        label: 'Larva',
        icon: 'testing',
        permission: 'getServiceListeners',
      },
      {
        path: '/testing/ladybug',
        label: 'Ladybug',
        icon: 'search',
        permission: 'getServiceListeners',
      },
      { path: '/logging', label: 'Logging', icon: 'logging', permission: 'getLogDirectory' },
      {
        path: '/ibisstore-summary',
        label: 'Berichtopslag',
        icon: 'empty',
        permission: 'getIbisStoreSummary',
      },
      {
        path: '/jdbc/execute-query',
        label: 'JDBC-query',
        icon: 'code',
        permission: 'executeJdbcQuery',
      },
    ].filter((item) => this.permissions().has(item.permission)),
  );
  readonly compact = compact;
  readonly format = formatValue;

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

  statisticsLink(adapter: Adapter): string[] {
    return ['/', adapter.configuration, 'adapter', adapter.name, 'statistics'];
  }

  canBrowse(): boolean {
    return this.permissions().has('browseMessages') && this.permissions().has('browseMessage');
  }

  /** Adapters in fout staan open zonder dat de URL verandert; sluiten onthoudt de keuze. */
  private readonly autoOpen = signal<ReadonlySet<string>>(new Set());

  isOpen(adapter: Adapter): boolean {
    if (this.statisticsMode()) return false;
    return (
      this.selectedAdapter() === adapter ||
      this.autoOpen().has(adapter.configuration + '/' + adapter.name)
    );
  }

  toggleDetails(adapter: Adapter): void {
    const key = adapter.configuration + '/' + adapter.name;
    if (this.autoOpen().has(key) && this.selectedAdapter() !== adapter) {
      this.autoOpen.update((keys) => new Set([...keys].filter((item) => item !== key)));
      return;
    }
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
          if (!this.loaded())
            this.autoOpen.set(
              new Set(
                this.adapters()
                  .filter((adapter) => adapter.state === 'error' || adapter.state === 'exception')
                  .map((adapter) => adapter.configuration + '/' + adapter.name),
              ),
            );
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
