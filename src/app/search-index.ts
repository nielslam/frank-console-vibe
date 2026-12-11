import { storePath, storeTitle } from './message-store';

// Zoekindex voor het commandopalet. Puur en zonder Angular, zodat rechten en
// indexering los te testen zijn. Alleen namen en toegestane metadata komen erin.

export interface Destination {
  path: string;
  title: string;
  icon: string;
  /** Eén recht, of een lijst waarvan één recht volstaat. */
  permission: string | readonly string[];
  /** Namen uit de bestaande console en andere zoektermen. */
  synonyms: string[];
  /** Menugroep in de zijbalk; zie NAV_GROUPS en docs/werkwijze-zoekbaarheid.md. */
  group: NavGroupId;
  /** `false`: niet in het menu, wel via zoeken en een knop op het ouderscherm. Standaard `true`. */
  primary?: boolean;
  /** Naam in de oude console wanneer die afwijkt; ondertitel in het menu en zoekterm. */
  legacyName?: string;
  /** Kortere menunaam wanneer die afwijkt van de paginatitel. */
  navLabel?: string;
  /** Menu-item dat actief is op dit niet-primaire scherm. */
  parent?: string;
}

export type NavGroupId = 'overzicht' | 'testen' | 'foutopsporing' | 'beheer' | 'overig';

/** Vaste volgorde van groepen en items in de zijbalk. */
export const NAV_GROUPS: ReadonlyArray<{ id: NavGroupId; label: string; items: string[] }> = [
  {
    id: 'overzicht',
    label: 'Overzicht',
    items: ['/status', '/statistics', '/configurations/manage', '/configurations'],
  },
  {
    id: 'testen',
    label: 'Testen',
    items: ['/test-pipeline', '/test-service-listener', '/testing/larva', '/testing/ladybug'],
  },
  {
    id: 'foutopsporing',
    label: 'Foutopsporing',
    items: [
      '/logging',
      '/ibisstore-summary',
      '/jdbc/execute-query',
      '/jdbc/browse-tables',
      '/jms/browse-queue',
      '/jms/send-message',
    ],
  },
  {
    id: 'beheer',
    label: 'Beheer',
    items: [
      '/scheduler',
      '/monitors',
      '/environment-variables',
      '/connections',
      '/webservices',
      '/security-items',
      '/logging/settings',
    ],
  },
  {
    id: 'overig',
    label: 'Overig',
    items: [
      '/liquibase',
      '/inlinestores/overview',
      '/websocket-test',
      '/iaf-update',
      '/testing/ladybug-legacy',
      '/advanced',
      '/testing',
    ],
  },
];

export interface NavGroup {
  id: NavGroupId;
  label: string;
  items: Destination[];
}

/** Snelkoppelingen in de rail en op de statuspagina: de taken waarvoor de console het vaakst open gaat. */
export const RAIL = [
  '/status',
  '/statistics',
  '/test-pipeline',
  '/testing/ladybug',
  '/logging',
  '/ibisstore-summary',
];

export function navLabel(item: Destination): string {
  return item.navLabel ?? item.title;
}

/** Gegroepeerd menu voor deze rechten; lege groepen vallen weg. */
export function navigation(permissions: ReadonlySet<string>): NavGroup[] {
  return NAV_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    items: group.items
      .map((path) => NAVIGATION.find((item) => item.path === path)!)
      .filter((item) => item && item.primary !== false && permitted(item, permissions)),
  })).filter((group) => group.items.length);
}

/** Langste overeenkomst onder de menu-items; niet-primaire schermen lichten hun ouder op. */
export function menuItemFor(path: string): string | undefined {
  const match = NAVIGATION.filter(
    (item) => path === item.path || path.startsWith(item.path + '/'),
  ).sort((a, b) => b.path.length - a.path.length)[0];
  if (!match) return undefined;
  return match.primary === false ? match.parent : match.path;
}

// Alleen gerouteerde schermen. Een scherm zonder route hoort hier pas bij zodra
// het in app.routes.ts staat; zie docs/werkwijze-zoekbaarheid.md.
/** Waar als een van de vereiste rechten aanwezig is; gedeeld door route, zijbalk en palet. */
export function permitted(item: Pick<Destination, 'permission'>, permissions: ReadonlySet<string>) {
  const required = typeof item.permission === 'string' ? [item.permission] : item.permission;
  return required.some((permission) => permissions.has(permission));
}

