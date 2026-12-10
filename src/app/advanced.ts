// Geavanceerd (#12): pure helpers zonder Angular voor de specialistische beheertools, zodat
// catalogus, rechten, formulieren en links los te testen zijn. Contracten volgen Frank 10.3.0
// (`ExecuteJdbcQuery`, `BrowseJdbcTable`, `IbisstoreSummary`, `LiquibaseScript`, `BrowseQueue`,
// `SendJmsMessage`, `InlineMessageStoreOverview`, `SecurityItems`, `Webservices`).

import { storePath } from './message-store';

export type AdvancedGroup = 'database' | 'messaging' | 'integration' | 'diagnostics';

export interface AdvancedTool {
  id: string;
  title: string;
  path: string;
  group: AdvancedGroup;
  /** Discoverynaam die upstream de route bewaakt (`linkName`). */
  permission: string;
  /** Naam in de bestaande console. */
  legacy: string;
  summary: string;
  /** Voert de tool een wijziging uit? Dan altijd eerst een bevestiging. */
  mutates?: boolean;
}

export const GROUP_TITLES: Record<AdvancedGroup, string> = {
  database: 'Database',
  messaging: 'Berichtenverkeer',
  integration: 'Integraties en beveiliging',
  diagnostics: 'Diagnostiek en versie',
};

/** Recht dat iedere consolerol heeft; voor schermen zonder upstream routeguard. */
export const ANY_ROLE = 'getServiceListeners';

export const ADVANCED_TOOLS: readonly AdvancedTool[] = [
  {
    id: 'jdbc-query',
    title: 'Query uitvoeren',
    path: '/jdbc/execute-query',
    group: 'database',
    permission: 'executeJdbcQuery',
    legacy: 'Execute JDBC Query',
    summary: 'Voer een SQL-query uit op een datasource. Kan gegevens wijzigen.',
    mutates: true,
  },
  {
    id: 'jdbc-browse',
    title: 'Tabellen bekijken',
    path: '/jdbc/browse-tables',
    group: 'database',
    permission: 'browseJdbcTable',
    legacy: 'Browse JDBC Tables',
    summary: 'Blader door de rijen van één tabel, met filter, sortering en rijbereik.',
  },
  {
    id: 'ibisstore',
    title: 'Ibisstore-overzicht',
    path: '/ibisstore-summary',
    group: 'database',
    permission: 'getIbisStoreSummary',
    legacy: 'Ibisstore Summary',
    summary: 'Aantallen in de IBISSTORE per type, slot en datum, met links naar de berichtopslag.',
  },
  {
    id: 'liquibase',
    title: 'Liquibase',
    path: '/liquibase',
    group: 'database',
    permission: 'generateSQL',
    legacy: 'Liquibase Script',
    summary: 'Download de changelogs of genereer de SQL die een changelog zou uitvoeren.',
  },
  {
    id: 'jms-browse',
    title: 'JMS-queue bekijken',
    path: '/jms/browse-queue',
    group: 'messaging',
    permission: 'browseQueue',
    legacy: 'Browse JMS Queue',
    summary: 'Bekijk de berichten op een queue of topic zonder ze te verwerken.',
  },
  {
    id: 'jms-send',
    title: 'JMS-bericht versturen',
    path: '/jms/send-message',
    group: 'messaging',
    permission: 'putJmsMessage',
    legacy: 'Send JMS Message',
    summary: 'Zet een nieuw bericht op een queue of topic.',
    mutates: true,
  },
  {
    id: 'inline-stores',
    title: 'Inline stores',
    path: '/inlinestores/overview',
    group: 'messaging',
    permission: 'getMessageBrowsers',
    legacy: 'InlineStore Overview',
    summary: 'Receivers met berichten in een inline store, per status, met links naar de lijst.',
  },
  {
    id: 'webservices',
    title: 'Webservices',
    path: '/webservices',
    group: 'integration',
    permission: 'getWebServices',
    legacy: 'Webservices',
    summary:
      'Services, API-listeners en WSDL’s van deze instantie, met OpenAPI- en WSDL-downloads.',
  },
  {
    id: 'security-items',
    title: 'Security Items',
    path: '/security-items',
    group: 'integration',
    permission: 'getSecurityItems',
    legacy: 'Security Items',
    summary: 'Rollen, verlopende certificaten, datasources, JMS-realms, TLS en XML-componenten.',
  },
  {
    id: 'websocket-test',
    title: 'WebSocket-test',
    path: '/websocket-test',
    group: 'diagnostics',
    permission: ANY_ROLE,
    legacy: 'Websocket Test',
    summary: 'Controleer of live updates via de WebSocket van de console werken.',
  },
  {
    id: 'version',
    title: 'Versie-informatie',
    path: '/iaf-update',
    group: 'diagnostics',
    permission: ANY_ROLE,
    legacy: 'FF! update',
    summary: 'Frameworkversie, instantie en een handmatige verwijzing naar nieuwe releases.',
  },
];

