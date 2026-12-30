/**
 * Impactvoorbeeld bij acties: puur en zonder Angular. Elke bevestiging van een muterende actie
 * toont wat er concreet gebeurt, berekend uit data die de console al heeft (of één goedkope
 * leescall). Ontbreekt die data of is ze te oud en lukt verversen niet, dan zegt het voorbeeld
 * eerlijk 'impact unknown' in plaats van te gokken.
 */

export interface ImpactLine {
  text: string;
  /** Waarschuwingstoon: er is iets risicovols (berichten in verwerking, geen actieve versie…). */
  warn?: boolean;
  /** Technische details (ids, namen) die alleen de weergave Advanced toont. */
  detail?: string;
}

export interface Impact {
  state: 'loading' | 'ready' | 'unknown';
  lines: ImpactLine[];
  /** Iets risicovols in het spel: de dialoog kleurt de impactlijst als waarschuwing. */
  risky: boolean;
  /** dtap.stage als die PRD of ACC is: prominente stagebanner. */
  stage?: string;
  /** PRD en destructief: deze naam moet je intypen voordat bevestigen kan. */
  typeToConfirm?: string;
  /** Bij 'unknown': waarom het voorbeeld ontbreekt. */
  reason?: string;
}

export const MAX_NAMES = 10;

/** 'A, B, C' of 'A, B, … and 3 more' (eerste tien). */
export function nameList(names: readonly string[], max = MAX_NAMES): string {
  if (names.length <= max) return names.join(', ');
  return `${names.slice(0, max).join(', ')} and ${names.length - max} more`;
}

export function count(n: number, singular: string, pluralForm = singular + 's'): string {
  return `${n.toLocaleString('en-GB')} ${n === 1 ? singular : pluralForm}`;
}

export function ready(lines: ImpactLine[]): Impact {
  return { state: 'ready', lines, risky: lines.some((line) => line.warn) };
}

export function loadingImpact(): Impact {
  return { state: 'loading', lines: [], risky: false };
}

export function unknownImpact(reason: string): Impact {
  return {
    state: 'unknown',
    lines: [{ text: `Impact unknown: ${reason}` }],
    risky: true,
    reason,
  };
}

/** Data ouder dan het verversinterval (of nooit geladen) is te oud voor een impactvoorbeeld. */
export function isStale(loadedAt: number | null | undefined, now: number, intervalMs: number) {
  return !loadedAt || now - loadedAt > intervalMs;
}

/** Productie-achtige stage: PRD en ACC krijgen een banner. */
export function riskyStage(stage: string | undefined | null): string | undefined {
  const value = (stage ?? '').trim().toUpperCase();
  return value === 'PRD' || value === 'ACC' ? value : undefined;
}

/**
 * Stageregel: op PRD of ACC een banner en waarschuwingstoon; op PRD moet je voor destructieve
 * acties de naam van de adapter of configuratie intypen. Geldt ook als de impact onbekend is.
 */
export function withStage(
  impact: Impact,
  options: { stage?: string | null; destructive?: boolean; name?: string },
): Impact {
  const stage = riskyStage(options.stage);
  if (!stage) return impact;
  return {
    ...impact,
    stage,
    risky: true,
    typeToConfirm:
      stage === 'PRD' && options.destructive && options.name ? options.name : undefined,
  };
}

/** Clusterregel: welke instantie(s) de actie raakt; in All instances elk bij naam. */
export function withInstances(impact: Impact, instances: readonly string[]): Impact {
  if (!instances.length) return impact;
  const line: ImpactLine = {
    text:
      instances.length === 1
        ? `Runs on instance ${instances[0]} only.`
        : `Runs on ${instances.length} instances: ${nameList(instances)}.`,
  };
  return { ...impact, lines: [line, ...impact.lines] };
}

// ---------------------------------------------------------------- adapters en receivers

export interface ImpactReceiver {
  name: string;
  state: string;
  threadCount?: number;
  maxThreadCount?: number;
}

