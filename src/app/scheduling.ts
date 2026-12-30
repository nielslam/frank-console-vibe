// Scheduler, monitors en triggers: pure hulpfuncties en contracten van Frank 10.3.0
// (`GetSchedules`, `ManageScheduler`, `CreateScheduledJob`, `Monitoring`). Zonder Angular,
// zodat tijdzones, validatie en payloads los te testen zijn.

export type SchedulerState = 'started' | 'paused' | 'stopped' | 'unknown';

export interface SchedulerInfo {
  name?: string;
  state: SchedulerState;
  runningSince?: number;
  jobsExecuted?: number;
  version?: string;
  instanceId?: string;
  threadPoolSize?: number;
  jobStoreClass?: string;
  jobStoreSupportsPersistence?: boolean;
}

export interface JobTrigger {
  name: string;
  triggerType?: 'cron' | 'simple' | 'unknown';
  cronExpression?: string;
  repeatInterval?: number;
  startTime?: number;
  previousFireTime?: number;
  nextFireTime?: number;
  finalFireTime?: number;
}

export interface JobMessage {
  date: number;
  level: string;
  text: string;
}

export type JobState = 'NONE' | 'NORMAL' | 'PAUSED' | 'COMPLETE' | 'ERROR' | 'BLOCKED';

export interface Job {
  name: string;
  group: string;
  description: string;
  state: JobState | string;
  /** `CONFIGURATION` (uit de configuratie-XML) of `DATABASE` (via de console aangemaakt). */
  type?: string;
  triggers: JobTrigger[];
  messages: JobMessage[];
}

export interface Schedules {
  scheduler: SchedulerInfo;
  jobs: Record<string, Job[]>;
}

/** `GET /schedules/{group}/jobs/{name}`: alleen databasejobs hebben adapter, listener en bericht. */
export interface JobDetail extends Job {
  adapter?: string;
  configuration?: string;
  listener?: string;
  message?: string;
  locker?: boolean;
  lockkey?: string;
}

export interface JobRow extends Job {
  group: string;
}

// ---------- Tijd en tijdzone ----------

/** Geldige IANA-zone, anders `undefined` zodat Intl op de browserzone terugvalt. */
export function safeZone(zone: string | undefined): string | undefined {
  if (!zone) return undefined;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone });
    return zone;
  } catch {
    return undefined;
  }
}

/** Tijdstip in de opgegeven zone, met datum en seconden. Leeg bij ontbrekende tijd. */
export function formatInZone(epoch: number | null | undefined, zone: string | undefined): string {
  if (epoch === null || epoch === undefined || !Number.isFinite(epoch) || epoch <= 0) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: safeZone(zone),
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(epoch));
}

/** UTC-afwijking van een zone op een tijdstip, zoals `UTC+01:00`. */
export function zoneOffset(zone: string | undefined, epoch = Date.now()): string {
  const part = new Intl.DateTimeFormat('en-GB', {
    timeZone: safeZone(zone),
    timeZoneName: 'longOffset',
  })
    .formatToParts(new Date(epoch))
    .find((item) => item.type === 'timeZoneName')?.value;
  const offset = (part ?? 'GMT').replace('GMT', '');
  return 'UTC' + (offset || '+00:00');
}

/** Zone met afwijking, zoals `Europe/Amsterdam (UTC+01:00)`. */
export function zoneLabel(zone: string | undefined, epoch = Date.now()): string {
  const name = safeZone(zone) ?? browserZone();
  return `${name} (${zoneOffset(name, epoch)})`;
}

export function browserZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** Waar als server en browser op dit tijdstip een andere UTC-afwijking hebben. */
export function zonesDiffer(server: string | undefined, epoch = Date.now()): boolean {
  return !!safeZone(server) && zoneOffset(server, epoch) !== zoneOffset(browserZone(), epoch);
}

/** Interval in milliseconden als leesbare tekst: `elke 1 uur`, `elke 90 seconden`. */
export function formatInterval(ms: number | undefined): string {
  if (!ms || ms <= 0) return '';
  const units: Array<[number, string, string]> = [
    [86_400_000, 'day', 'days'],
    [3_600_000, 'hour', 'hours'],
    [60_000, 'minute', 'minutes'],
    [1_000, 'second', 'seconds'],
  ];
  for (const [size, one, many] of units)
    if (ms % size === 0) {
      const count = ms / size;
      return `every ${count} ${count === 1 ? one : many}`;
    }
  return `every ${ms} ms`;
}