export function toolByPath(path: string): AdvancedTool | undefined {
  return ADVANCED_TOOLS.find((tool) => tool.path === path);
}

/** Leesrechten waarvan er één volstaat voor het overzicht `/advanced`. */
export const HUB_PERMISSIONS: readonly string[] = [
  ...new Set(ADVANCED_TOOLS.map((tool) => tool.permission)),
];

// ---------- Custom views ----------

export interface CustomView {
  id: string;
  name: string;
  url: string;
  target?: string;
  /** Interne weergave: same-origin pad in een iframe. Anders een gewone link. */
  internal: boolean;
}

/** Zelfde regels als `CustomViewsComponent` in 10.3.0: `customViews.names` en per id naam en URL. */
export function customViews(constants: Record<string, string> | null): CustomView[] {
  const names = constants?.['customViews.names'];
  if (!constants || typeof names !== 'string' || !names.trim()) return [];
  return names
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .flatMap((id) => {
      const name = constants[`customViews.${id}.name`];
      const url = constants[`customViews.${id}.url`];
      const target = constants[`customViews.${id}.target`] || undefined;
      if (!name || !url) return [];
      const internal = !target && !/^[a-z][a-z0-9+.-]*:/i.test(url) && !url.startsWith('//');
      return [{ id, name, url, ...(target ? { target } : {}), internal }];
    });
}

/** Pad van een interne weergave: met `/` letterlijk, anders relatief aan de serverbasis. */
export function customViewUrl(consoleBase: string, url: string): string {
  if (url.startsWith('/')) return url;
  return consoleBase.replace(/iaf\/gui\/$/, '') + url;
}

// ---------- JDBC ----------

export interface JdbcOptions {
  datasources: string[];
  queryTypes: string[];
  resultTypes: string[];
}

export interface QueryInput {
  datasource: string;
  queryType: string;
  resultType: string;
  query: string;
  avoidLocking: boolean;
  trimSpaces: boolean;
}

/** Leesquery zoals Frank `AUTO` uitlegt: een query die met SELECT begint. */
export function readOnlyQuery(input: Pick<QueryInput, 'queryType' | 'query'>): boolean {
  // Frank 10.3.0 (ExecuteJdbcQuery) runs AUTO as SELECT only when the untrimmed,
  // lower-cased text starts with "select" or "show"; everything else becomes OTHER.
  // We apply the same text rule to an explicit SELECT, and additionally refuse
  // multi-statement text and any DML/DDL keyword, so those always need confirmation.
  if (input.queryType !== 'SELECT' && input.queryType !== 'AUTO') return false;
  const text = input.query.toLowerCase();
  if (!text.startsWith('select') && !text.startsWith('show')) return false;
  if (/;\s*\S/.test(text)) return false;
  return !/\b(insert|update|delete|merge|drop|alter|create|truncate|grant|revoke|call|exec|execute)\b/.test(text);
}

export function queryErrors(input: QueryInput): Partial<Record<'datasource' | 'query', string>> {
  return {
    ...(input.datasource ? {} : { datasource: 'Kies een datasource.' }),
    ...(input.query.trim() ? {} : { query: 'Geef een query op.' }),
  };
}

export interface ResultTable {
  columns: string[];
  rows: string[][];
}

/** JSON-resultaat van `/jdbc/query` (`fielddefinition` + `rowset`) als tabel; anders `null`. */
export function queryTable(text: string): ResultTable | null {
  try {
    const data = JSON.parse(text) as {
      fielddefinition?: Array<{ name: string }>;
      rowset?: Array<Record<string, string>>;
    };
    if (!Array.isArray(data.rowset)) return null;
    const columns = (data.fielddefinition ?? []).map((field) => field.name);
    const names = columns.length ? columns : Object.keys(data.rowset[0] ?? {});
    return { columns: names, rows: data.rowset.map((row) => names.map((name) => row[name] ?? '')) };
  } catch {
    return null;
  }
}

export interface BrowseInput {
  datasource: string;
  table: string;
  where: string;
  order: string;
  numberOfRowsOnly: boolean;
  minRow: number;
  maxRow: number;
}

