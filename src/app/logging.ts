// Pure hulpfuncties voor logbrowser, bestandsviewer en runtime-informatie.
// Los van Angular, zodat begrenzing, filtering en links te testen zijn.

/** Contract van `GET /logging` in Frank 10.3.0 (`JsonDirectoryInfo`). */
export interface LogEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  lastModified: number;
  size?: number;
  sizeDisplay?: string;
}

export interface LogDirectory {
  count: number;
  directory: string;
  wildcard: string;
  list: LogEntry[];
}

export const LEVELS = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR'] as const;
export type Level = (typeof LEVELS)[number];

/** Keuzes voor het niveaufilter: "vanaf" een niveau, zoals in gangbare logviewers. */
export const LEVEL_FILTERS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '', label: 'All levels' },
  { value: 'ERROR', label: 'ERROR only' },
  { value: 'WARN', label: 'WARN and higher' },
  { value: 'INFO', label: 'INFO and higher' },
  { value: 'DEBUG', label: 'DEBUG and higher' },
];

/** Aantal laatste regels dat de viewer toont; grote bestanden blijven zo bruikbaar. */
export const TAIL_SIZES = [200, 1000, 5000] as const;
export const DEFAULT_TAIL = 1000;
/** Bovengrens voor wat de browser ophaalt; daarboven wordt de download afgebroken. */
export const MAX_BYTES = 10 * 1024 * 1024;
/** Na deze tijd markeert de console een opgehaald resultaat als mogelijk verouderd. */
export const STALE_AFTER_MS = 2 * 60 * 1000;

export type SortKey = 'name' | 'lastModified' | 'size';

/** Mappen eerst (met `..` bovenaan), daarna op de gekozen kolom. */
export function sortEntries(list: LogEntry[], key: SortKey, descending: boolean): LogEntry[] {
  const direction = descending ? -1 : 1;
  return [...list].sort((a, b) => {
    if (a.name === '..') return -1;
    if (b.name === '..') return 1;
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
    const result =
      key === 'name'
        ? a.name.localeCompare(b.name, undefined, { numeric: true })
        : ((a[key] ?? 0) as number) - ((b[key] ?? 0) as number);
    return result * direction || a.name.localeCompare(b.name);
  });
}

export function filterEntries(list: LogEntry[], query: string): LogEntry[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return list;
  return list.filter(
    (entry) => entry.name === '..' || entry.name.toLocaleLowerCase().includes(needle),
  );
}

/** Kruimelpad van een absoluut pad: elk deel linkt naar zijn eigen map. */
export function pathCrumbs(directory: string): Array<{ label: string; path: string }> {
  const windows = /^[A-Za-z]:[\\/]/.test(directory);
  const separator = windows ? '\\' : '/';
  const parts = directory.split(/[\\/]/).filter(Boolean);
  const crumbs: Array<{ label: string; path: string }> = [];
  let current = '';
  parts.forEach((part, index) => {
    current = index === 0 ? (windows ? part : '/' + part) : current + separator + part;
    crumbs.push({ label: part, path: windows && index === 0 ? current + separator : current });
  });
  return crumbs;
}

/** Laatste padsegment, voor titel en bestandsnaam. */
export function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** Map van een bestandspad; de bestaande console bewaart die als apart routesegment. */
export function joinPath(directory: string, file: string): string {
  const separator = directory.includes('\\') && !directory.includes('/') ? '\\' : '/';
  return directory.replace(/[\\/]+$/, '') + separator + file;
}

/** Niveau van een logregel volgens de gangbare Frank-layouts (`|INFO|`, ` WARN `, `[ERROR]`). */
export function levelOf(line: string): Level | null {
  const match = /(?:^|[\s|[(])(TRACE|DEBUG|INFO|WARN|WARNING|ERROR|FATAL)(?=[\s|\])]|$)/.exec(
    line.slice(0, 200),
  );
  if (!match) return null;
  if (match[1] === 'WARNING') return 'WARN';
  if (match[1] === 'FATAL') return 'ERROR';
  return match[1] as Level;
}

/**
 * Tijdstip aan het begin van een logregel in de gangbare Frank-layouts
 * (`2026-12-14 10:15:30,123`, `2026-12-14T10:15:30.123`), in lokale tijd van de browser.
 */
export function timeOf(line: string): number | null {
  const match = /^\D{0,3}(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:[,.](\d{1,3}))?/.exec(
    line,
  );
  if (!match) return null;
  const [, y, mo, d, h, mi, s, ms] = match;
  const value = new Date(+y, +mo - 1, +d, +h, +mi, +s, ms ? +ms.padEnd(3, '0') : 0).getTime();
  return Number.isFinite(value) ? value : null;
}

export interface LogLine {
  /** 1-gebaseerd regelnummer in het geladen bestand. */
  number: number;
  text: string;
  level: Level | null;
}

export interface LineView {
  lines: LogLine[];
  /** Regels die aan filter en niveau voldoen, vóór begrenzing. */
  matched: number;
  total: number;
  /** Gevonden regels vóór en na het getoonde venster. */
  before: number;
  after: number;
}

/**
 * Filtert op tekst en minimumniveau en houdt de laatste `tail` regels over.
 * Ligt regel `around` buiten dat venster, dan toont de viewer een venster rond die regel.
 * Vervolgregels (zoals een stacktrace) erven het niveau van de regel erboven.
 */
