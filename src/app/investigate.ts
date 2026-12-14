// "Van fout naar context in één klik": pure hulpfuncties voor het Investigate-blok.
// Los van Angular, zodat tijdvensters, bestandskeuze en links te testen zijn.
// Nooit payloads in URL's: het bericht gaat alleen via routerstatus (history.state).

import { LogEntry } from './logging';

export { timeOf } from './logging';

/** Standaard halve vensterbreedte in seconden (±30 s rond het moment). */
export const DEFAULT_WINDOW = 30;
/** Stappen om het venster te verbreden: ±30 s, ±2 min, ±10 min, ±1 uur. */
export const WINDOW_STEPS = [30, 120, 600, 3600] as const;

export interface TimeWindow {
  /** Middelpunt (epoch ms). */
  around: number;
  /** Halve breedte in seconden. */
  seconds: number;
  from: number;
  to: number;
}

/** Venster van `seconds` seconden vóór en na `around`. */
export function timeWindow(around: number, seconds = DEFAULT_WINDOW): TimeWindow {
  const half = Math.max(1, Math.round(seconds));
  return { around, seconds: half, from: around - half * 1000, to: around + half * 1000 };
}

/** Leest `around` (epoch ms of ISO) en `window` (seconden) uit queryparameters. */
export function windowFromParams(
  around: string | null | undefined,
  seconds: string | null | undefined,
): TimeWindow | null {
  if (!around) return null;
  const at = /^\d+$/.test(around) ? Number(around) : Date.parse(around);
  if (!Number.isFinite(at) || at <= 0) return null;
  const width = Number(seconds);
  return timeWindow(at, Number.isFinite(width) && width > 0 ? width : DEFAULT_WINDOW);
}

/** Queryparameters voor een venster; omgekeerde van `windowFromParams`. */
export function windowParams(window: TimeWindow | null): {
  around: string | null;
  window: string | null;
} {
  return window
    ? { around: String(window.around), window: String(window.seconds) }
    : { around: null, window: null };
}

/** Volgende, bredere stap; `null` als het venster al maximaal is. */
export function widerWindow(window: TimeWindow): TimeWindow | null {
  const next = WINDOW_STEPS.find((step) => step > window.seconds);
  return next ? timeWindow(window.around, next) : null;
}

/** `±30 s`, `±2 min`, `±1 h`. */
export function windowLabel(seconds: number): string {
  if (seconds < 60) return `±${seconds} s`;
  if (seconds < 3600) return `±${Math.round(seconds / 60)} min`;
  return `±${Math.round(seconds / 3600)} h`;
}

/** Namen die geen applicatielog zijn; die komen pas als niets anders past. */
const SIDE_LOGS = /stats|heartbeat|security|access|audit|ladybug|testtool|(^|[-_.])gc([-_.]|$)/i;

/**
 * Kiest het logbestand dat het moment waarschijnlijk bevat: een `.log`-bestand (geen
 * statistiek-, heartbeat- of auditlog) dat als eerste ná het moment nog is bijgewerkt
 * (roterende bestanden), anders het meest recente.
 */
export function pickLogFile(list: readonly LogEntry[], at: number): LogEntry | null {
  const files = list.filter((entry) => entry.type === 'file' && /\.log(\.\d+)?$/i.test(entry.name));
  if (!files.length) return null;
  const main = files.filter((entry) => !SIDE_LOGS.test(entry.name));
  const pool = main.length ? main : files;
  // Het eerste bestand dat ná het moment nog werd bijgewerkt, bevat het moment (rotatie);
  // bij gelijke tijd wint het actieve bestand (`x.log`) van een rotatie (`x.log.1`).
  const active = (entry: LogEntry) => (/\.log$/i.test(entry.name) ? 0 : 1);
  const after = pool
    .filter((entry) => entry.lastModified >= at)
    .sort((a, b) => a.lastModified - b.lastModified || active(a) - active(b));
  if (after.length) return after[0];
  return [...pool].sort((a, b) => b.lastModified - a.lastModified)[0];
}