export function browseErrors(
  input: BrowseInput,
): Partial<Record<'datasource' | 'table' | 'minRow' | 'maxRow', string>> {
  const errors: Partial<Record<'datasource' | 'table' | 'minRow' | 'maxRow', string>> = {};
  if (!input.datasource) errors.datasource = 'Kies een datasource.';
  if (!input.table.trim()) errors.table = 'Geef een tabelnaam op.';
  if (!Number.isInteger(input.minRow) || input.minRow < 1)
    errors.minRow = 'Gebruik een geheel getal vanaf 1.';
  if (!Number.isInteger(input.maxRow) || input.maxRow < input.minRow)
    errors.maxRow = 'Gebruik een getal gelijk aan of hoger dan de eerste rij.';
  return errors;
}

export interface BrowseResult {
  query?: string;
  fielddefinition?: Record<string, string>;
  result?: Array<Record<string, string>> | Record<string, Record<string, string>>;
}

/** Rijen van `/jdbc/browse`; Frank geeft een lijst, oudere versies een object per rij. */
export function browseTable(data: BrowseResult): ResultTable {
  const rows = Array.isArray(data.result) ? data.result : Object.values(data.result ?? {});
  const defined = Object.keys(data.fielddefinition ?? {});
  const columns = defined.length ? defined : Object.keys(rows[0] ?? {});
  return { columns, rows: rows.map((row) => columns.map((column) => row[column] ?? '')) };
}

/** De query die Frank teruggeeft is HTML-geëscaped (`&quot;`). */
export function unescapeHtml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

// ---------- Ibisstore ----------

export interface SummarySlot {
  id: string;
  configuration?: string;
  adapter?: string;
  receiver?: string;
  pipe?: string;
  msgcount: number;
  dates?: Array<{ id: string; count: number }>;
}

export interface SummaryRow {
  type: string;
  name: string;
  slotcount: number;
  msgcount: number;
  slots?: SummarySlot[];
}

export const STORE_TYPES: Record<string, string> = {
  A: 'Message log van receiver (Done)',
  E: 'Error store (Error)',
  L: 'Message log van pipe',
  M: 'Message store',
};

/**
 * Link naar de berichtopslag, zoals de bestaande Ibisstore Summary: receivers bij type A (Done)
 * of E (Error), pipes naar `Done`. `null` als Frank het slot niet aan een adapter koppelt.
 */
export function summaryLink(type: string, slot: SummarySlot): string | null {
  if (!slot.configuration || !slot.adapter) return null;
  const base = { configuration: slot.configuration, adapter: slot.adapter };
  if (slot.receiver && (type === 'A' || type === 'E'))
    return storePath({
      ...base,
      source: 'receivers',
      sourceName: slot.receiver,
      processState: type === 'E' ? 'Error' : 'Done',
    });
  if (slot.pipe)
    return storePath({ ...base, source: 'pipes', sourceName: slot.pipe, processState: 'Done' });
  return null;
}

// ---------- Inline stores ----------

export interface InlineItem {
  configurationName: string;
  adapterName: string;
  receiverName: string;
  messageCount: number;
}

export type InlineOverview = Record<string, { items?: InlineItem[]; totalMessageCount?: number }>;

export const PROCESS_STATES = ['Available', 'InProcess', 'Done', 'Error', 'Hold'] as const;

export function inlineLink(state: string, item: InlineItem): string {
  return storePath({
    configuration: item.configurationName,
    adapter: item.adapterName,
    source: 'receivers',
    sourceName: item.receiverName,
    processState: state,
  });
}

// ---------- JMS ----------

/** Frank 10.3.0 meldt "geen factories" als één lijstitem; dat is geen echte factory. */
export function connectionFactories(data: { connectionFactories?: string[] }): string[] {
  return (data.connectionFactories ?? []).filter(
    (name) => name && !/^no connection factories found$/i.test(name),
  );
}

export const DESTINATION_TYPES = ['QUEUE', 'TOPIC'] as const;

export interface JmsTarget {
  connectionFactory: string;
  destination: string;
  type: string;
}

export function jmsTargetErrors(
  target: JmsTarget,
): Partial<Record<'connectionFactory' | 'destination', string>> {
  return {
    ...(target.connectionFactory ? {} : { connectionFactory: 'Kies een connection factory.' }),
    ...(target.destination.trim() ? {} : { destination: 'Geef een bestemming op.' }),
  };
}

export interface JmsSendInput extends JmsTarget {
  message: string;
  file: File | null;
  replyTo: string;
  property: string;
  encoding: string;
  synchronous: boolean;
  lookupDestination: boolean;
}