/** Schema van een job: cronexpressie of interval, zoals de trigger het meldt. */
export function scheduleOf(job: Pick<Job, 'triggers'>): string {
  const trigger = job.triggers?.[0];
  if (!trigger) return '';
  if (trigger.cronExpression) return 'cron ' + trigger.cronExpression;
  if (trigger.repeatInterval) return formatInterval(trigger.repeatInterval);
  return '';
}

// ---------- Jobs ----------

export const JOB_STATE_LABELS: Record<string, string> = {
  NORMAL: 'Active',
  PAUSED: 'Paused',
  COMPLETE: 'Complete',
  ERROR: 'Error',
  BLOCKED: 'Running',
  NONE: 'No trigger',
};

export function jobStateTone(state: string): 'good' | 'warn' | 'error' | 'info' | 'neutral' {
  return (
    ({ NORMAL: 'good', PAUSED: 'warn', ERROR: 'error', BLOCKED: 'info' } as const)[
      state as 'NORMAL'
    ] ?? 'neutral'
  );
}

export const SCHEDULER_STATE_LABELS: Record<SchedulerState, string> = {
  started: 'Started',
  paused: 'Paused',
  stopped: 'Stopped',
  unknown: 'Unknown',
};

/** Alle jobs als rijen, gesorteerd op groep en naam. */
export function jobRows(jobs: Record<string, Job[]> | undefined): JobRow[] {
  return Object.entries(jobs ?? {})
    .flatMap(([group, list]) => list.map((job) => ({ ...job, group: job.group || group })))
    .sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
}

export interface JobFilter {
  q: string;
  group: string;
  state: string;
}

/** Zoekt in naam, groep, omschrijving en schema; nooit in jobberichten of jobdata. */
export function filterJobs(rows: JobRow[], filter: JobFilter): JobRow[] {
  const needle = filter.q.trim().toLocaleLowerCase();
  return rows.filter(
    (row) =>
      (!filter.group || row.group === filter.group) &&
      (!filter.state || row.state === filter.state) &&
      (!needle ||
        [row.name, row.group, row.description, scheduleOf(row)].some((value) =>
          (value ?? '').toLocaleLowerCase().includes(needle),
        )),
  );
}

/** Laatste melding van een job (Frank levert ze ongesorteerd). */
export function latestMessage(job: Pick<Job, 'messages'>): JobMessage | undefined {
  return [...(job.messages ?? [])].sort((a, b) => b.date - a.date)[0];
}

export interface JobForm {
  name: string;
  group: string;
  configuration: string;
  adapter: string;
  listener: string;
  cron: string;
  interval: string;
  message: string;
  description: string;
  locker: boolean;
  lockkey: string;
}

export const EMPTY_JOB: JobForm = {
  name: '',
  group: '',
  configuration: '',
  adapter: '',
  listener: '',
  cron: '',
  interval: '',
  message: '',
  description: '',
  locker: false,
  lockkey: '',
};

/** Formulier uit een bestaande databasejob; cron of interval komt uit de eerste trigger. */
export function jobToForm(detail: JobDetail): JobForm {
  const trigger = detail.triggers?.[0];
  return {
    name: detail.name,
    group: detail.group,
    configuration: detail.configuration ?? '',
    adapter: detail.adapter ?? '',
    listener: detail.listener ?? '',
    cron: trigger?.cronExpression ?? '',
    interval: trigger?.repeatInterval ? String(trigger.repeatInterval) : '',
    message: detail.message ?? '',
    description: detail.description === '-' ? '' : (detail.description ?? ''),
    locker: !!detail.locker,
    lockkey: detail.lockkey ?? '',
  };
}

/** Quartz-cron: zes of zeven velden, gescheiden door spaties. De server toetst de inhoud. */
export function cronShapeValid(cron: string): boolean {
  const fields = cron.trim().split(/\s+/);
  return fields.length >= 6 && fields.length <= 7;
}

/** Fouten per veld; leeg object betekent geldig. Spiegelt de verplichte velden van `CreateScheduledJob`. */
export function validateJob(form: JobForm): Partial<Record<keyof JobForm, string>> {
  const errors: Partial<Record<keyof JobForm, string>> = {};
  if (!form.name.trim()) errors.name = 'Give the job a name.';
  if (!form.group.trim()) errors.group = 'Enter a job group.';
  if (!form.configuration) errors.configuration = 'Choose the configuration.';
  if (!form.adapter) errors.adapter = 'Choose an adapter with a JavaListener.';
  if (!form.listener) errors.listener = 'Choose the listener that receives the message.';
  const cron = form.cron.trim();
  const interval = form.interval.trim();
  if (!cron && !interval) errors.cron = 'Enter a cron expression or an interval.';
  else if (cron && !cronShapeValid(cron))
    errors.cron = 'A Quartz cron expression has six or seven fields, such as 0 0 3 * * ?.';
  if (interval && !/^\d+$/.test(interval)) errors.interval = 'Use a whole number of milliseconds.';
  else if (interval && Number(interval) <= 0)
    errors.interval = 'The interval must be greater than 0.';
  if (form.description.length > 255) errors.description = 'At most 255 characters.';
  return errors;
}