export interface ImpactAdapter {
  name: string;
  configuration: string;
  state: string;
  receivers?: ImpactReceiver[];
  errorStoreMessageCount?: number;
  messageLogMessageCount?: number;
}

export type AdapterAction = 'start' | 'stop' | 'incthread' | 'decthread';

function inProcessLine(inProcess: number | null | undefined, stopping: boolean): ImpactLine {
  if (inProcess === null || inProcess === undefined)
    return { text: 'Messages in process: unknown (statistics not available).', warn: stopping };
  if (inProcess === 0) return { text: 'No messages are in process right now.' };
  return {
    text: stopping
      ? `${count(inProcess, 'message')} currently in process will finish or be rolled back.`
      : `${count(inProcess, 'message')} currently in process.`,
    warn: stopping,
  };
}

/**
 * Adapter of receiver starten, stoppen of threads wijzigen. `inProcess` komt uit de statistieken
 * van de adapter (pipeline.inProcess); null = niet op te halen.
 */
export function adapterImpact(input: {
  adapter: ImpactAdapter;
  action: AdapterAction;
  receiver?: ImpactReceiver;
  inProcess?: number | null;
}): Impact {
  const { adapter, action, receiver } = input;
  const lines: ImpactLine[] = [];
  const stopping = action === 'stop';
  if (receiver) {
    const threads = receiver.threadCount ?? 0;
    if (action === 'incthread' || action === 'decthread') {
      const next = Math.max(0, threads + (action === 'incthread' ? 1 : -1));
      const max = receiver.maxThreadCount;
      lines.push({
        text: `Threads of receiver ${receiver.name}: ${threads} → ${next}${max ? ` (max ${max})` : ''}.`,
        warn: action === 'decthread' && next === 0,
      });
    } else {
      lines.push({
        text: `Receiver ${receiver.name}: ${receiver.state} → ${stopping ? 'stopped' : 'started'}.`,
      });
      if (stopping) {
        const others = (adapter.receivers ?? []).filter(
          (other) => other.name !== receiver.name && other.state === 'started',
        );
        lines.push({
          text: others.length
            ? `Adapter ${adapter.name} keeps receiving through ${count(others.length, 'other receiver')}: ${nameList(others.map((r) => r.name))}.`
            : `Adapter ${adapter.name} then receives no new messages: no other receiver is started.`,
          warn: !others.length,
        });
      }
    }
    lines.push(inProcessLine(input.inProcess, stopping));
    return ready(lines);
  }
  const receivers = adapter.receivers ?? [];
  const affected = receivers.filter((r) =>
    stopping ? r.state !== 'stopped' : r.state !== 'started',
  );
  lines.push({
    text: `Adapter ${adapter.name}: ${adapter.state} → ${stopping ? 'stopped' : 'started'}.`,
  });
  lines.push({
    text: receivers.length
      ? `${stopping ? 'Stops' : 'Starts'} ${count(affected.length, 'receiver')}${
          affected.length ? ` (${nameList(affected.map((r) => r.name))})` : ''
        }.`
      : 'This adapter has no receivers.',
    warn: stopping && affected.length > 0,
  });
  lines.push(inProcessLine(input.inProcess, stopping));
  if (adapter.errorStoreMessageCount)
    lines.push({
      text: `Error store keeps ${count(adapter.errorStoreMessageCount, 'message')}.`,
    });
  return ready(lines);
}

// ---------------------------------------------------------------- configuraties

/**
 * Configuratie (of alles bij `configuration` null) herladen: welke adapters herstarten en
 * hoeveel daarvan nu berichten verwerken. `inProcess` per adapternaam; ontbreekt een naam, dan
 * telt die als onbekend.
 */
