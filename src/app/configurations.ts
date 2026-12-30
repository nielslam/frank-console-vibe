/** Configuratiebeheer: types en pure hulpfuncties, los van Angular zodat ze direct te testen zijn. */

/** Rij uit `GET /server/configurations` (Frank 10.3.0). */
export interface ConfigurationInfo {
  name: string;
  state?: string;
  type?: string;
  version?: string;
  filename?: string;
  created?: string;
  user?: string;
  parent?: string;
  directory?: string;
  exception?: string;
  stubbed?: boolean;
  jdbcMigrator?: boolean;
}

/** Rij uit `GET /configurations/{name}/versions`. */
export interface ConfigurationVersion {
  name: string;
  version: string;
  filename?: string;
  created?: string;
  user?: string;
  /** Startversie: wordt geladen bij opstarten of handmatig herladen. */
  active?: boolean;
  /** Wordt bij het volgende geplande herlaadmoment geladen. */
  autoreload?: boolean;
  /** Draait op dit moment. */
  loaded?: boolean;
}

export const DATABASE_LOADER = 'DatabaseClassLoader';

/** Alleen configuraties uit de database hebben versies; zo toont de bestaande console het ook. */
export function hasVersions(configuration: Pick<ConfigurationInfo, 'type'>): boolean {
  return configuration.type === DATABASE_LOADER;
}

const LOADERS: Record<string, string> = {
  DatabaseClassLoader: 'Database',
  DirectoryClassLoader: 'Directory',
  WebAppClassLoader: 'Application',
  JarFileClassLoader: 'JAR file',
  ScanningDirectoryClassLoader: 'Directory (scan)',
  DummyClassLoader: 'Dummy',
};

export function loaderLabel(type: string | undefined): string {
  return type ? (LOADERS[type] ?? type) : 'Unknown';
}

export type Tone = 'neutral' | 'good' | 'warn' | 'error' | 'info';

/** Statuspil per runstate; `exception` wint altijd. */
export function stateChip(configuration: ConfigurationInfo): { tone: Tone; label: string } {
  if (configuration.exception) return { tone: 'error', label: 'Error while loading' };
  const states: Record<string, { tone: Tone; label: string }> = {
    STARTED: { tone: 'good', label: 'Started' },
    STARTING: { tone: 'info', label: 'Starting' },
    STOPPED: { tone: 'neutral', label: 'Stopped' },
    STOPPING: { tone: 'info', label: 'Stopping' },
    ERROR: { tone: 'error', label: 'Error' },
    EXCEPTION_STARTING: { tone: 'error', label: 'Error while starting' },
    EXCEPTION_STOPPING: { tone: 'error', label: 'Error while stopping' },
  };
  return (
    states[configuration.state ?? ''] ?? { tone: 'warn', label: configuration.state ?? 'Unknown' }
  );
}

/** Hoofdletterongevoelig zoeken op naam, versie, type, bestand en gebruiker. */
export function matches(
  item: Partial<Record<'name' | 'version' | 'type' | 'filename' | 'user', string>>,
  query: string,
): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return true;
  return [item.name, item.version, item.type, loaderLabel(item.type), item.filename, item.user]
    .filter(Boolean)
    .some((value) => value!.toLocaleLowerCase().includes(needle));
}

export function versionPath(configuration: string, version?: string): string {
  return (
    'configurations/' +
    encodeURIComponent(configuration) +
    (version === undefined ? '' : '/versions/' + encodeURIComponent(version))
  );
}

/** Nieuwste eerst; Frank levert `created` als `yyyy-MM-dd HH:mm:ss[.SSS]`. */
export function sortVersions(versions: ConfigurationVersion[]): ConfigurationVersion[] {
  return [...versions].sort(
    (a, b) =>
      (b.created ?? '').localeCompare(a.created ?? '') || b.version.localeCompare(a.version),
  );
}

/** Twee versies uit `?compare=a,b`; komma's in versies worden met %2C in de URL gezet. */
export function readCompare(value: string | null): [string, string] | null {
  const parts = (value ?? '').split(',').map((part) => decodeURIComponent(part));
  return parts.length === 2 && parts[0] && parts[1] && parts[0] !== parts[1]
    ? [parts[0], parts[1]]
    : null;
}

export function writeCompare(pair: [string, string]): string {
  return pair.map((part) => encodeURIComponent(part)).join(',');
}

/* ---------- Upload ---------- */

export const ACCEPTED_EXTENSIONS = ['.zip', '.jar'];

export interface UploadCheck {
  /** Blokkerende fout: verzenden kan niet. */
  error?: string;
  /** Gevonden naam en versie per configuratie in het archief (uit BuildInfo.properties). */
  detected: Array<{ name: string; version: string }>;
  /** Archief zonder BuildInfo maar met MANIFEST.MF: Frank leest naam en versie zelf. */
  manifestOnly?: boolean;
}