export function viewLines(
  text: string,
  query: string,
  minLevel: string,
  tail: number,
  around = 0,
  window: { from: number; to: number } | null = null,
): LineView {
  const all = text.split(/\r?\n/);
  if (all.length && all[all.length - 1] === '') all.pop();
  const needle = query.trim().toLocaleLowerCase();
  const threshold = minLevel ? LEVELS.indexOf(minLevel as Level) : -1;
  const matched: LogLine[] = [];
  let inherited: Level | null = null;
  // Vervolgregels (stacktraces) erven het tijdstip van de regel erboven.
  let time: number | null = null;
  for (let index = 0; index < all.length; index++) {
    const line = all[index];
    const own = levelOf(line);
    if (own) inherited = own;
    const level = own ?? inherited;
    if (window) {
      time = timeOf(line) ?? time;
      if (time === null || time < window.from || time > window.to) continue;
    }
    if (threshold >= 0 && (level === null || LEVELS.indexOf(level) < threshold)) continue;
    if (needle && !line.toLocaleLowerCase().includes(needle)) continue;
    matched.push({ number: index + 1, text: line, level: own });
  }
  let start = Math.max(0, matched.length - tail);
  if (around > 0 && !matched.slice(start).some((line) => line.number === around)) {
    const position = matched.findIndex((line) => line.number >= around);
    if (position >= 0)
      start = Math.max(0, Math.min(position - Math.floor(tail / 2), matched.length - tail));
  }
  const lines = matched.slice(start, start + tail);
  return {
    lines,
    matched: matched.length,
    total: all.length,
    before: start,
    after: matched.length - start - lines.length,
  };
}

/** Bekende namen (adapters, configuraties) die in de getoonde regels voorkomen. */
export function mentions(lines: LogLine[], names: string[]): string[] {
  const found = new Set<string>();
  const remaining = names.filter((name) => name.length >= 3);
  for (const line of lines) {
    for (const name of remaining) {
      if (!found.has(name) && line.text.includes(name)) found.add(name);
    }
    if (found.size === remaining.length) break;
  }
  return remaining.filter((name) => found.has(name));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KiB', 'MiB', 'GiB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toLocaleString('en-GB', { maximumFractionDigits: 1 })} ${units[unit]}`;
}

/** `GET /environmentvariables`: groepen met sleutel/waarde; waarden alleen tonen, nooit indexeren. */
export interface EnvironmentData {
  'Application Constants'?: Record<string, Record<string, string>>;
  'Environment Variables'?: Record<string, string>;
  'System Properties'?: Record<string, string>;
}

export interface Property {
  key: string;
  value: string;
}

export function toProperties(
  source: Record<string, string> | undefined,
  query: string,
): Property[] {
  const needle = query.trim().toLocaleLowerCase();
  return Object.entries(source ?? {})
    .map(([key, value]) => ({ key, value: String(value ?? '') }))
    .filter(
      (row) =>
        !needle ||
        row.key.toLocaleLowerCase().includes(needle) ||
        row.value.toLocaleLowerCase().includes(needle),
    )
    .sort((a, b) => a.key.localeCompare(b.key));
}

/** `GET /connections`. */
export interface Connection {
  domain: string;
  destination: string;
  adapterName: string;
  componentName: string;
  direction: string;
}

export function filterConnections(
  rows: Connection[],
  query: string,
  direction: string,
  domain: string,
): Connection[] {
  const needle = query.trim().toLocaleLowerCase();
  return rows.filter(
    (row) =>
      (!direction || row.direction === direction) &&
      (!domain || row.domain === domain) &&
      (!needle ||
        [row.adapterName, row.componentName, row.destination, row.domain].some((value) =>
          (value ?? '').toLocaleLowerCase().includes(needle),
        )),
  );
}

/** `GET /server/logging`. */
export interface LogSettings {
  errorLevels: string[];
  loglevel: string;
  logIntermediaryResults: boolean;
  enableDebugger: boolean;
  maxMessageLength: number;
}

/** `GET /server/logging/settings`. */
export interface LogDefinitions {
  loggers: Record<string, string>;
  definitions?: Array<{ name: string; level: string; appenders?: string[] }>;
}

/** Alleen gewijzigde velden gaan mee; Frank logt elke wijziging in het securitylog. */
export function settingsChanges(
  before: LogSettings,
  after: LogSettings,
): Array<{ label: string; from: string; to: string }> {
  const rows: Array<{ label: string; from: string; to: string }> = [];
  const text = (value: boolean) => (value ? 'on' : 'off');
  if (before.loglevel !== after.loglevel)
    rows.push({ label: 'Root log level', from: before.loglevel, to: after.loglevel });
  if (before.logIntermediaryResults !== after.logIntermediaryResults)
    rows.push({
      label: 'Log intermediary results',
      from: text(before.logIntermediaryResults),
      to: text(after.logIntermediaryResults),
    });
  if (before.maxMessageLength !== after.maxMessageLength)
    rows.push({
      label: 'Maximum message length',
      from: lengthText(before.maxMessageLength),
      to: lengthText(after.maxMessageLength),
    });
  if (before.enableDebugger !== after.enableDebugger)
    rows.push({
      label: 'Ladybug-debugger',
      from: text(before.enableDebugger),
      to: text(after.enableDebugger),
    });
  return rows;
}

export function lengthText(value: number): string {
  return value < 0 ? 'unlimited (-1)' : `${value} characters`;
}