export const NAVIGATION: Destination[] = [
  {
    path: '/statistics',
    title: 'Statistieken',
    icon: '▥',
    group: 'overzicht',
    legacyName: 'Statistics',
    permission: 'getAdapters',
    synonyms: ['Statistics', 'Adapterstatistieken', 'Berichten verwerkt', 'Fouten', 'Grafieken'],
  },
  {
    path: '/status',
    title: 'Status',
    icon: '◷',
    group: 'overzicht',
    legacyName: 'Adapter Status',
    permission: 'getAdapters',
    synonyms: ['Adapter Status', 'Adapterstatus', 'Adapters', 'Dashboard', 'Receivers'],
  },
  {
    path: '/logging',
    title: 'Logging',
    icon: '≋',
    group: 'foutopsporing',
    permission: 'getLogDirectory',
    synonyms: ['Log Files', 'Logbestanden', 'Logs', 'Show Directory', 'Logmap', 'File Viewer'],
  },
  {
    path: '/logging/settings',
    title: 'Loginstellingen',
    icon: '≋',
    group: 'beheer',
    legacyName: 'Log Settings',
    // De bestaande console opent dit scherm met getLogConfiguration óf getLogDefinitions.
    permission: ['getLogConfiguration', 'getLogDefinitions'],
    synonyms: [
      'Log Settings',
      'Logging settings',
      'Log Definitions',
      'Logniveau',
      'Loglevel',
      'RootLogger',
      'Reconfigure',
      'Herconfigureren',
      'Dynamic parameters',
    ],
  },
  {
    path: '/logging/settings/add',
    title: 'Logger toevoegen',
    icon: '≋',
    group: 'beheer',
    primary: false,
    parent: '/logging/settings',
    permission: 'createLogDefinition',
    synonyms: ['Add Logger', 'Add Logging', 'Logdefinitie toevoegen'],
  },
  {
    path: '/environment-variables',
    title: 'Omgevingsvariabelen',
    icon: '⚙',
    group: 'beheer',
    legacyName: 'Environment Variables',
    permission: 'getEnvironmentVariables',
    synonyms: [
      'Environment Variables',
      'Application Constants',
      'System Properties',
      'Systeemproperties',
      'Properties',
    ],
  },
  {
    path: '/connections',
    title: 'Verbindingen',
    icon: '⇄',
    group: 'beheer',
    legacyName: 'Connection Overview',
    permission: 'getConnections',
    synonyms: ['Connection Overview', 'Connections', 'Verbindingsoverzicht', 'Overview'],
  },
  {
    path: '/configurations/manage',
    title: 'Configuraties',
    icon: '▤',
    group: 'overzicht',
    legacyName: 'Manage Configurations',
    permission: 'getAllConfigurations',
    synonyms: [
      'Configurations',
      'Manage Configurations',
      'Configuratiebeheer',
      'Configuratieoverzicht',
      'Versies',
      'Version History',
      'Download Active Configs',
      'Full Reload',
      'Herladen',
    ],
  },
  {
    path: '/configurations',
    title: 'Configuratie-XML',
    icon: '▤',
    group: 'overzicht',
    legacyName: 'Show Configuration',
    permission: 'getConfigurationXML',
    synonyms: [
      'Configurations',
      'Show Configurations',
      'Show configuration',
      'Configuratiebron',
      'XML',
      'Loaded configuration',
    ],
  },
  {
    path: '/configurations/upload',
    title: 'Configuratie uploaden',
    icon: '▤',
    group: 'overzicht',
    primary: false,
    parent: '/configurations/manage',
    permission: 'uploadConfiguration',
    synonyms: ['Upload Config', 'Upload Configuration', 'Uploaden', 'Nieuwe versie'],
  },
  {
    path: '/scheduler',
    title: 'Scheduler',
    icon: '◴',
    group: 'beheer',
    permission: 'getSchedules',
    synonyms: [
      'Schedules',
      'Jobs',
      'Geplande jobs',
      'Planner',
      'Cron',
      'Pause Scheduler',
      'Start Scheduler',
      'Trigger',
      'Jobgroep',
    ],
  },
  {
    path: '/scheduler/new',
    title: 'Job toevoegen',
    icon: '◴',
    group: 'beheer',
    primary: false,
    parent: '/scheduler',
    permission: 'createSchedule',
    synonyms: ['Add new schedule', 'New schedule', 'Schedule toevoegen', 'Databasejob'],
  },
  {
    path: '/monitors',
    title: 'Monitors',
    icon: '◉',
    group: 'beheer',
    permission: 'getMonitors',
    synonyms: ['Monitoring', 'Alarmen', 'Alarm', 'Triggers', 'Raise', 'Clear', 'Export XML'],
  },
  {
    path: '/monitors/new',
    title: 'Monitor toevoegen',
    icon: '◉',
    group: 'beheer',
    primary: false,
    parent: '/monitors',
    permission: 'addMonitor',
    synonyms: ['Add monitor', 'New monitor', 'Nieuwe monitor'],
  },
  {
    path: '/testing',
    title: 'Testen',
    icon: '⚗',
    group: 'overig',
    legacyName: 'Testing',
    navLabel: 'Testen-overzicht',
    // Iedere consolerol mag de servicelijst lezen; Pipeline testen vraagt IbisTester.
    permission: ['getServiceListeners', 'testPipeLine'],
    synonyms: ['Testing', 'Testtools', 'Test tools', 'Testomgeving'],
  },
  {
    path: '/test-pipeline',
    title: 'Pipeline testen',
    icon: '⚗',
    group: 'testen',
    legacyName: 'Test a PipeLine',
    permission: 'testPipeLine',
    synonyms: [
      'Test a PipeLine',
      'Test Pipeline',
      'Adapter testen',
      'Bericht testen',
      'Session Keys',
    ],
  },
  {
    path: '/test-service-listener',
    title: 'ServiceListener testen',
    icon: '⚗',
    group: 'testen',
    legacyName: 'Test Service Listener',
    permission: 'getServiceListeners',
    synonyms: [
      'Test a ServiceListener',
      'Test ServiceListener',
      'Service testen',
      'Listener testen',
    ],
  },
  // Ingebedde servlets: de servlet toetst zelf; getServiceListeners staat voor "iedere consolerol".
  {
    path: '/testing/larva',
    title: 'Larva',
    icon: '⚗',
    group: 'testen',
    permission: 'getServiceListeners',
    synonyms: ['Larva Test Tool', 'Scenarios', "Scenario's", 'Testscenario'],
  },
  {
    path: '/testing/ladybug',
    title: 'Ladybug',
    icon: '⚗',
    group: 'testen',
    permission: 'getServiceListeners',
    synonyms: ['Ladybug Test Tool', 'Test Tool', 'Debugger', 'Rapporten', 'Reports'],
  },
  {
    path: '/testing/ladybug-legacy',
    title: 'Ladybug (legacy)',
    icon: '⚗',
    group: 'overig',
    permission: 'getServiceListeners',
    synonyms: ['Ladybug legacy', 'Echo2', 'Oude Ladybug', 'testtool'],
  },
  // Geavanceerd (#12): vaste plek voor specialistische beheertools, gegroepeerd op taak.
  {
    path: '/advanced',
    title: 'Geavanceerd',
    icon: '⚙',
    group: 'overig',
    // Eén leesrecht volstaat; elk scherm toetst daarna zijn eigen upstream-recht.
    permission: [
      'executeJdbcQuery',
      'browseJdbcTable',
      'getIbisStoreSummary',
      'generateSQL',
      'browseQueue',
      'putJmsMessage',
      'getMessageBrowsers',
      'getWebServices',
      'getSecurityItems',
    ],
    synonyms: [
      'Advanced',
      'Beheertools',
      'Specialistisch',
      'Expert',
      'Custom Views',
      // Hulpbronnen (#13) staan onderaan Geavanceerd.
      'Hulpbronnen',
      'Frank!Manual',
      'Frank!Doc',
      'Give Feedback',
      'Report a Bug',
      'GitHub',
    ],
  },
  {
    path: '/jdbc/execute-query',
    title: 'Query uitvoeren',
    icon: '⛁',
    group: 'foutopsporing',
    legacyName: 'Execute Query',
    navLabel: 'JDBC-query',
    permission: 'executeJdbcQuery',
    synonyms: ['Execute JDBC Query', 'JDBC', 'SQL', 'Database query', 'Query'],
  },
  {
    path: '/jdbc/browse-tables',
    title: 'Tabellen bekijken',
    icon: '⛁',
    group: 'foutopsporing',
    legacyName: 'Browse Tables',
    permission: 'browseJdbcTable',
    synonyms: ['Browse JDBC Tables', 'JDBC', 'Database', 'Tabel', 'Browse Tables'],
  },
  {
    path: '/ibisstore-summary',
    title: 'Ibisstore-overzicht',
    icon: '⛁',
    group: 'foutopsporing',
    legacyName: 'Ibisstore Summary',
    navLabel: 'Berichtopslag',
    permission: 'getIbisStoreSummary',
    synonyms: ['Ibisstore Summary', 'IBISSTORE', 'Ibisstore', 'JDBC', 'Slots'],
  },
  {
    path: '/liquibase',
    title: 'Liquibase',
    icon: '⛁',
    group: 'overig',
    permission: 'generateSQL',
    synonyms: [
      'Liquibase Script',
      'Changelog',
      'Database migratie',
      'Generate SQL',
      'jdbcMigrator',
    ],
  },
  {
    path: '/jms/browse-queue',
    title: 'JMS-queue bekijken',
    icon: '⇆',
    group: 'foutopsporing',
    legacyName: 'Browse Queue',
    permission: 'browseQueue',
    synonyms: ['Browse JMS Queue', 'JMS', 'Queue', 'Topic', 'Wachtrij bekijken'],
  },
  {
    path: '/jms/send-message',
    title: 'JMS-bericht versturen',
    icon: '⇆',
    group: 'foutopsporing',
    legacyName: 'Send Message',
    permission: 'putJmsMessage',
    synonyms: ['Send JMS Message', 'JMS', 'Queue', 'Bericht op queue zetten'],
  },
  {
    path: '/inlinestores/overview',
    title: 'Inline stores',
    icon: '⇆',
    group: 'overig',
    permission: 'getMessageBrowsers',
    synonyms: ['InlineStore Overview', 'InlineStore', 'Inline store', 'Message browsers'],
  },
  {
    path: '/webservices',
    title: 'Webservices',
    icon: '⇄',
    group: 'beheer',
    permission: 'getWebServices',
    synonyms: ['Webservices', 'WSDL', 'OpenAPI', 'API listeners', 'REST', 'Servicecontracten'],
  },
  {
    path: '/security-items',
    title: 'Security Items',
    icon: '⚿',
    group: 'beheer',
    permission: 'getSecurityItems',
    synonyms: ['Security Items', 'Beveiliging', 'Certificaten', 'Rollen', 'Roles', 'TLS'],
  },
  // Geen upstream-routeguard; getServiceListeners staat voor "iedere consolerol".
  {
    path: '/websocket-test',
    title: 'WebSocket-test',
    icon: '⚙',
    group: 'overig',
    permission: 'getServiceListeners',
    synonyms: ['Websocket Test', 'WebSocket', 'STOMP', 'Live updates', 'Verbindingsdiagnose'],
  },
  {
    path: '/iaf-update',
    title: 'Versie-informatie',
    icon: '⚙',
    group: 'overig',
    permission: 'getServiceListeners',
    synonyms: ['FF! update', 'IAF update', 'Update', 'Versie', 'Release', 'Frank!Framework versie'],
  },
];