/**
 * Multipart zoals de bestaande console. Frank eist de sleutels `message` en `description`.
 * Bij wijzigen laat de bestaande console lege cron, interval en lockkey weg.
 */
export function jobFormData(form: JobForm, edit: boolean): FormData {
  const data = new FormData();
  const put = (key: string, value: string, skipEmpty = false) => {
    if (!(skipEmpty && value === '')) data.append(key, value);
  };
  put('name', form.name.trim());
  put('group', form.group.trim());
  put('configuration', form.configuration);
  put('adapter', form.adapter);
  put('listener', form.listener);
  put('cron', form.cron.trim(), edit);
  put('interval', form.interval.trim(), edit);
  put('message', form.message);
  put('description', form.description);
  put('locker', String(form.locker));
  put('lockkey', form.lockkey.trim(), edit);
  return data;
}

// ---------- Monitors en triggers ----------

export interface MonitorTrigger {
  id?: number;
  type: string;
  events: string[];
  severity: string;
  threshold: number;
  period: number;
  filter?: 'NONE' | 'ADAPTER' | 'SOURCE' | string;
  sources?: Record<string, string[]>;
}

export interface Monitor {
  name: string;
  type: string;
  destinations: string[];
  raised: boolean;
  hits: number;
  lastHit: number | null;
  changed?: number | null;
  alarm?: { severity?: string; source?: string };
  triggers: MonitorTrigger[];
}

export interface MonitorsResponse {
  monitors: Monitor[];
  eventTypes: string[];
  destinations: string[];
}

/** Events met hun bronnen per adapter, zoals `MonitorManager.getEvents()`. */
export type MonitorEvents = Record<string, { sources: Record<string, string[]> }>;

export interface TriggerResponse {
  trigger?: MonitorTrigger;
  events: MonitorEvents;
  severities: string[];
}

export const TRIGGER_TYPES = ['ALARM', 'CLEARING'] as const;
export const TRIGGER_TYPE_LABELS: Record<string, string> = { ALARM: 'Alarm', CLEARING: 'Clearing' };
export const FILTER_LABELS: Record<string, string> = {
  NONE: 'All sources',
  ADAPTER: 'By adapter',
  SOURCE: 'By source',
};

export interface TriggerForm {
  type: string;
  events: string[];
  severity: string;
  threshold: number;
  period: number;
  filter: 'NONE' | 'ADAPTER' | 'SOURCE';
  adapters: string[];
  /** Bronnen als `adapter␟bron`, zodat dezelfde bronnaam per adapter uniek blijft. */
  sources: string[];
}

export const SOURCE_SEPARATOR = '␟';

export const EMPTY_TRIGGER: TriggerForm = {
  type: 'ALARM',
  events: [],
  severity: 'WARNING',
  threshold: 0,
  period: 0,
  filter: 'NONE',
  adapters: [],
  sources: [],
};

export function sourceKey(adapter: string, source: string): string {
  return adapter + SOURCE_SEPARATOR + source;
}

export function triggerToForm(trigger: MonitorTrigger | undefined): TriggerForm {
  if (!trigger) return { ...EMPTY_TRIGGER, adapters: [], sources: [], events: [] };
  const filter = (
    ['ADAPTER', 'SOURCE'].includes(trigger.filter ?? '') ? trigger.filter : 'NONE'
  ) as TriggerForm['filter'];
  const sources = trigger.sources ?? {};
  return {
    type: trigger.type || 'ALARM',
    events: [...(trigger.events ?? [])],
    severity: trigger.severity || 'WARNING',
    threshold: trigger.threshold ?? 0,
    period: trigger.period ?? 0,
    filter,
    adapters: filter === 'ADAPTER' ? Object.keys(sources) : [],
    sources:
      filter === 'SOURCE'
        ? Object.entries(sources).flatMap(([adapter, list]) =>
            list.map((source) => sourceKey(adapter, source)),
          )
        : [],
  };
}