/** Multipart zoals `SendJmsMessage`: tekst als part `message`, of een bestand als `file`. */
export function jmsForm(input: JmsSendInput): FormData {
  const form = new FormData();
  form.append('connectionFactory', input.connectionFactory);
  form.append('destination', input.destination.trim());
  form.append('type', input.type);
  form.append('replyTo', input.replyTo);
  form.append('property', input.property);
  form.append('synchronous', String(input.synchronous));
  form.append('lookupDestination', String(input.lookupDestination));
  if (input.encoding) form.append('encoding', input.encoding);
  if (input.file) form.append('file', input.file, input.file.name);
  else form.append('message', new Blob([input.message], { type: 'text/plain' }), 'message');
  return form;
}

// ---------- Webservices ----------

export interface WebservicesData {
  services?: Array<{ name: string; method?: string; uriPattern?: string }>;
  apiListeners?: Array<{
    name?: string;
    methods?: string[];
    uriPattern: string;
    adapter?: string;
    receiver?: string;
    error?: string;
  }>;
  wsdls?: Array<{ name?: string; configuration: string; adapter: string; error?: string }>;
}

export type WsdlKind = 'wsdl' | 'zip' | 'includes';

/** WSDL-links zoals de bestaande console: `{configuration}/{adapter}.wsdl`, `.zip` of met includes. */
export function wsdlUrl(apiRoot: string, configuration: string, adapter: string, kind: WsdlKind) {
  return (
    apiRoot +
    'webservices/' +
    encodeURIComponent(configuration) +
    '/' +
    encodeURIComponent(adapter) +
    (kind === 'zip' ? '.zip' : '.wsdl') +
    (kind === 'includes' ? '?useIncludes=true' : '')
  );
}

export function openApiUrl(apiRoot: string, uriPattern?: string): string {
  return apiRoot + 'webservices/openapi.json' + (uriPattern ? '?uri=' + encodeURI(uriPattern) : '');
}

// ---------- Security items ----------

export interface SecurityData {
  securityRoles?: Array<{ name: string; allowed: boolean }>;
  expiringCertificates?: Array<{ name: string; certificates?: string[] }>;
  resourceFactories?: Array<{
    name: string;
    resources?: Array<{ name: string; info?: string; connectionPoolProperties?: string | null }>;
  }>;
  authEntries?: Array<{ alias: string; username?: string; password?: string }>;
  jmsRealms?: Record<string, string>;
  sapSystems?: Array<{ name: string; info?: string }>;
  supportedConnectionOptions?: { protocols?: string[]; cyphers?: string[] };
  xmlComponents?: Record<string, string>;
}

export interface EndpointLink {
  name: string;
  type: string;
  href: string;
  roles?: string[];
}

/** Endpoints uit discovery, gefilterd op naam, methode, pad of rol; pad zonder host. */
export function filterEndpoints(links: readonly EndpointLink[], filter: string): EndpointLink[] {
  const term = filter.trim().toLowerCase();
  return links
    .map((link) => ({ ...link, href: link.href.replace(/^https?:\/\/[^/]+/, '') }))
    .filter(
      (link) =>
        !term ||
        [link.name, link.type, link.href, ...(link.roles ?? [])].some((value) =>
          value.toLowerCase().includes(term),
        ),
    )
    .sort((a, b) => a.href.localeCompare(b.href) || a.type.localeCompare(b.type));
}

// ---------- WebSocket (STOMP) ----------

const NUL = '\0';

/** Eén STOMP-frame zoals `@stomp/stompjs` het verstuurt. */
export function stompFrame(command: string, headers: Record<string, string>, body = ''): string {
  return (
    command +
    '\n' +
    Object.entries(headers)
      .map(([key, value]) => `${key}:${value}\n`)
      .join('') +
    '\n' +
    body +
    NUL
  );
}

export interface StompMessage {
  command: string;
  headers: Record<string, string>;
  body: string;
}

export function parseStomp(data: string): StompMessage[] {
  return data
    .split(NUL)
    .map((frame) => frame.replace(/^\n+/, ''))
    .filter(Boolean)
    .map((frame) => {
      const split = frame.indexOf('\n\n');
      const head = split < 0 ? frame : frame.slice(0, split);
      const [command, ...lines] = head.split('\n');
      const headers: Record<string, string> = {};
      for (const line of lines) {
        const colon = line.indexOf(':');
        if (colon > 0) headers[line.slice(0, colon)] = line.slice(colon + 1);
      }
      return { command, headers, body: split < 0 ? '' : frame.slice(split + 2) };
    });
}

export function socketUrl(location: Pick<Location, 'protocol' | 'host'>, apiRoot: string) {
  return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + apiRoot + 'ws';
}