/** Bewust smalle invoer: velden als berichten, properties of payloads bestaan hier niet. */
export interface SearchSource {
  permissions: ReadonlySet<string>;
  environment?: { stage: string; instance: string };
  /** `type` alleen om databaseconfiguraties (met versies) te herkennen. */
  configurations?: ReadonlyArray<{ name: string; type?: string }>;
  adapters?: ReadonlyArray<{
    configuration: string;
    name: string;
    receivers?: string[];
    /** Alleen receivernaam en opslagstatus; nooit tellingen, berichten of payloads. */
    stores?: ReadonlyArray<{ receiver: string; state: string }>;
  }>;
  /** Recent geteste adapters (Pipeline testen); alleen configuratie en adapternaam. */
  recent?: ReadonlyArray<{ configuration: string; adapter: string }>;
  /** Alleen groep en naam van geplande jobs; nooit berichten, jobdata of meldingen. */
  jobs?: ReadonlyArray<{ group: string; name: string }>;
}

export type SearchGroup =
  'Recent' | "Pagina's" | 'Configuraties' | 'Adapters' | 'Berichtopslag' | 'Geavanceerd';

export interface SearchEntry {
  id: string;
  group: SearchGroup;
  title: string;
  /** Configuratie- of omgevingscontext die bij het resultaat wordt getoond. */
  context: string;
  url: string;
  icon: string;
  terms: string[];
}

