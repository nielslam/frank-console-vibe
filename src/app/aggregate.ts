import { ClusterMember, Reachability } from './cluster';

// Rekenwerk voor 'All instances': adapters van alle members in één lijst, replica's gegroepeerd,
// tellingen opgeteld en gemiddelden gewogen naar aantal metingen (nooit een gemiddelde van gemiddelden).

export interface Receiver {
  name: string;
  state: string;
  messages?: { received?: number; rejected?: number; retried?: number };
  threadCount?: number;
  maxThreadCount?: number;
  threadCountControllable?: boolean;
  transactionalStores?: Record<string, { name: string; numberOfMessages: number }>;
}
export interface Pipe {
  name: string;
  hasMessageLog?: boolean;
  messageLogCount?: string | number;
  isSenderTransactionalStorage?: boolean;
}
export interface StatusAdapter {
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
  upSince?: number;
}
export interface Configuration {
  name: string;
  state: string;
  type?: string;
}

/** Herkomst van een geaggregeerde rij: welk member, met sleutel voor `?member=` en label. */
export interface InstanceRef {
  memberId: string;
  memberKey: string;
  memberLabel: string;
}
export type AggAdapter = StatusAdapter & { instance?: InstanceRef };

/** Wat de aggregator per member bewaart. */
export interface InstanceData {
  member: ClusterMember;
  reach: Reachability;
  fetchedAt?: number;
  configurations: Configuration[];
  adapters: StatusAdapter[];
}

export function isErrorState(state: string | undefined): boolean {
  return state === 'error' || state === 'exception';
}

/** Alle adapters van de members die antwoordden, elk met zijn instantie. */
export function flatten(
  snapshots: readonly InstanceData[],
  key: (member: ClusterMember) => string,
  label: (member: ClusterMember) => string,
): AggAdapter[] {
  return snapshots
    .filter((snapshot) => snapshot.reach === 'ok')
    .flatMap((snapshot) => {
      const instance: InstanceRef = {
        memberId: snapshot.member.id,
        memberKey: key(snapshot.member),
        memberLabel: label(snapshot.member),
      };
      return snapshot.adapters.map((adapter) => ({ ...adapter, instance }));
    });
}

export interface AdapterTotals {
  adapters: number;
  started: number;
  stopped: number;
  error: number;
  processed: number;
  inError: number;
  errorStore: number;
}

export function adapterTotals(list: readonly StatusAdapter[]): AdapterTotals {
  const started = list.filter((a) => a.state === 'started').length;
  const error = list.filter((a) => isErrorState(a.state)).length;
  return {
    adapters: list.length,
    started,
    stopped: list.length - started - error,
    error,
    processed: list.reduce((sum, a) => sum + (a.messagesProcessed ?? 0), 0),
    inError: list.reduce((sum, a) => sum + (a.messagesInError ?? 0), 0),
    errorStore: list.reduce((sum, a) => sum + (a.errorStoreMessageCount ?? 0), 0),
  };
}

/** Foutpercentage over alle berichten: som fouten / som verwerkt, niet het gemiddelde per instantie. */
export function errorRate(processed: number, inError: number): number | null {
  return processed > 0 ? inError / processed : null;
}

export interface ReplicaGroup {
  id: string;
  configuration: string;
  name: string;
  /** Eén rij per instantie waarop deze adapter draait. */
  rows: AggAdapter[];
  running: number;
  /** Aantal instanties dat antwoordde; de noemer van '2/2 running'. */
  total: number;
  /** Instanties die antwoordden maar deze adapter niet hebben. */
  missing: string[];
  /** Instanties zonder actuele data (timeout/fout): stand van de adapter daar onbekend. */
  unknown: string[];
  state: 'started' | 'partial' | 'stopped' | 'error';
  processed: number;
  inError: number;
  errorStore: number;
}

/** Replica's samen: per configuratie/adapter één groep met 'n/m running'. */
export function groupReplicas(
  list: readonly AggAdapter[],
  responding: readonly InstanceRef[],
  silent: readonly InstanceRef[] = [],
): ReplicaGroup[] {
  const groups = new Map<string, AggAdapter[]>();
  for (const adapter of list) {
    const id = adapter.configuration + '/' + adapter.name;
    groups.set(id, [...(groups.get(id) ?? []), adapter]);
  }
  return [...groups.entries()].map(([id, rows]) => {
    const totals = adapterTotals(rows);
    const present = new Set(rows.map((r) => r.instance?.memberId));
    return {
      id,
      configuration: rows[0].configuration,
      name: rows[0].name,
      rows,
      running: totals.started,
      total: Math.max(responding.length + silent.length, rows.length),
      missing: responding.filter((r) => !present.has(r.memberId)).map((r) => r.memberLabel),
      unknown: silent.filter((r) => !present.has(r.memberId)).map((r) => r.memberLabel),
      state: totals.error
        ? 'error'
        : totals.started === rows.length &&
            present.size >= responding.length &&
            !silent.some((r) => !present.has(r.memberId))
          ? 'started'
          : totals.started
            ? 'partial'
            : 'stopped',
      processed: totals.processed,
      inError: totals.inError,
      errorStore: totals.errorStore,
    };
  });
}