/** Controle vóór verzenden, op dezelfde eisen als Frank 10.3.0 bij `POST /configurations`. */
export function checkUpload(
  file: { name: string; size: number },
  entries: ZipEntry[] | null,
): UploadCheck {
  const extension = /\.[^.]+$/.exec(file.name.toLowerCase())?.[0] ?? '';
  if (!ACCEPTED_EXTENSIONS.includes(extension))
    return {
      error: `This file type is not supported (${extension || 'no extension'}). Choose a .zip or .jar.`,
      detected: [],
    };
  if (file.size === 0) return { error: 'The file is empty.', detected: [] };
  if (!entries)
    return {
      error: 'This file is not a valid zip archive. Frank cannot read it.',
      detected: [],
    };
  const buildInfo = entries.filter((entry) => /(^|\/)BuildInfo\.properties$/i.test(entry.name));
  const manifest = entries.some((entry) => /^META-INF\/MANIFEST\.MF$/i.test(entry.name));
  if (!buildInfo.length && !manifest)
    return {
      error:
        'The archive contains no BuildInfo.properties or META-INF/MANIFEST.MF. Frank needs one of them to determine name and version.',
      detected: [],
    };
  return { detected: [], manifestOnly: !buildInfo.length };
}

/** Leest `configuration.name` en `configuration.version` uit een BuildInfo.properties. */
export function parseBuildInfo(text: string): { name: string; version: string } | null {
  const values: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([^#!=:\s]+)\s*[=:]\s*(.*?)\s*$/.exec(line);
    if (match) values[match[1]] = match[2];
  }
  const name = values['configuration.name'];
  const version = values['configuration.version'];
  return name && version ? { name, version } : null;
}

export interface UploadOutcome {
  key: string;
  name: string;
  version: string;
  ok: boolean;
  message: string;
}

/** Frank antwoordt met `{"Naam: versie": "loaded" | foutmelding}` per configuratie. */
export function uploadOutcomes(body: unknown): UploadOutcome[] {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [];
  return Object.entries(body as Record<string, unknown>).map(([key, value]) => {
    const split = key.indexOf(': ');
    const message = String(value);
    return {
      key,
      name: split > 0 ? key.slice(0, split) : key,
      version: split > 0 ? key.slice(split + 2) : '',
      ok: message === 'loaded',
      message: message === 'loaded' ? 'Saved' : truncate(message, 300),
    };
  });
}

/** Vertaalt bekende uploadfouten van Frank 10.3.0 naar een concrete melding. */
export function uploadFailure(status: number, reason: string, denied: boolean): string {
  if (denied) return 'Your role may not upload configurations. Frank refused the upload.';
  if (/unique index or primary key|already exists|duplicate/i.test(reason))
    return 'Conflict: this version of the configuration already exists in the database. Increase the version in BuildInfo.properties and try again.';
  if (/MANIFEST\.MF|BuildInfo\.properties/.test(reason))
    return 'Frank found no valid BuildInfo.properties or META-INF/MANIFEST.MF in the archive.';
  if (status === 413) return 'The file is too large for the server.';
  if (status === 400) return 'Frank rejected the upload: the form is incomplete.';
  return `Upload failed (${status || 'network error'})${reason ? ': ' + truncate(reason, 300) : ''}`;
}

export function truncate(value: string, max: number): string {
  return value.length > max ? value.slice(0, max - 1) + '…' : value;
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} kB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

/* ---------- Zip lezen (alleen centrale directory en tekstbestanden) ---------- */

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  offset: number;
}

/** Leest de centrale directory; `null` als dit geen zip-archief is. */
export function zipEntries(data: Uint8Array): ZipEntry[] | null {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.byteLength < 22 || view.getUint32(0, true) !== 0x04034b50) return null;
  let end = -1;
  for (let i = data.byteLength - 22; i >= Math.max(0, data.byteLength - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const count = view.getUint16(end + 10, true);
  let position = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (position + 46 > data.byteLength || view.getUint32(position, true) !== 0x02014b50)
      return null;
    const nameLength = view.getUint16(position + 28, true);
    const extraLength = view.getUint16(position + 30, true);
    const commentLength = view.getUint16(position + 32, true);
    entries.push({
      method: view.getUint16(position + 10, true),
      compressedSize: view.getUint32(position + 20, true),
      size: view.getUint32(position + 24, true),
      offset: view.getUint32(position + 42, true),
      name: decoder.decode(data.subarray(position + 46, position + 46 + nameLength)),
    });
    position += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** Pakt één bestand uit (opgeslagen of deflate). */
export async function zipText(data: Uint8Array, entry: ZipEntry): Promise<string> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (view.getUint32(entry.offset, true) !== 0x04034b50) throw new Error('Invalid zip entry');
  const start =
    entry.offset +
    30 +
    view.getUint16(entry.offset + 26, true) +
    view.getUint16(entry.offset + 28, true);
  const raw = data.slice(start, start + entry.compressedSize);
  if (entry.method === 0) return new TextDecoder().decode(raw);
  if (entry.method !== 8) throw new Error('Unsupported compression');
  // De opgegeven grootte komt uit het archief zelf: lees in stukken en stop bij overschrijding (zip-bom).
  const limit = Math.min(entry.size, 1_000_000);
  const reader = new Blob([raw])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader();
  const out = new Uint8Array(limit);
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (total + value.length > limit) {
      await reader.cancel();
      throw new Error('Uncompressed size differs from the stated size');
    }
    out.set(value, total);
    total += value.length;
  }
  if (total !== entry.size) throw new Error('Uncompressed size differs from the stated size');
  return new TextDecoder().decode(out.subarray(0, total));
}