export interface SearchResult extends SearchEntry {
  /** Gevonden synoniem of receiver wanneer de titel zelf niet overeenkomt. */
  matched?: string;
}

export const GROUPS: SearchGroup[] = [
  'Recent',
  "Pagina's",
  'Configuraties',
  'Adapters',
  'Berichtopslag',
  'Geavanceerd',
];

/** Oude consolenamen per opslagstatus, zodat bijvoorbeeld “error store” blijft werken. */
const STORE_TERMS: Record<string, string[]> = {
  Error: ['Error Store', 'Errorstore', 'Foutberichten', 'Foutopslag'],
  Done: ['Message Log', 'Messagelog', 'Auditlog', 'Verwerkt'],
  Available: ['Message Store', 'Wachtrij'],
  InProcess: ['Message Store', 'In verwerking'],
  Hold: ['Message Store', 'Vastgehouden'],
};

function normalize(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
}

function link(path: string, params: Record<string, string>): string {
  return path + '?' + new URLSearchParams(params).toString();
}

export function buildIndex(source: SearchSource): SearchEntry[] {
  const allowed = (permission: string) => source.permissions.has(permission);
  const environment = source.environment
    ? `${source.environment.instance} · ${source.environment.stage}`
    : '';
  const entries: SearchEntry[] = NAVIGATION.filter((item) =>
    permitted(item, source.permissions),
  ).map((item) => ({
    id: 'page:' + item.path,
    group: item.group === 'overig' || item.primary === false ? 'Geavanceerd' : "Pagina's",
    title: item.title,
    context: environment,
    url: item.path,
    icon: item.icon,
    terms: [
      item.title,
      ...(item.navLabel ? [item.navLabel] : []),
      ...(item.legacyName ? [item.legacyName] : []),
      ...item.synonyms,
    ],
  }));
  if (allowed('testPipeLine'))
    for (const target of source.recent ?? []) {
      entries.push({
        id: `recent:${target.configuration}/${target.adapter}`,
        group: 'Recent',
        title: `Pipeline testen · ${target.adapter}`,
        context: [target.configuration, environment].filter(Boolean).join(' · '),
        url: link('/test-pipeline', {
          configuration: target.configuration,
          adapter: target.adapter,
        }),
        icon: '⚗',
        terms: [`Pipeline testen · ${target.adapter}`, target.adapter, 'Recent', 'Opnieuw testen'],
      });
    }
  // Versiebeheer bestaat alleen voor databaseconfiguraties en volgt het eigen leesrecht.
  if (allowed('getConfigurationDetailsByName'))
    for (const configuration of source.configurations ?? []) {
      if (configuration.type !== 'DatabaseClassLoader') continue;
      entries.push({
        id: 'versions:' + configuration.name,
        group: 'Configuraties',
        title: `Versies · ${configuration.name}`,
        context: environment ? `Configuratieversies · ${environment}` : 'Configuratieversies',
        url: '/configurations/manage/' + encodeURIComponent(configuration.name),
        icon: '▤',
        terms: [
          `Versies · ${configuration.name}`,
          configuration.name,
          'Version History',
          'Manage Configurations',
        ],
      });
    }
  // Jobs komen uit de scheduler en volgen het eigen leesrecht.
  if (allowed('getSchedules'))
    for (const job of source.jobs ?? []) {
      entries.push({
        id: `job:${job.group}/${job.name}`,
        group: 'Geavanceerd',
        title: job.name,
        context: ['Job', job.group, environment].filter(Boolean).join(' · '),
        url: link('/scheduler', { group: job.group, q: job.name }),
        icon: '◴',
        terms: [job.name, `${job.group} ${job.name}`],
      });
    }
  // Objecten komen uit adapterstatus en volgen daarom hetzelfde recht.
  if (!allowed('getAdapters')) return entries;
  for (const configuration of source.configurations ?? []) {
    entries.push({
      id: 'configuration:' + configuration.name,
      group: 'Configuraties',
      title: configuration.name,
      context: environment ? `Configuratie · ${environment}` : 'Configuratie',
      url: link('/status', { configuration: configuration.name }),
      icon: '▤',
      terms: [configuration.name],
    });
  }
  for (const adapter of source.adapters ?? []) {
    entries.push({
      id: `adapter:${adapter.configuration}/${adapter.name}`,
      group: 'Adapters',
      title: adapter.name,
      context: [adapter.configuration, environment].filter(Boolean).join(' · '),
      url: link('/status', { configuration: adapter.configuration, adapter: adapter.name }),
      icon: '◷',
      terms: [adapter.name, ...(adapter.receivers ?? [])],
    });
    // Taken per adapter: in één stap naar statistieken, foutopslag of testen.
    const tasks: Array<[string, string, string, string[]]> = [];
    if (allowed('getAdapterStatistics'))
      tasks.push([
        'statistieken',
        `/${encodeURIComponent(adapter.configuration)}/adapter/${encodeURIComponent(adapter.name)}/statistics`,
        '▥',
        ['Statistics'],
      ]);
    const errorStore = adapter.stores?.find((store) => store.state === 'Error');
    if (errorStore && allowed('browseMessages') && allowed('browseMessage'))
      tasks.push([
        'foutopslag',
        storePath({
          configuration: adapter.configuration,
          adapter: adapter.name,
          source: 'receivers',
          sourceName: errorStore.receiver,
          processState: 'Error',
        }),
        '▣',
        ['Error Store'],
      ]);
    if (allowed('testPipeLine'))
      tasks.push([
        'testen',
        link('/test-pipeline', { configuration: adapter.configuration, adapter: adapter.name }),
        '⚗',
        ['Test a PipeLine'],
      ]);
    for (const [task, url, icon, legacy] of tasks)
      entries.push({
        id: `adapter-${task}:${adapter.configuration}/${adapter.name}`,
        group: 'Adapters',
        title: `${adapter.name} · ${task}`,
        context: [adapter.configuration, environment].filter(Boolean).join(' · '),
        url,
        icon,
        terms: [
          `${adapter.name} · ${task}`,
          `${adapter.name} ${task}`,
          ...legacy.map((l) => `${adapter.name} ${l}`),
        ],
      });
  }
  // Opslag volgt de routeketen van de bestaande console: browseMessages + browseMessage.
  if (!allowed('browseMessages') || !allowed('browseMessage')) return entries;
  for (const adapter of source.adapters ?? []) {
    for (const store of adapter.stores ?? []) {
      const title = `${storeTitle({ source: 'receivers', processState: store.state })} · ${store.receiver}`;
      entries.push({
        id: `store:${adapter.configuration}/${adapter.name}/${store.receiver}/${store.state}`,
        group: 'Berichtopslag',
        title,
        context: [adapter.name, adapter.configuration, environment].filter(Boolean).join(' · '),
        url: storePath({
          configuration: adapter.configuration,
          adapter: adapter.name,
          source: 'receivers',
          sourceName: store.receiver,
          processState: store.state,
        }),
        icon: '▣',
        terms: [
          title,
          store.receiver,
          adapter.name,
          store.state,
          ...(STORE_TERMS[store.state] ?? []),
        ],
      });
    }
  }
  return entries;
}