export function reloadImpact(input: {
  configuration: string | null;
  adapters: readonly ImpactAdapter[];
  inProcess?: Readonly<Record<string, number | null>> | null;
}): Impact {
  const adapters = input.adapters.filter(
    (adapter) => input.configuration === null || adapter.configuration === input.configuration,
  );
  const names = adapters.map((adapter) => adapter.name).sort((a, b) => a.localeCompare(b));
  const lines: ImpactLine[] = [];
  if (input.configuration === null) {
    const configurations = new Set(adapters.map((adapter) => adapter.configuration));
    lines.push({
      text: `Restarts ${count(adapters.length, 'adapter')} in ${count(configurations.size, 'configuration')}.`,
      detail: names.length ? nameList(names) : undefined,
      warn: true,
    });
  } else {
    lines.push({
      text: adapters.length
        ? `Restarts ${count(adapters.length, 'adapter')}: ${nameList(names)}.`
        : 'No adapters are running in this configuration now.',
    });
  }
  const known = input.inProcess ?? {};
  const busy = names.filter((name) => (known[name] ?? 0) > 0);
  const unknown = names.filter((name) => known[name] === undefined || known[name] === null);
  if (busy.length)
    lines.push({
      text: `${busy.length} of them ${busy.length === 1 ? 'is' : 'are'} currently processing messages (${nameList(busy)}); those finish or are rolled back.`,
      warn: true,
    });
  if (unknown.length && adapters.length)
    lines.push({
      text:
        unknown.length === names.length
          ? 'Whether they are processing messages right now is unknown.'
          : `Processing state unknown for ${count(unknown.length, 'adapter')}.`,
    });
  else if (!busy.length && adapters.length)
    lines.push({ text: 'None of them is processing messages right now.' });
  return ready(lines);
}

export interface ImpactVersion {
  version: string;
  active?: boolean;
  loaded?: boolean;
}

/** Versie activeren of verwijderen, of de configuratie (her)laden met de actieve versie. */
export function versionImpact(input: {
  kind: 'activate' | 'delete' | 'reload' | 'autoreload';
  version?: ImpactVersion;
  versions: readonly ImpactVersion[];
  enabled?: boolean;
}): Impact {
  const active = input.versions.find((v) => v.active);
  const running = input.versions.find((v) => v.loaded);
  const version = input.version;
  const lines: ImpactLine[] = [];
  const runningText = `Running now: ${running?.version ?? 'none'}.`;
  switch (input.kind) {
    case 'reload':
      lines.push({ text: runningText });
      lines.push({
        text: active
          ? `After the reload version ${active.version} runs.`
          : 'There is no active version: nothing can be loaded.',
        warn: !active,
      });
      break;
    case 'activate':
      lines.push({ text: `Active version now: ${active?.version ?? 'none'}.` });
      lines.push({ text: `Becomes active: ${version?.version}. It runs after the next reload.` });
      lines.push({ text: runningText });
      break;
    case 'autoreload':
      lines.push({
        text: `Auto Reload for version ${version?.version}: ${input.enabled ? 'off → on' : 'on → off'}.`,
      });
      break;
    case 'delete': {
      const others = input.versions.filter((v) => v.version !== version?.version);
      lines.push({
        text: `Deletes version ${version?.version}; ${count(others.length, 'version')} remain.`,
      });
      if (version?.active)
        lines.push({
          text: 'This is the active version: after the next reload nothing is active.',
          warn: true,
        });
      else lines.push({ text: `Active version stays ${active?.version ?? 'none'}.` });
      if (version?.loaded)
        lines.push({
          text: 'This version is running now; it keeps running until a reload.',
          warn: true,
        });
      break;
    }
  }
  return ready(lines);
}

// ---------------------------------------------------------------- scheduler, monitors