/** Bestanden die als tekst te vergelijken zijn; binaire en grote bestanden blijven buiten beeld. */
export function isComparable(entry: ZipEntry): boolean {
  return (
    !entry.name.endsWith('/') &&
    entry.size <= 1_000_000 &&
    /\.(xml|xsd|xsl|xslt|properties|json|ya?ml|txt|wsdl|mf)$/i.test(entry.name)
  );
}

/* ---------- Regelvergelijking ---------- */

export interface DiffLine {
  kind: 'same' | 'add' | 'del' | 'gap';
  text: string;
  left?: number;
  right?: number;
}

const MAX_CELLS = 4_000_000;

/** Regel-diff met LCS en ingeklapte context; `null` als de bestanden te groot zijn. */
export function diffLines(before: string, after: string, context = 3): DiffLine[] | null {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const n = endA - start;
  const m = endB - start;
  if (n * m > MAX_CELLS) return null;
  // lengths[i][j] = LCS van a[start+i..] en b[start+j..]
  const width = m + 1;
  const lengths = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lengths[i * width + j] =
        a[start + i] === b[start + j]
          ? lengths[(i + 1) * width + j + 1] + 1
          : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
  const all: DiffLine[] = [];
  for (let k = 0; k < start; k++) all.push({ kind: 'same', text: a[k], left: k + 1, right: k + 1 });
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[start + i] === b[start + j]) {
      all.push({ kind: 'same', text: a[start + i], left: start + i + 1, right: start + j + 1 });
      i++;
      j++;
    } else if (i < n && (j === m || lengths[(i + 1) * width + j] >= lengths[i * width + j + 1])) {
      all.push({ kind: 'del', text: a[start + i], left: start + i + 1 });
      i++;
    } else {
      all.push({ kind: 'add', text: b[start + j], right: start + j + 1 });
      j++;
    }
  }
  for (let k = 0; k < a.length - endA; k++)
    all.push({ kind: 'same', text: a[endA + k], left: endA + k + 1, right: endB + k + 1 });
  // Alleen context rond wijzigingen tonen.
  const keep = all.map(() => false);
  all.forEach((line, index) => {
    if (line.kind === 'same') return;
    for (let k = Math.max(0, index - context); k <= Math.min(all.length - 1, index + context); k++)
      keep[k] = true;
  });
  const result: DiffLine[] = [];
  let hidden = 0;
  all.forEach((line, index) => {
    if (keep[index]) {
      if (hidden) result.push({ kind: 'gap', text: `${hidden} unchanged lines` });
      hidden = 0;
      result.push(line);
    } else hidden++;
  });
  if (hidden && result.length) result.push({ kind: 'gap', text: `${hidden} unchanged lines` });
  return result;
}

export interface FileComparison {
  path: string;
  status: 'changed' | 'added' | 'removed' | 'same' | 'skipped';
  lines?: DiffLine[] | null;
}

/** Vergelijkt twee versie-archieven bestand voor bestand. */
export async function compareArchives(
  before: Uint8Array,
  after: Uint8Array,
): Promise<FileComparison[]> {
  const left = zipEntries(before);
  const right = zipEntries(after);
  if (!left || !right) throw new Error('One of the versions is not a valid zip archive.');
  const byName = (entries: ZipEntry[]) =>
    new Map(
      entries.filter((entry) => !entry.name.endsWith('/')).map((entry) => [entry.name, entry]),
    );
  const a = byName(left);
  const b = byName(right);
  const paths = [...new Set([...a.keys(), ...b.keys()])].sort();
  const result: FileComparison[] = [];
  for (const path of paths) {
    const x = a.get(path);
    const y = b.get(path);
    if (!x) result.push({ path, status: 'added' });
    else if (!y) result.push({ path, status: 'removed' });
    else if (!isComparable(x) || !isComparable(y))
      result.push({
        path,
        status: x.size === y.size && x.compressedSize === y.compressedSize ? 'same' : 'skipped',
      });
    else {
      const texts = await Promise.all([zipText(before, x), zipText(after, y)]).catch(() => null);
      if (!texts) {
        result.push({ path, status: 'skipped' });
        continue;
      }
      const [one, two] = texts;
      result.push(
        one === two
          ? { path, status: 'same' }
          : { path, status: 'changed', lines: diffLines(one, two) },
      );
    }
  }
  return result;
}

/** Meldingstoon van de configuratieschermen naar de status van `ff-page-banner`. */
export function bannerStatus(
  tone: 'success' | 'warn' | 'danger' | 'info',
): 'success' | 'warning' | 'error' | 'info' {
  return tone === 'warn' ? 'warning' : tone === 'danger' ? 'error' : tone;
}