export function search(index: SearchEntry[], query: string, limit = 8): SearchResult[] {
  const needle = normalize(query);
  const ranked: Array<{ result: SearchResult; score: number }> = [];
  for (const entry of index) {
    if (!needle) {
      if (entry.group === 'Recent' || entry.group === "Pagina's" || entry.group === 'Geavanceerd')
        ranked.push({ result: entry, score: 0 });
      continue;
    }
    let best: { score: number; term: string } | undefined;
    entry.terms.forEach((term, position) => {
      const value = normalize(term);
      const score =
        (value === needle ? 3 : value.startsWith(needle) ? 2 : value.includes(needle) ? 1 : 0) * 2 +
        (position === 0 ? 1 : 0);
      if (score > 1 && (!best || score > best.score)) best = { score, term };
    });
    if (best)
      ranked.push({
        result: { ...entry, matched: best.term === entry.title ? undefined : best.term },
        score: best.score,
      });
  }
  ranked.sort(
    (a, b) =>
      GROUPS.indexOf(a.result.group) - GROUPS.indexOf(b.result.group) ||
      b.score - a.score ||
      a.result.title.localeCompare(b.result.title) ||
      a.result.context.localeCompare(b.result.context),
  );
  // Per groep begrenzen houdt de lijst kort, ook bij honderden adapters.
  const counts = new Map<SearchGroup, number>();
  return ranked
    .map(({ result }) => result)
    .filter((result) => {
      const count = (counts.get(result.group) ?? 0) + 1;
      counts.set(result.group, count);
      return count <= limit;
    });
}
