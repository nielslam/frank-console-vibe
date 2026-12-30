import { SettingsService } from './settings/settings.service';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { combineLatest, finalize, forkJoin, from, Subscription, timer } from 'rxjs';
import {
  AdapterStatistics,
  AggAdapter,
  Configuration,
  Metric,
  Receiver,
  Pipe,
  ReplicaGroup,
  adapterTotals,
  groupReplicas,
  isErrorState,
  mergeStatistics,
  metrics,
} from './aggregate';
import { Aggregator, MemberResult } from './aggregator';
import { ALL_MEMBERS, ClusterService, MEMBER_CONTEXT, POLL_INTERVAL, REACH_TEXT } from './cluster';
import { FrankApi } from './frank-api';
import { Confirmation, ConfirmDialog } from './confirm-dialog';
import {
  Impact,
  adapterImpact,
  loadingImpact,
  unknownImpact,
  withInstances,
  withStage,
} from './impact';
import { ImpactData } from './impact-data';
import { StorageSource, describeStore, storePath } from './message-store';
import {
  BarChart,
  BarDatum,
  StackRow,
  StackedBar,
  Sparkline,
  Stat,
  compact,
  formatValue,
} from './wearefrank/chart';
import {
  FfButton,
  FfCode,
  FfCountBadge,
  FfEmptyState,
  FfFormField,
  FfPageBanner,
  FfPanel,
  FfSearch,
  FfSegmentedControl,
  FfSelect,
  FfTable,
  FfTableCell,
  FfTableContainer,
  FfTableHeaderCell,
  FfTableHeaderRow,
  FfTableRow,
} from '@frankframework/ui-angular';
import type { SelectOption } from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { MenuItem } from './wearefrank/action-menu';
import { PageHeader } from './wearefrank/page-header';
import { AdvancedOnly, SimpleOnly } from './wearefrank/view-only';
import { CellTemplate, DataTable, DetailTemplate, TableColumn } from './wearefrank/data-table';
import { ViewMode } from './settings/view-mode';
import { StatusChip } from './wearefrank/status-chip';
import { InvestigateLink, investigateLinks } from './investigate';
import { InvestigatePanel } from './investigate-panel';
import { Counter, Pin, ThroughputPoint, Watchlist, pinId, rate } from './watchlist';

/** Eén regel in 'Watching'. */
export interface WatchRow {
  id: string;
  pin: Pin;
  /** Gevonden adapters (één, of per instantie in All instances). */
  found: Adapter[];
  /** Waar gezocht werd, voor 'not found on …'. */
  where: string;
  /** Pin van een andere instantie dan de gekozen: link om daarheen te gaan. */
  elsewhere?: { key: string; label: string };
  state?: string;
  processed: number;
  errors: number;
  points: ThroughputPoint[];
  detail: string;
}

/** Tellerstanden van de gevonden adapters, per instantie. */
export function countersOf(found: readonly Adapter[]): Counter[] {
  return found
    .filter((a) => a.messagesProcessed !== undefined)
    .map((a) => ({
      instance: a.instance?.memberKey ?? 'local',
      processed: a.messagesProcessed ?? 0,
      errors: a.messagesInError ?? 0,
    }));
}

/** Samengevatte toestand over instanties: allemaal gestart, anders de 'slechtste'. */
export function combinedState(found: readonly Adapter[]): string | undefined {
  if (!found.length) return undefined;
  if (found.some((a) => a.state === 'error')) return 'error';
  if (found.every((a) => a.state === 'started')) return 'started';
  return found.find((a) => a.state !== 'started')?.state;
}

type Adapter = AggAdapter;
export { metrics };

/** Eén tabelrij: een adapter, of in 'All instances' (gegroepeerd) een groep replica's. */
export interface StatusRow {
  key: string;
  name: string;
  configuration: string;
  adapter?: Adapter;
  group?: ReplicaGroup;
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
      detail: `${metric.count.toLocaleString('en-GB')} measurements`,
    }));
  return slowestFirst ? [...bars].sort((a, b) => b.value - a.value) : bars;
}
type Lifecycle = 'start' | 'stop' | 'incthread' | 'decthread';
type Filter = '' | 'attention' | 'started' | 'stopped';