export function schedulerImpact(input: {
  action: 'start' | 'pause';
  jobs: ReadonlyArray<{ name: string; nextFireTime?: number }>;
  now: number;
  format: (time: number) => string;
}): Impact {
  const upcoming = input.jobs
    .filter((job) => job.nextFireTime && job.nextFireTime > input.now)
    .sort((a, b) => (a.nextFireTime ?? 0) - (b.nextFireTime ?? 0));
  if (input.action === 'start')
    return ready([
      { text: `${count(input.jobs.length, 'job')} run according to their schedule again.` },
    ]);
  const lines: ImpactLine[] = [
    {
      text: `${count(input.jobs.length, 'job')} stop firing while paused.`,
      warn: input.jobs.length > 0,
    },
  ];
  if (upcoming[0])
    lines.push({
      text: `First affected run: ${upcoming[0].name} at ${input.format(upcoming[0].nextFireTime!)}.`,
    });
  return ready(lines);
}

export function jobImpact(input: {
  action: 'pause' | 'resume' | 'trigger' | 'delete';
  job: { name: string; state?: string };
  nextFireTime?: number;
  schedulerStarted: boolean;
  format: (time: number) => string;
}): Impact {
  const next = input.nextFireTime ? input.format(input.nextFireTime) : '';
  const lines: ImpactLine[] = [];
  switch (input.action) {
    case 'pause':
      lines.push({ text: next ? `Next run ${next} is skipped.` : 'No next run is planned.' });
      lines.push({ text: `State: ${input.job.state ?? 'unknown'} → paused.` });
      break;
    case 'resume':
      lines.push({ text: `State: ${input.job.state ?? 'unknown'} → scheduled.` });
      break;
    case 'trigger':
      lines.push({ text: 'Runs once now; the schedule does not change.' });
      if (!input.schedulerStarted)
        lines.push({ text: 'Scheduler is not started: the run waits.', warn: true });
      break;
    case 'delete':
      lines.push({
        text: next
          ? `Next run ${next} and all later runs are cancelled.`
          : 'No future runs remain.',
        warn: true,
      });
      break;
  }
  return ready(lines);
}

export function monitorImpact(input: {
  kind: 'raise' | 'clear' | 'delete' | 'edit' | 'delete-trigger';
  monitor: { name: string; raised?: boolean; triggers: readonly unknown[] };
  destinations: readonly string[];
}): Impact {
  const where = input.destinations.length
    ? `${count(input.destinations.length, 'destination')} (${nameList([...input.destinations])})`
    : 'no destinations';
  const lines: ImpactLine[] = [];
  switch (input.kind) {
    case 'raise':
      lines.push({
        text: `Alarm: ${input.monitor.raised ? 'raised' : 'clear'} → raised (WARNING).`,
      });
      lines.push({ text: `Notifies ${where}.`, warn: input.destinations.length > 0 });
      break;
    case 'clear':
      lines.push({ text: `Alarm: ${input.monitor.raised ? 'raised' : 'clear'} → clear.` });
      lines.push({ text: `Notifies ${where}.` });
      break;
    case 'delete':
      lines.push({
        text: `Removes the monitor and ${count(input.monitor.triggers.length, 'trigger')} until the next reload.`,
        warn: true,
      });
      break;
    case 'edit':
      lines.push({ text: `Destinations after saving: ${where}.` });
      break;
    case 'delete-trigger':
      lines.push({
        text: `${count(Math.max(0, input.monitor.triggers.length - 1), 'trigger')} remain on ${input.monitor.name}.`,
      });
      break;
  }
  return ready(lines);
}

// ---------------------------------------------------------------- berichten

export function messageImpact(input: {
  action: 'resend' | 'delete' | 'move';
  count: number;
  store: string;
  target?: string;
}): Impact {
  const messages = count(input.count, 'message');
  switch (input.action) {
    case 'resend':
      return ready([
        { text: `Resends ${messages} from ${input.store} to the adapter.` },
        { text: `Successful messages leave ${input.store}; failures return there.` },
      ]);
    case 'delete':
      return ready([
        { text: `Permanently deletes ${messages} from ${input.store}.`, warn: true },
        { text: 'This cannot be undone.' },
      ]);
    case 'move':
      return ready([
        { text: `Moves ${messages} from ${input.store} to ${input.target ?? 'the target state'}.` },
      ]);
  }
}