// --- Statistieken per adapter ---

export interface Metric {
  name?: string;
  count: number;
  avg?: number;
  min?: number;
  max?: number;
}
export interface AdapterStatistics {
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

/**
 * Metingen samenvoegen: aantal opgeteld, gemiddelde gewogen naar aantal, min van de minima en max
 * van de maxima. Instanties zonder metingen tellen niet mee voor min/max/gemiddelde.
 */
export function mergeMetric(list: readonly (Metric | undefined)[]): Metric {
  const measured = list.filter((m): m is Metric => !!m && m.count > 0);
  const count = measured.reduce((sum, m) => sum + m.count, 0);
  if (!count) return { count: 0 };
  const withAvg = measured.filter((m) => m.avg != null);
  const weight = withAvg.reduce((sum, m) => sum + m.count, 0);
  const mins = measured.map((m) => m.min).filter((v): v is number => v != null);
  const maxs = measured.map((m) => m.max).filter((v): v is number => v != null);
  return {
    count,
    avg: weight ? withAvg.reduce((sum, m) => sum + m.avg! * m.count, 0) / weight : undefined,
    min: mins.length ? Math.min(...mins) : undefined,
    max: maxs.length ? Math.max(...maxs) : undefined,
  };
}

/** Per naam samenvoegen, in de volgorde waarin de namen voor het eerst voorkomen. */
export function mergeMetricLists(
  lists: ReadonlyArray<Metric[] | Record<string, Metric> | undefined>,
): Array<Metric & { name: string }> {
  const byName = new Map<string, Metric[]>();
  for (const list of lists)
    for (const metric of metrics(list))
      byName.set(metric.name, [...(byName.get(metric.name) ?? []), metric]);
  return [...byName.entries()].map(([name, list]) => ({ ...mergeMetric(list), name }));
}

function sumBy<T>(list: readonly T[], value: (item: T) => number | undefined): number {
  return list.reduce((sum, item) => sum + (value(item) ?? 0), 0);
}

/** Statistieken van dezelfde adapter op meerdere instanties als één geheel. */
export function mergeStatistics(list: readonly AdapterStatistics[]): AdapterStatistics {
  const receivers = new Map<string, NonNullable<AdapterStatistics['receivers']>>();
  for (const stats of list)
    for (const receiver of stats.receivers ?? [])
      receivers.set(receiver.name, [...(receivers.get(receiver.name) ?? []), receiver]);
  const hours = new Map<string, number>();
  for (const stats of list)
    for (const hour of stats.hourly ?? [])
      hours.set(hour.time, (hours.get(hour.time) ?? 0) + hour.count);
  const pipelines = list.map((s) => s.pipeline).filter((p) => !!p);
  return {
    totalMessageProccessingTime: mergeMetric(list.map((s) => s.totalMessageProccessingTime)),
    receivers: [...receivers.entries()].map(([name, all]) => ({
      name,
      messagesReceived: sumBy(all, (r) => r.messagesReceived),
      messagesRejected: sumBy(all, (r) => r.messagesRejected),
      messagesRetried: sumBy(all, (r) => r.messagesRetried),
    })),
    durationPerPipe: mergeMetricLists(list.map((s) => s.durationPerPipe)),
    sizePerPipe: mergeMetricLists(list.map((s) => s.sizePerPipe)),
    waitTimePerPipe: mergeMetricLists(list.map((s) => s.waitTimePerPipe)),
    pipeline: pipelines.length
      ? {
          processed: sumBy(pipelines, (p) => p.processed),
          inError: sumBy(pipelines, (p) => p.inError),
          inProcess: sumBy(pipelines, (p) => p.inProcess),
        }
      : undefined,
    hourly: list.some((s) => s.hourly)
      ? [...hours.entries()].map(([time, count]) => ({ time, count }))
      : undefined,
  };
}