/** Adapters die een van de gekozen events kunnen melden. */
export function adaptersFor(events: MonitorEvents, chosen: string[]): string[] {
  return [...new Set(chosen.flatMap((event) => Object.keys(events[event]?.sources ?? {})))].sort(
    (a, b) => a.localeCompare(b),
  );
}

/** Bronnen (adapter + pipe/receiver) die een van de gekozen events kunnen melden. */
export function sourcesFor(
  events: MonitorEvents,
  chosen: string[],
): Array<{ adapter: string; source: string; key: string }> {
  const seen = new Map<string, { adapter: string; source: string; key: string }>();
  for (const event of chosen)
    for (const [adapter, list] of Object.entries(events[event]?.sources ?? {}))
      for (const source of list)
        seen.set(sourceKey(adapter, source), { adapter, source, key: sourceKey(adapter, source) });
  return [...seen.values()].sort(
    (a, b) => a.adapter.localeCompare(b.adapter) || a.source.localeCompare(b.source),
  );
}

/** Zelfde regels als de bestaande console en `Trigger.configure()`; leeg is geldig. */
export function validateTrigger(form: TriggerForm): Partial<Record<keyof TriggerForm, string>> {
  const errors: Partial<Record<keyof TriggerForm, string>> = {};
  if (!form.events.length) errors.events = 'Choose at least one event.';
  if (!Number.isInteger(form.threshold) || form.threshold < 0)
    errors.threshold = 'Use a whole number of 0 or more.';
  if (!Number.isInteger(form.period) || form.period < 0)
    errors.period = 'Use a whole number of seconds of 0 or more.';
  if (!errors.threshold && !errors.period && form.threshold > 0 !== form.period > 0) {
    errors.period = 'Threshold and period belong together: fill in both or leave both at 0.';
  }
  if (form.filter === 'ADAPTER' && !form.adapters.length)
    errors.adapters = 'Choose at least one adapter, or filter on all sources.';
  if (form.filter === 'SOURCE' && !form.sources.length)
    errors.sources = 'Choose at least one source, or filter on all sources.';
  return errors;
}

/**
 * JSON voor `POST`/`PUT .../triggers`. Bij `SOURCE` is de sleutel de adapternaam,
 * zoals `Monitoring.updateTrigger` hem leest (`AdapterFilter.setAdapter(entry.getKey())`).
 */
export function triggerPayload(form: TriggerForm): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    type: form.type,
    events: form.events,
    severity: form.severity,
    threshold: form.threshold,
    period: form.period,
    filter: form.filter,
  };
  if (form.filter === 'ADAPTER') payload['adapters'] = form.adapters;
  if (form.filter === 'SOURCE') {
    const sources: Record<string, string[]> = {};
    for (const key of form.sources) {
      const [adapter, source] = key.split(SOURCE_SEPARATOR);
      (sources[adapter] ??= []).push(source);
    }
    payload['sources'] = sources;
  }
  return payload;
}

/** Korte omschrijving van een trigger voor tabellen en bevestigingen. */
export function triggerSummary(trigger: MonitorTrigger): string {
  const parts = [
    `${TRIGGER_TYPE_LABELS[trigger.type] ?? trigger.type} · ${trigger.severity}`,
    trigger.events.join(', '),
  ];
  if (trigger.threshold > 0) parts.push(`${trigger.threshold}× within ${trigger.period} s`);
  return parts.join(' — ');
}

/** Filter van een trigger in gewone taal: welke adapters of bronnen tellen mee. */
export function filterSummary(trigger: Pick<MonitorTrigger, 'filter' | 'sources'>): string {
  const sources = trigger.sources ?? {};
  if (trigger.filter === 'ADAPTER') return 'Adapters: ' + Object.keys(sources).join(', ');
  if (trigger.filter === 'SOURCE')
    return (
      'Sources: ' +
      Object.entries(sources)
        .flatMap(([adapter, list]) => list.map((source) => `${adapter} / ${source}`))
        .join(', ')
    );
  return FILTER_LABELS['NONE'];
}

/** Namen als keuzes voor `ff-select` (waarde en label gelijk). */
export function toOptions(names: readonly string[]): { value: string; label: string }[] {
  return names.map((name) => ({ value: name, label: name }));
}

/**
 * Zet focus op de control in een `ff-form-field` met dit id. De library geeft de control zelf een
 * gegenereerd id, daarom staat ons vaste id op het veld en zoeken we de control daarbinnen.
 */
export function focusFieldById(id: string): void {
  document
    .getElementById(id)
    ?.querySelector<HTMLElement>('input, textarea, [role="combobox"]')
    ?.focus();
}