/** Waarop Ladybug zoekt: correlatie-id, anders het oorspronkelijke bericht-id. */
export function ladybugId(message: {
  correlationId?: string;
  originalId?: string;
}): { label: string; value: string } | null {
  if (message.correlationId) return { label: 'Correlation ID', value: message.correlationId };
  if (message.originalId) return { label: 'Message ID', value: message.originalId };
  return null;
}

export type InvestigateKind = 'logs' | 'ladybug' | 'test' | 'statistics' | 'status';

export interface InvestigateLink {
  kind: InvestigateKind;
  label: string;
  /** Korte toelichting onder het label. */
  hint: string;
  icon: string;
  path: string | string[];
  query: Record<string, string>;
  /** Te kopiëren id (Ladybug). */
  copy?: { label: string; value: string };
  /** Bericht via routerstatus (Test a PipeLine), nooit in de URL. */
  message?: string;
}

export interface InvestigateContext {
  configuration: string;
  adapter: string;
  /** Moment van de fout (epoch ms). */
  at?: number;
  /** Expliciet member (overzicht over alle instanties); anders draagt de router het huidige. */
  member?: string;
  correlationId?: string;
  originalId?: string;
  /** Inhoud van het bericht, alleen voor routerstatus. */
  message?: string;
  /** Gekozen logbestand; zonder bestand opent de logbrowser met hetzelfde venster. */
  logFile?: { directory: string; name: string } | null;
  /** Status-link weglaten (al op Adapter Status). */
  omitStatus?: boolean;
}

/** Bouwt de links van het Investigate-blok; links zonder recht vallen weg. */
export function investigateLinks(
  context: InvestigateContext,
  can: (permission: string) => boolean,
): InvestigateLink[] {
  const member: Record<string, string> = context.member ? { member: context.member } : {};
  const links: InvestigateLink[] = [];
  if (can('getLogDirectory')) {
    // De bestandsviewer vraagt een eigen recht; zonder dat opent de map met hetzelfde venster.
    const file = can('getFileContent') ? context.logFile : null;
    const window = context.at ? windowParams(timeWindow(context.at)) : null;
    const query = { ...(window as Record<string, string> | null), ...member };
    links.push({
      kind: 'logs',
      label: context.at ? 'Logs around this moment' : 'Logs',
      hint: context.at
        ? file
          ? `${file.name}, ${windowLabel(DEFAULT_WINDOW)}`
          : `${windowLabel(DEFAULT_WINDOW)}, choose a log file`
        : 'Log files of this instance',
      icon: 'logging',
      path: file ? ['/logging', file.directory, file.name] : '/logging',
      query,
    });
  }
  if (can('getServiceListeners')) {
    const id = ladybugId(context);
    links.push({
      kind: 'ladybug',
      label: 'Ladybug report',
      hint: id ? `Copies the ${id.label.toLowerCase()} to search on` : 'Open the debugger',
      icon: 'search',
      path: '/testing/ladybug',
      query: member,
      ...(id ? { copy: id } : {}),
    });
  }
  if (can('testPipeLine')) {
    links.push({
      kind: 'test',
      label: context.message != null ? 'Test with this message' : 'Test a PipeLine',
      hint:
        context.message != null
          ? 'Opens Test a PipeLine with the message preloaded'
          : 'Open Test a PipeLine for this adapter',
      icon: 'testing',
      path: '/test-pipeline',
      query: { configuration: context.configuration, adapter: context.adapter, ...member },
      ...(context.message != null ? { message: context.message } : {}),
    });
  }
  if (can('getAdapterStatistics')) {
    links.push({
      kind: 'statistics',
      label: 'Statistics',
      hint: 'Processing times and counts',
      icon: 'stats',
      path: ['/', context.configuration, 'adapter', context.adapter, 'statistics'],
      query: member,
    });
  }
  if (can('getAdapters') && !context.omitStatus) {
    links.push({
      kind: 'status',
      label: 'Adapter Status',
      hint: 'Receivers, stores and state',
      icon: 'status',
      path: '/status',
      query: { configuration: context.configuration, adapter: context.adapter, ...member },
    });
  }
  return links;
}