@Component({
  selector: 'app-adapter-status',
  imports: [
    AdvancedOnly,
    BarChart,
    CellTemplate,
    ConfirmDialog,
    DataTable,
    DetailTemplate,
    SimpleOnly,
    DatePipe,
    FfButton,
    FfCode,
    FfCountBadge,
    FfEmptyState,
    FfFormField,
    FfPageBanner,
    FfPanel,
    FfSearch,
    FfSegmentedControl,
    FfSelect,
    FfTable,
    FfTableCell,
    FfTableContainer,
    FfTableHeaderCell,
    FfTableHeaderRow,
    FfTableRow,
    Icon,
    InvestigatePanel,
    NgTemplateOutlet,
    PageHeader,
    RouterLink,
    Sparkline,
    StackedBar,
    Stat,
    StatusChip,
  ],
  templateUrl: './adapter-status.html',
  styleUrl: './adapter-status.css',
})
export class AdapterStatus implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly api = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  protected readonly cluster = inject(ClusterService);
  private readonly aggregator = inject(Aggregator);
  private readonly settings = inject(SettingsService);
  protected readonly view = inject(ViewMode);
  /** 'All instances': adapters van alle members samen (A7). */
  readonly aggregated = this.cluster.aggregated;
  readonly instanceFilter = signal('');
  /** Replica's gegroepeerd ('2/2 running') of plat met een kolom Instance. */
  readonly grouped = signal(true);
  /** Instantie van de geopende adapter in 'All instances' (`?on=`). */
  readonly openOn = signal('');
  /** Configuratie van de geopende adapter (`?in=`), los van het configuratiefilter. */
  readonly openIn = signal('');
  readonly snapshots = this.aggregator.snapshots;
  readonly responding = this.aggregator.responding;
  readonly missingInstances = computed(() =>
    this.aggregator
      .missing()
      .map((s) => this.cluster.label(s.member))
      .join(', '),
  );
  /** Uitsplitsing per instantie: tellingen, bereikbaarheid en versheid. */
  readonly perInstance = computed(() =>
    this.snapshots().map((snapshot) => ({
      key: this.cluster.key(snapshot.member),
      label: this.cluster.label(snapshot.member),
      reach: snapshot.reach,
      fetchedAt: snapshot.fetchedAt,
      totals: snapshot.reach === 'ok' ? adapterTotals(snapshot.adapters) : null,
    })),
  );
  readonly instanceRows = computed<StackRow[]>(() =>
    this.perInstance()
      .filter((row) => row.totals)
      .map((row) => {
        const totals = row.totals!;
        const query = (state: string) => ({ instance: row.key, state });
        return {
          label: row.key,
          segments: [
            {
              key: 'started',
              label: 'Started',
              value: totals.started,
              tone: 'ok',
              link: { path: '/status', query: query('started') },
            },
            {
              key: 'stopped',
              label: 'Stopped or in transition',
              value: totals.stopped,
              tone: 'neutral',
              link: { path: '/status', query: query('stopped') },
            },
            {
              key: 'error',
              label: 'Error',
              value: totals.error,
              tone: 'error',
              link: { path: '/status', query: query('attention') },
            },
          ],
        } satisfies StackRow;
      }),
  );
  /** Statistieken per instantie, met wie wel en niet antwoordde. */
  readonly statisticsSources = signal<
    Array<{
      label: string;
      key: string;
      status: string;
      count: number;
      avg?: number;
      inError: number;
    }>
  >([]);
  private poll?: ReturnType<typeof setInterval>;
  private statisticsRequest?: Subscription;
  private statusRequest?: Subscription;

  protected readonly watchlist = inject(Watchlist);
  readonly pollSeconds = computed(
    () => (this.settings.value('refresh.interval')() * 1000 || POLL_INTERVAL) / 1000,
  );
  /** Sleutel van de instantie waarop je nu kijkt: 'all', een membersleutel of leeg. */
  readonly currentInstance = computed(() => {
    if (this.aggregated()) return ALL_MEMBERS;
    const selected = this.cluster.selected();
    return selected ? this.cluster.key(selected) : '';
  });
  readonly watching = computed<WatchRow[]>(() => {
    this.watchlist.sampled();
    const adapters = this.adapters();
    const current = this.currentInstance();
    const label = (key: string) => {
      const member = this.cluster.members().find((m) => this.cluster.key(m) === key);
      return member ? this.cluster.label(member) : key;
    };
    return this.watchlist.pins().map((pin) => {
      const id = pinId(pin);
      const same = (a: Adapter) => a.configuration === pin.configuration && a.name === pin.adapter;
      let found: Adapter[] = [];
      let where = 'this instance';
      let elsewhere: WatchRow['elsewhere'];
      if (current === ALL_MEMBERS) {
        found = adapters.filter(
          (a) =>
            same(a) &&
            (!pin.instance ||
              pin.instance === ALL_MEMBERS ||
              a.instance?.memberKey === pin.instance),
        );
        where =
          !pin.instance || pin.instance === ALL_MEMBERS ? 'any instance' : label(pin.instance);
      } else if (!pin.instance || pin.instance === current || pin.instance === ALL_MEMBERS) {
        found = adapters.filter(same);
        if (current) where = label(current);
      } else {
        elsewhere = { key: pin.instance, label: label(pin.instance) };
        where = label(pin.instance);
      }
      const points = this.watchlist.points(id);
      const last = points[points.length - 1];
      return {
        id,
        pin,
        found,
        where,
        elsewhere,
        state: combinedState(found),
        processed: found.reduce((sum, a) => sum + (a.messagesProcessed ?? 0), 0),
        errors: found.reduce((sum, a) => sum + (a.messagesInError ?? 0), 0),
        points,
        detail:
          last && last.perInstance.length > 1
            ? last.perInstance
                .map((p) => `${label(p.instance)}: ${rate(p.perMinute)} per minute`)
                .join('\n')
            : '',
      };
    });
  });
  /** Na elke verversing: tellerstanden van vastgepinde adapters bemonsteren. */
  private readonly sampleWatched = effect(() => {
    const t = this.loadedAt();
    // Ook direct na het vastpinnen: de huidige stand is dan het eerste meetpunt.
    this.watchlist.pins();
    if (t === null) return;
    untracked(() => {
      const rounds = this.watching()
        .filter((row) => row.found.length)
        .map((row) => ({ id: row.id, counters: countersOf(row.found) }));
      this.watchlist.sample(rounds, t, this.pollSeconds() * 1000 * 3);
    });
  });

  /** Pin voor een rij: in All instances (gegroepeerd) 'all', anders de instantie van de rij. */
  pinOf(configuration: string, name: string, adapter?: Adapter): Pin {
    return {
      configuration,
      adapter: name,
      instance: adapter?.instance?.memberKey ?? this.currentInstance(),
    };
  }

  isPinned(pin: Pin): boolean {
    return this.watchlist.isPinned(pin);
  }

  togglePin(pin: Pin): void {
    const pinned = this.watchlist.toggle(pin);
    this.notice.set(
      pinned ? `Pinned ${pin.adapter} to Watching.` : `Unpinned ${pin.adapter} from Watching.`,
    );
  }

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
  /** Keuzes van het filter Configuration; een onbekende uit de URL blijft kiesbaar. */
  readonly configurationOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'All configurations' },
    ...(this.configuration() && !this.knownConfiguration()
      ? [{ value: this.configuration(), label: this.configuration() }]
      : []),
    ...this.configurations().map((config) => ({ value: config.name, label: config.name })),
  ]);
  readonly instanceOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'All instances' },
    ...this.perInstance().map((row) => ({ value: row.key, label: row.label })),
  ]);
  readonly stateOptions: SelectOption[] = [
    { value: '', label: 'All states' },
    { value: 'attention', label: 'Needs attention' },
    { value: 'started', label: 'Started' },
    { value: 'stopped', label: 'Stopped' },
  ];
  readonly replicaOptions: SelectOption[] = [
    { value: 'grouped', label: 'Grouped' },
    { value: 'flat', label: 'Per instance' },
  ];
  readonly orderOptions: SelectOption[] = [
    { value: 'pipeline', label: 'Pipeline' },
    { value: 'slowest', label: 'Slowest first' },
  ];
  readonly filteredAdapters = computed(() => {
    const query = this.search().trim().toLocaleLowerCase();
    return this.adapters().filter((adapter) => {
      if (this.configuration() && adapter.configuration !== this.configuration()) return false;
      if (this.instanceFilter() && adapter.instance?.memberKey !== this.instanceFilter())
        return false;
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
        adapter.configuration === (this.openIn() || this.configuration()) &&
        adapter.name === this.selected() &&
        (!adapter.instance || !this.openOn() || adapter.instance.memberKey === this.openOn()),
    ),
  );
  readonly groups = computed<ReplicaGroup[]>(() =>
    groupReplicas(
      this.filteredAdapters(),
      this.responding(),
      this.aggregator.missing().map((s) => this.aggregator.ref(s.member)),
    ),
  );
  /** Net als visibleAdapters: een geselecteerde groep buiten de pagina komt erbij (deep links). */
  readonly visibleGroups = computed(() => {
    const groups = this.groups();
    const page = groups.slice(0, this.limit());
    const configuration = this.openIn() || this.configuration();
    const selected = this.selected()
      ? groups.find((g) => g.name === this.selected() && g.configuration === configuration)
      : undefined;
    return selected && !page.includes(selected) ? [...page.slice(0, -1), selected] : page;
  });
  readonly groupedView = computed(
    () => this.aggregated() && this.grouped() && !this.statisticsMode(),
  );
  readonly tableRows = computed<StatusRow[]>(() =>
    this.groupedView()
      ? this.visibleGroups().map((group) => ({
          key: 'group|' + group.id,
          name: group.name,
          configuration: group.configuration,
          group,
        }))
      : this.visibleAdapters().map((adapter) => ({
          key: this.rowKey(adapter),
          name: adapter.name,
          configuration: adapter.configuration,
          adapter,
        })),
  );
  readonly statusKey = (row: StatusRow) => row.key;
  readonly statusName = (row: StatusRow) => row.name;
  /** Simple: naam, configuratie, status, verwerkt en fouten. Advanced: ook opslag, receivers, ids. */
  readonly columns = computed<TableColumn<StatusRow>[]>(() => {
    const flatCluster = this.aggregated() && !this.groupedView();
    const first = (row: StatusRow) => row.adapter ?? row.group?.rows[0];
    return [
      { key: 'name', label: 'Adapter' },
      { key: 'configuration', label: 'Configuration' },
      ...(flatCluster
        ? [
            {
              key: 'instance',
              label: 'Instance',
              value: (row: StatusRow) => row.adapter?.instance?.memberLabel,
            },
          ]
        : []),
      { key: 'state', label: 'State' },
      {
        key: 'processed',
        label: 'Processed',
        align: 'end',
        value: (row) =>
          row.group
            ? compact(row.group.processed)
            : row.adapter?.messagesProcessed === undefined
              ? undefined
              : compact(row.adapter.messagesProcessed),
      },
      {
        key: 'errors',
        label: 'Errors',
        align: 'end',
        value: (row) => (row.group ? row.group.inError : row.adapter?.messagesInError),
      },
      {
        key: 'errorStore',
        label: 'Error store',
        align: 'end',
        advancedOnly: true,
        value: (row) =>
          row.group ? row.group.errorStore : (row.adapter?.errorStoreMessageCount ?? 0),
      },
      {
        key: 'receivers',
        label: 'Receivers',
        align: 'end',
        advancedOnly: true,
        value: (row) => first(row)?.receivers?.length ?? 0,
      },
      {
        key: 'id',
        label: 'Id',
        mono: true,
        advancedOnly: true,
        value: (row) => (row.group ? row.group.id : row.key),
      },
      { key: 'pin', label: 'Watch', align: 'end' },
    ];
  });
  /** De gekozen rij volgt de URL (?adapter=&in=&on=), dus deep links openen het paneel. */
  readonly selectedKey = computed<string | null>(() => {
    if (this.statisticsMode() || !this.selected()) return null;
    if (this.groupedView()) {
      const configuration = this.openIn() || this.configuration();
      const group = this.groups().find(
        (g) => g.name === this.selected() && g.configuration === configuration,
      );
      return group ? 'group|' + group.id : null;
    }
    const adapter = this.selectedAdapter();
    return adapter ? this.rowKey(adapter) : null;
  });

  selectRow(key: string | null): void {
    if (key === null) {
      this.updateQuery({ adapter: null, in: null, on: null });
      return;
    }
    const row = this.tableRows().find((r) => r.key === key);
    if (!row) return;
    this.updateQuery({
      adapter: row.name,
      in: row.configuration === this.configuration() ? null : row.configuration,
      on: row.adapter?.instance?.memberKey ?? null,
    });
  }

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
            label: 'Without error',
            value: Math.max(0, (pipeline.processed ?? 0) - errors),
            tone: 'series',
          },
          { key: 'error', label: 'In error', value: errors, tone: 'error' },
        ],
      },
    ];
  });
  readonly receiverBars = computed(() =>
    (this.statistics()?.receivers ?? []).map((receiver) => ({
      name: receiver.name,
      bars: [
        { label: 'Received', value: receiver.messagesReceived ?? 0 },
        { label: 'Rejected', value: receiver.messagesRejected ?? 0 },
        { label: 'Retried', value: receiver.messagesRetried ?? 0 },
      ],
    })),
  );

  // Kop van /status: alleen uit de al geladen adapterlijst, geen extra verzoeken.
  readonly totals = computed(() => adapterTotals(this.adapters()));
  readonly stateRows = computed<StackRow[]>(() => {
    const adapters = this.adapters();
    const row = (label: string, list: Adapter[], configuration?: string): StackRow => {
      const errors = list.filter((a) => isErrorState(a.state)).length;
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
            label: 'Started',
            value: started,
            tone: 'ok',
            link: { path: '/status', query: query('started') },
          },
          {
            key: 'stopped',
            label: 'Stopped or in transition',
            value: list.length - started - errors,
            tone: 'neutral',
            link: { path: '/status', query: query('stopped') },
          },
          {
            key: 'error',
            label: 'Error',
            value: errors,
            tone: 'error',
            link: { path: '/status', query: query('attention') },
          },
        ],
      };
    };
    const names = [...new Set(adapters.map((adapter) => adapter.configuration))];
    if (names.length <= 1) return [row('All adapters', adapters)];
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
  /** Investigate per adapter in Needs attention: logs rond de laatste waarschuwing of fout. */
  readonly investigateLinks = computed(() => {
    const can = (name: string) => this.permissions().has(name);
    const links = new Map<string, InvestigateLink[]>();
    for (const adapter of this.needsAttention()) {
      const moments = (adapter.messages ?? [])
        .filter((message) => ['WARN', 'ERROR'].includes(message.level) && message.date)
        .map((message) => message.date);
      links.set(
        this.rowKey(adapter),
        investigateLinks(
          {
            configuration: adapter.configuration,
            adapter: adapter.name,
            at: moments.length ? Math.max(...moments) : undefined,
            member: adapter.instance?.memberKey,
            omitStatus: true,
          },
          can,
        ),
      );
    }
    return links;
  });
  readonly attentionCount = computed(
    () => this.adapters().filter((adapter) => this.attention(adapter)).length,
  );
  /** De kop staat alleen op het onbewerkte overzicht, niet bij een filter of gekozen adapter. */
  readonly overview = computed(
    () =>
      !this.statisticsMode() &&
      !this.configuration() &&
      !this.search() &&
      !this.filter() &&
      !this.instanceFilter(),
  );
  readonly shortcuts = computed(() =>
    [
      {
        path: '/test-pipeline',
        label: 'Test a PipeLine',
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
        label: 'Ibisstore Summary',
        icon: 'empty',
        permission: 'getIbisStoreSummary',
      },
      {
        path: '/jdbc/execute-query',
        label: 'Execute Query',
        icon: 'code',
        permission: 'executeJdbcQuery',
      },
    ].filter((item) => this.permissions().has(item.permission)),
  );
  /** Snelkoppelingen naar tools in het menu “Actions ▾” in plaats van een rij knoppen. */
  readonly menu = computed<MenuItem[]>(() =>
    this.shortcuts().map((item) => ({ id: item.path, label: item.label, icon: item.icon })),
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
        this.instanceFilter.set(name ? '' : (query.get('instance') ?? ''));
        this.grouped.set(query.get('view') !== 'flat');
        this.openOn.set(query.get('on') ?? '');
        this.openIn.set(name ? '' : (query.get('in') ?? ''));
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
    this.destroy.onDestroy(() => clearInterval(this.poll));
  }

  /**
   * Poll in 'All instances' en zolang er iets vastgepind is (anders geen doorvoer); volgt wisselen
   * via de switcher (zelfde component).
   */
  private readonly pollWhileAggregated = effect(() => {
    const polling = this.aggregated() || this.watchlist.pins().length > 0;
    const every = this.pollSeconds() * 1000;
    untracked(() => {
      clearInterval(this.poll);
      this.poll = polling ? setInterval(() => this.refresh(), every) : undefined;
    });
  });

  chooseInstance(value: string): void {
    this.limit.set(50);
    this.updateQuery({ instance: value || null });
  }

  chooseView(flat: boolean): void {
    this.updateQuery({ view: flat ? 'flat' : null });
  }

  rowKey(adapter: Adapter): string {
    return (
      (adapter.instance ? adapter.instance.memberId + '|' : '') +
      adapter.configuration +
      '/' +
      adapter.name
    );
  }

  groupLabel(group: ReplicaGroup): string {
    return `${group.running}/${group.total} running`;
  }

  groupTone(group: ReplicaGroup): 'good' | 'warn' | 'error' | 'neutral' {
    return group.state === 'started'
      ? 'good'
      : group.state === 'error'
        ? 'error'
        : group.state === 'partial'
          ? 'warn'
          : 'neutral';
  }

  groupAttention(group: ReplicaGroup): boolean {
    return (
      group.rows.some((row) => this.attention(row)) ||
      group.missing.length > 0 ||
      group.unknown.length > 0
    );
  }

  /** Links vanuit een geaggregeerde rij gaan naar de instantie die de rij leverde. */
  memberQuery(adapter: Adapter): Record<string, string> | null {
    return adapter.instance ? { member: adapter.instance.memberKey } : null;
  }

  testQuery(adapter: Adapter): Record<string, string> {
    return {
      configuration: adapter.configuration,
      adapter: adapter.name,
      ...(this.memberQuery(adapter) ?? {}),
    };
  }

  attentionQuery(adapter: Adapter): Record<string, string> {
    return {
      in: adapter.configuration,
      adapter: adapter.name,
      ...(adapter.instance ? { on: adapter.instance.memberKey } : {}),
    };
  }

  reachText(reach: string): string {
    return REACH_TEXT[reach] ?? reach;
  }

  reachTone(reach: string): 'good' | 'warn' | 'error' | 'neutral' {
    return reach === 'ok'
      ? 'good'
      : reach === 'loading'
        ? 'neutral'
        : reach === 'timeout'
          ? 'warn'
          : 'error';
  }

  showMore(): void {
    this.limit.update((value) => value + 50);
  }

  chooseConfiguration(value: string): void {
    this.limit.set(50);
    this.updateQuery({ configuration: value || null, adapter: null, in: null, on: null });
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
      started: 'Started',
      stopped: 'Stopped',
      starting: 'Starting…',
      stopping: 'Stopping…',
      error: 'Error',
      exception: 'Error',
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
      : `${value.toLocaleString('en-GB', { maximumFractionDigits: 2 })} ms`;
  }

  runAction(path: string): void {
    void this.router.navigateByUrl(path);
  }

  refreshAll(): void {
    this.refresh();
    if (this.statisticsMode()) this.loadStatistics(this.configuration(), this.selected());
  }

  refresh(): void {
    if (this.aggregated()) {
      void this.refreshAggregated();
      return;
    }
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
            `Adapter status could not be loaded (${error.status || 'network error'}).`,
          );
        },
      });
  }

  /** Alle instanties: gedeelde, serieel opgehaalde data uit de aggregator (geen eigen calls). */
  private async refreshAggregated(maxAge = 0): Promise<void> {
    this.refreshing.set(true);
    await this.aggregator.refresh(maxAge || (this.loaded() ? 0 : POLL_INTERVAL / 2));
    this.configurations.set(this.aggregator.configurations());
    this.adapters.set(this.aggregator.adapters());
    this.loadedAt.set(this.aggregator.completedAt() ?? Date.now());
    this.loaded.set(true);
    this.refreshing.set(false);
    this.error.set(
      this.responding().length ? '' : 'No instance answered. Adapter status could not be loaded.',
    );
  }

  private readonly impactData = inject(ImpactData);
  /** Openstaande lifecycle-actie met impactvoorbeeld, wacht op bevestiging. */
  readonly pendingControl = signal<{
    adapter: Adapter;
    action: Lifecycle;
    receiver?: Receiver;
    impact: Impact;
  } | null>(null);
  readonly controlDialog = computed<Confirmation | null>(() => {
    const pending = this.pendingControl();
    if (!pending) return null;
    const { adapter, action, receiver } = pending;
    const subject = receiver ? 'receiver' : 'adapter';
    const verb: Record<Lifecycle, string> = {
      start: 'Start',
      stop: 'Stop',
      incthread: 'Increase threads of',
      decthread: 'Decrease threads of',
    };
    return {
      title:
        action === 'start' || action === 'stop'
          ? `${verb[action]} ${subject}?`
          : `${action === 'incthread' ? 'Increase' : 'Decrease'} threads?`,
      consequence: `${verb[action]} ${subject} “${receiver?.name ?? adapter.name}” in configuration “${adapter.configuration}”.`,
      target: [
        { label: 'Configuration', value: adapter.configuration },
        { label: 'Adapter', value: adapter.name },
        ...(receiver ? [{ label: 'Receiver', value: receiver.name }] : []),
      ],
      confirmLabel:
        action === 'start' || action === 'stop'
          ? `${verb[action]} ${subject}`
          : action === 'incthread'
            ? 'Increase threads'
            : 'Decrease threads',
      danger: action === 'stop',
      impact: pending.impact,
    };
  });

  control(adapter: Adapter, action: Lifecycle, receiver?: Receiver): void {
    const permission = receiver ? 'updateReceiver' : 'updateAdapter';
    if (!this.permissions().has(permission) || this.activeAction() || this.stale()) return;
    const destructive = action === 'stop' || action === 'decthread';
    const finish = (impact: Impact) =>
      withInstances(
        withStage(impact, {
          stage: this.api.stage(),
          destructive,
          name: adapter.name,
        }),
        adapter.instance ? [adapter.instance.memberLabel] : [],
      );
    this.pendingControl.set({ adapter, action, receiver, impact: finish(loadingImpact()) });
    void (async () => {
      const memberId = adapter.instance?.memberId;
      // Verouderde status (ouder dan het verversinterval): eerst de adapter vers ophalen.
      let current: Adapter | null = adapter;
      if (this.impactData.stale(this.loadedAt()))
        current = await this.impactData.adapter(adapter.configuration, adapter.name, memberId);
      const inProcess = current
        ? await this.impactData.inProcess(adapter.configuration, adapter.name, memberId)
        : null;
      const pending = this.pendingControl();
      if (pending?.adapter !== adapter || pending.action !== action) return;
      const fresh =
        current && receiver
          ? (current.receivers?.find((r) => r.name === receiver.name) ?? receiver)
          : receiver;
      this.pendingControl.set({
        ...pending,
        impact: finish(
          current
            ? adapterImpact({ adapter: current, action, receiver: fresh, inProcess })
            : unknownImpact('the current adapter status could not be fetched.'),
        ),
      });
    })();
  }

  confirmControl(): void {
    const pending = this.pendingControl();
    this.pendingControl.set(null);
    if (!pending) return;
    this.execute(pending.adapter, pending.action, pending.receiver);
  }

  private execute(adapter: Adapter, action: Lifecycle, receiver?: Receiver): void {
    const target = receiver
      ? `receiver “${receiver.name}” of adapter “${adapter.name}”`
      : `adapter “${adapter.name}”`;
    this.activeAction.set(target);
    this.notice.set('');
    const path =
      this.adapterPath(adapter.configuration, adapter.name) +
      (receiver ? '/receivers/' + encodeURIComponent(receiver.name) : '');
    // In 'All instances' gaat de actie naar het member van de rij, niet naar het sessiedoel.
    const instance = adapter.instance;
    const request = instance
      ? from(
          this.cluster.forMember(instance.memberId, () =>
            this.http.put(path, { action }, { observe: 'response', context: MEMBER_CONTEXT }),
          ),
        ).pipe(
          finalize(() => {
            this.aggregator.invalidate(instance.memberId);
            void this.cluster.restore();
          }),
        )
      : this.http.put(path, { action }, { observe: 'response' });
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.notice.set(
          'Frank accepted the command. The status below comes from the next server check.',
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
            ? 'Frank refused this action.'
            : 'The command could not be executed.',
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
    if (this.aggregated()) {
      void this.loadAggregatedStatistics(configuration, name);
      return;
    }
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
            `Statistics could not be loaded (${error.status || 'network error'}).`,
          );
        },
      });
  }

  /** Dezelfde adapter op elke instantie; gemiddelden gewogen naar aantal metingen. */
  private async loadAggregatedStatistics(configuration: string, name: string): Promise<void> {
    const path = this.adapterPath(configuration, name) + '/statistics';
    // 'Niet gedeployed' volgt uit de snapshot: de cluster-gateway geeft 500 i.p.v. 404.
    const absent = new Set(
      this.snapshots()
        .filter(
          (s) =>
            s.reach === 'ok' &&
            !s.adapters.some((a) => a.configuration === configuration && a.name === name),
        )
        .map((s) => s.member.id),
    );
    const asked = this.cluster.members().filter((m) => !absent.has(m.id));
    const fetched = await this.aggregator.each(
      () => this.http.get<AdapterStatistics>(path, { context: MEMBER_CONTEXT }),
      asked,
    );
    const results = this.cluster
      .members()
      .map(
        (member) =>
          fetched.find((r) => r.member === member) ??
          ({ member, reach: 'error', status: 404 } as MemberResult<AdapterStatistics>),
      );
    if (this.selected() !== name || this.configuration() !== configuration) return;
    const answered = results.filter((r) => r.reach === 'ok' && r.value);
    this.statisticsSources.set(
      results.map((r) => ({
        label: this.cluster.label(r.member),
        key: this.cluster.key(r.member),
        status: r.reach === 'ok' ? 'ok' : r.status === 404 ? 'missing' : r.reach,
        count: r.value?.totalMessageProccessingTime?.count ?? 0,
        avg: r.value?.totalMessageProccessingTime?.avg,
        inError: r.value?.pipeline?.inError ?? 0,
      })),
    );
    this.statisticsLoading.set(false);
    if (!answered.length) {
      this.statisticsError.set('No instance returned statistics for this adapter.');
      return;
    }
    this.statistics.set(mergeStatistics(answered.map((r) => r.value!)));
  }

  sourceText(status: string): string {
    return status === 'ok'
      ? 'Included'
      : status === 'missing'
        ? 'Not deployed'
        : this.reachText(status);
  }

  readonly allKey = ALL_MEMBERS;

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
