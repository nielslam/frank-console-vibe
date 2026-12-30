// Pure hulpfuncties voor berichtopslag (Message Logs, Message Stores, Error Stores).
// Zonder Angular, zodat soort, URL-status en payloadweergave los te testen zijn.

export type StorageSource = 'receivers' | 'pipes';

export interface StoreLocation {
  configuration: string;
  adapter: string;
  source: StorageSource;
  sourceName: string;
  processState: string;
}

export interface StoreField {
  fieldName: string;
  property: string;
  displayName: string;
  type: string;
}

export interface StoredMessage {
  id: string;
  originalId?: string;
  correlationId?: string;
  type?: string;
  host?: string;
  insertDate?: number;
  expiryDate?: number;
  comment?: string;
  label?: string;
  position?: number;
  message?: string;
}

export interface StoreList {
  totalMessages: number;
  skipMessages: number;
  messageCount: number;
  recordsFiltered: number;
  messages: StoredMessage[];
  fields?: StoreField[];
  targetStates?: Record<string, { name: string }>;
}

export type StoreKind = 'error' | 'queue' | 'audit' | 'hold' | 'processing';

export interface StoreDescription {
  kind: StoreKind;
  /** Korte Nederlandse naam voor kop en zoekresultaat. */
  title: string;
  /** Wat iemand bekijkt en wat dat betekent voor acties. */
  explanation: string;
  tone: 'error' | 'warn' | 'good' | 'neutral' | 'info';
}

/** Duidt de opslag zodat altijd zichtbaar is of het om een auditlog, wachtrij of foutopslag gaat. */
export function describeStore(
  location: Pick<StoreLocation, 'source' | 'processState'>,
): StoreDescription {
  if (location.source === 'pipes') {
    return {
      kind: 'audit',
      title: 'Pipe message log',
      explanation:
        'Audit log: copies of messages this pipe has sent. Viewing and downloading changes nothing.',
      tone: 'good',
    };
  }
  switch (location.processState) {
    case 'Error':
      return {
        kind: 'error',
        title: 'Error store',
        explanation:
          'Error store: messages whose processing failed. Resending runs the adapter again.',
        tone: 'error',
      };
    case 'Available':
      return {
        kind: 'queue',
        title: 'Queue',
        explanation: 'Queue: messages ready to be processed by this receiver.',
        tone: 'info',
      };
    case 'InProcess':
      return {
        kind: 'processing',
        title: 'In Process',
        explanation:
          'Queue: messages currently being processed. They may still be active in the background.',
        tone: 'warn',
      };
    case 'Hold':
      return {
        kind: 'hold',
        title: 'On Hold',
        explanation: 'Queue: messages deliberately held that are not processed automatically.',
        tone: 'warn',
      };
    case 'Done':
      return {
        kind: 'audit',
        title: 'Message Log',
        explanation:
          'Audit log: messages this receiver has processed. Viewing and downloading changes nothing.',
        tone: 'good',
      };
    default:
      return {
        kind: 'queue',
        title: location.processState,
        explanation: 'Message storage of this receiver.',
        tone: 'neutral',
      };
  }
}

export function storeTitle(location: Pick<StoreLocation, 'source' | 'processState'>): string {
  return describeStore(location).title;
}

/** Hashpad zoals in de bestaande console, met gecodeerde segmenten. */
export function storePath(location: StoreLocation): string {
  return (
    '/' +
    [
      location.configuration,
      'adapters',
      location.adapter,
      location.source,
      location.sourceName,
      'stores',
      location.processState,
    ]
      .map(encodeURIComponent)
      .join('/')
  );
}

/** REST-pad onder `/iaf/api/`. */
export function storeApiPath(location: StoreLocation): string {
  return (
    'configurations/' +
    encodeURIComponent(location.configuration) +
    '/adapters/' +
    encodeURIComponent(location.adapter) +
    '/' +
    location.source +
    '/' +
    encodeURIComponent(location.sourceName) +
    '/stores/' +
    encodeURIComponent(location.processState)
  );
}

/** De API verwacht enkelvoudige bericht-ID's als Base64 (UTF-8), omdat ID's `/` kunnen bevatten. */
export function encodeMessageId(id: string): string {
  const bytes = new TextEncoder().encode(id);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

// ---- Filters en URL-status ----

/** Tekstfilters die de server ondersteunt, met hun queryparameter in de API. */
export const TEXT_FILTERS: ReadonlyArray<{ param: string; property: string; label: string }> = [
  { param: 'id', property: 'id', label: 'Storage ID' },
  { param: 'messageId', property: 'originalId', label: 'Original message ID' },
  { param: 'correlationId', property: 'correlationId', label: 'Correlation ID' },
  { param: 'comment', property: 'comment', label: 'Comment' },
  { param: 'label', property: 'label', label: 'Label' },
  { param: 'host', property: 'host', label: 'Host' },
  { param: 'type', property: 'type', label: 'Type' },
  { param: 'message', property: 'message', label: 'Content contains' },
];
export const DATE_FILTERS = [
  { param: 'startDate', label: 'From' },
  { param: 'endDate', label: 'Up to and including' },
] as const;
export const FILTER_PARAMS = [...TEXT_FILTERS.map((f) => f.param), 'startDate', 'endDate'];
export const PAGE_SIZES = [10, 20, 50, 100];

export interface StoreQuery {
  filters: Record<string, string>;
  page: number;
  size: number;
  sort: 'DESC' | 'ASC';
  hidden: string[];
}

type ParamReader = { get(name: string): string | null };

export function readQuery(params: ParamReader): StoreQuery {
  const filters: Record<string, string> = {};
  for (const name of FILTER_PARAMS) {
    const value = params.get(name)?.trim();
    if (value) filters[name] = value;
  }
  const page = Math.max(1, Math.floor(Number(params.get('page')) || 1));
  const size = Number(params.get('size'));
  return {
    filters,
    page,
    size: PAGE_SIZES.includes(size) ? size : 20,
    sort: params.get('sort') === 'ASC' ? 'ASC' : 'DESC',
    hidden: (params.get('hide') ?? '').split(',').filter(Boolean),
  };
}

/** Queryparameters voor de lijst-URL; standaardwaarden blijven weg zodat links kort blijven. */
export function writeQuery(query: StoreQuery): Record<string, string | null> {
  const result: Record<string, string | null> = {};
  for (const name of FILTER_PARAMS) result[name] = query.filters[name] || null;
  result['page'] = query.page > 1 ? String(query.page) : null;
  result['size'] = query.size !== 20 ? String(query.size) : null;
  result['sort'] = query.sort === 'ASC' ? 'ASC' : null;
  result['hide'] = query.hidden.length ? query.hidden.join(',') : null;
  return result;
}

/** Parameters voor `GET S`, zoals de bestaande console ze verstuurt. */
export function apiParams(query: StoreQuery): Record<string, string> {
  return {
    max: String(query.size),
    skip: String((query.page - 1) * query.size),
    sort: query.sort,
    ...query.filters,
  };
}

// ---- Begrensde weergave ----

export const PREVIEW_LIMIT = 20_000;

export function truncate(value: string | undefined, limit = 160): string {
  if (!value) return '';
  const flat = value.replace(/\s+/g, ' ').trim();
  return flat.length > limit ? flat.slice(0, limit - 1) + '…' : flat;
}

export type PayloadFormat = 'xml' | 'json' | 'text' | 'invalid-xml' | 'invalid-json' | 'empty';

export interface PayloadView {
  format: PayloadFormat;
  formatLabel: string;
  length: number;
  shown: string;
  truncated: boolean;
  /** Aantal vervangen stuurtekens; een hint dat de inhoud binair of beschadigd is. */
  controlCharacters: number;
}

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function detectFormat(
  payload: string,
  parseXml: (text: string) => boolean = () => true,
): PayloadFormat {
  const text = payload.trim();
  if (!text || text === '<no message found/>') return 'empty';
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      JSON.parse(text);
      return 'json';
    } catch {
      return 'invalid-json';
    }
  }
  if (text.startsWith('<')) return parseXml(text) ? 'xml' : 'invalid-xml';
  return 'text';
}

const FORMAT_LABELS: Record<PayloadFormat, string> = {
  xml: 'XML',
  json: 'JSON',
  text: 'Text',
  'invalid-xml': 'Invalid XML',
  'invalid-json': 'Invalid JSON',
  empty: 'No content',
};

/** Toont hooguit `limit` tekens en maakt stuurtekens zichtbaar, zodat grote of kapotte payloads leesbaar blijven. */
export function payloadView(
  payload: string | undefined,
  limit = PREVIEW_LIMIT,
  parseXml?: (text: string) => boolean,
): PayloadView {
  const value = payload ?? '';
  const format = detectFormat(value, parseXml);
  const head = value.slice(0, limit);
  let controlCharacters = 0;
  const shown = head.replace(CONTROL, () => {
    controlCharacters++;
    return '�';
  });
  return {
    format,
    formatLabel: FORMAT_LABELS[format],
    length: value.length,
    shown,
    truncated: value.length > limit,
    controlCharacters,
  };
}

/** Leest de bestandsnaam uit `Content-Disposition`, met een veilige terugval. */
export function downloadName(header: string | null, fallback: string): string {
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header ?? '');
  const name = match ? decodeURIComponent(match[1]) : fallback;
  return name.replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_');
}

/** Bij 202 geeft de API per mislukt ID een melding terug. */
export function partialFailures(body: unknown): string[] {
  if (!Array.isArray(body)) return [];
  // Redenen kunnen payload citeren: per regel begrensd, en hooguit 20 regels.
  const lines = body
    .slice(0, 20)
    .map(String)
    .map((reason) => (reason.length > 300 ? reason.slice(0, 299) + '…' : reason));
  if (body.length > 20) lines.push(`… and ${body.length - 20} more errors.`);
  return lines;
}

/** Toon van een melding naar de status van `ff-page-banner`. */
export function bannerStatus(tone: 'success' | 'warn' | 'danger'): 'success' | 'warning' | 'error' {
  return tone === 'success' ? 'success' : tone === 'warn' ? 'warning' : 'error';
}
