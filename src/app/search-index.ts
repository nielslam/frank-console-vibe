import { storePath, storeTitle } from './message-store';
import type { PaletteAction } from './palette-actions';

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
    label: 'Overview',
    items: ['/instances', '/status', '/statistics', '/configurations/manage', '/configurations'],
  },
  {
    id: 'testen',
    label: 'Testing',
    items: ['/test-pipeline', '/test-service-listener', '/testing/larva', '/testing/ladybug'],
  },
  {
    id: 'foutopsporing',
    label: 'Troubleshooting',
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
    label: 'Management',
    items: [
      '/scheduler',
      '/monitors',
      '/environment-variables',
      '/connections',
      '/webservices',
      '/security-items',
      '/logging/settings',
      '/settings',
    ],
  },
  {
    id: 'overig',
    label: 'Other',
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

export function navLabel(item: Destination): string {
  return item.navLabel ?? item.title;
}

/**
 * Menu-items die de weergave Simple niet toont. Ze blijven bereikbaar via zoeken, directe URL en
 * het overzicht Advanced; rechten veranderen niet. Van de groep Other blijft in Simple alleen
 * `/advanced` staan, zodat de specialistische tools één klik weg blijven.
 */
export const SIMPLE_HIDDEN: ReadonlySet<string> = new Set([
  '/ibisstore-summary',
  '/jdbc/execute-query',
  '/jdbc/browse-tables',
  '/jms/browse-queue',
  '/jms/send-message',
  '/webservices',
  '/security-items',
  '/logging/settings',
  ...NAV_GROUPS.find((group) => group.id === 'overig')!.items.filter(
    (path) => path !== '/advanced',
  ),
]);

/** Gegroepeerd menu voor deze rechten en weergave; lege groepen vallen weg. */
export function navigation(
  permissions: ReadonlySet<string>,
  view: 'simple' | 'advanced' = 'advanced',
): NavGroup[] {
  return NAV_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    items: group.items
      .map((path) => NAVIGATION.find((item) => item.path === path)!)
      .filter(
        (item) =>
          item &&
          item.primary !== false &&
          permitted(item, permissions) &&
          (view === 'advanced' || !SIMPLE_HIDDEN.has(item.path)),
      ),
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
  return required.some((permission) => permission === EVERYONE || permissions.has(permission));
}

/** Recht voor schermen die iedere aangemelde rol mag zien (zoals Console Settings). */
export const EVERYONE = '*';

export const NAVIGATION: Destination[] = [
  {
    path: '/settings',
    title: 'Console Settings',
    navLabel: 'Settings',
    icon: '⚙',
    group: 'beheer',
    permission: EVERYONE,
    synonyms: [
      'Settings',
      'Instellingen',
      'Preferences',
      'Voorkeuren',
      'View',
      'Weergave',
      'Simple view',
      'Advanced view',
      'Eenvoudig',
      'Uitgebreid',
      'Density',
      'Compact',
      'Start page',
      'Startpagina',
      'Refresh interval',
      'Verversen',
    ],
  },
  // Alleen zichtbaar met clusterleden: de shell kent dan het afgeleide recht CLUSTER_PERMISSION toe.
  {
    path: '/instances',
    title: 'Instances',
    icon: '▦',
    group: 'overzicht',
    permission: 'clusterMembers',
    synonyms: ['Cluster', 'Members', 'Instanties', 'Nodes', 'Replicas', 'Servers'],
  },
  {
    path: '/statistics',
    title: 'Statistics',
    icon: '▥',
    group: 'overzicht',
    permission: 'getAdapters',
    synonyms: [
      'Statistieken',
      'Adapter statistics',
      'Adapterstatistieken',
      'Messages processed',
      'Berichten verwerkt',
      'Errors',
      'Fouten',
      'Charts',
      'Grafieken',
    ],
  },
  {
    path: '/status',
    title: 'Adapter Status',
    icon: '◷',
    group: 'overzicht',
    permission: 'getAdapters',
    synonyms: ['Status', 'Adapterstatus', 'Adapters', 'Dashboard', 'Receivers'],
  },
  {
    path: '/logging',
    title: 'Logging',
    icon: '≋',
    group: 'foutopsporing',
    permission: 'getLogDirectory',
    synonyms: [
      'Log Files',
      'Logbestanden',
      'Logs',
      'Show Directory',
      'Logmap',
      'File Viewer',
      'Foutopsporing',
    ],
  },
  {
    path: '/logging/settings',
    title: 'Log Settings',
    icon: '≋',
    group: 'beheer',
    // De bestaande console opent dit scherm met getLogConfiguration óf getLogDefinitions.
    permission: ['getLogConfiguration', 'getLogDefinitions'],
    synonyms: [
      'Loginstellingen',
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
    title: 'Add Logger',
    icon: '≋',
    group: 'beheer',
    primary: false,
    parent: '/logging/settings',
    permission: 'createLogDefinition',
    synonyms: ['Add Logging', 'Logger toevoegen', 'Logdefinitie toevoegen'],
  },
  {
    path: '/environment-variables',
    title: 'Environment Variables',
    icon: '⚙',
    group: 'beheer',
    permission: 'getEnvironmentVariables',
    synonyms: [
      'Omgevingsvariabelen',
      'Application Constants',
      'System Properties',
      'Systeemproperties',
      'Properties',
    ],
  },
  {
    path: '/connections',
    title: 'Connection Overview',
    icon: '⇄',
    group: 'beheer',
    permission: 'getConnections',
    synonyms: ['Connections', 'Verbindingen', 'Verbindingsoverzicht', 'Overview'],
  },
  {
    path: '/configurations/manage',
    title: 'Manage Configurations',
    icon: '▤',
    group: 'overzicht',
    permission: 'getAllConfigurations',
    synonyms: [
      'Configurations',
      'Configuraties',
      'Configuratiebeheer',
      'Configuratieoverzicht',
      'Versions',
      'Versies',
      'Version History',
      'Download Active Configs',
      'Full Reload',
      'Reload',
      'Herladen',
    ],
  },
  {
    path: '/configurations',
    title: 'Show Configuration',
    icon: '▤',
    group: 'overzicht',
    permission: 'getConfigurationXML',
    synonyms: [
      'Configurations',
      'Show Configurations',
      'Configuration XML',
      'Configuratie-XML',
      'Configuratiebron',
      'XML',
      'Loaded configuration',
    ],
  },
  {
    path: '/configurations/upload',
    title: 'Upload Configuration',
    icon: '▤',
    group: 'overzicht',
    primary: false,
    parent: '/configurations/manage',
    permission: 'uploadConfiguration',
    synonyms: [
      'Upload Config',
      'Configuratie uploaden',
      'Uploaden',
      'New version',
      'Nieuwe versie',
    ],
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
      'Scheduled jobs',
      'Geplande jobs',
      'Planner',
      'Cron',
      'Pause Scheduler',
      'Start Scheduler',
      'Trigger',
      'Job group',
      'Jobgroep',
    ],
  },
  {
    path: '/scheduler/new',
    title: 'Add Job',
    icon: '◴',
    group: 'beheer',
    primary: false,
    parent: '/scheduler',
    permission: 'createSchedule',
    synonyms: [
      'Add new schedule',
      'New schedule',
      'Job toevoegen',
      'Schedule toevoegen',
      'Database job',
      'Databasejob',
    ],
  },
  {
    path: '/monitors',
    title: 'Monitors',
    icon: '◉',
    group: 'beheer',
    permission: 'getMonitors',
    synonyms: [
      'Monitoring',
      'Alarms',
      'Alarmen',
      'Alarm',
      'Triggers',
      'Raise',
      'Clear',
      'Export XML',
    ],
  },
  {
    path: '/monitors/new',
    title: 'Add Monitor',
    icon: '◉',
    group: 'beheer',
    primary: false,
    parent: '/monitors',
    permission: 'addMonitor',
    synonyms: ['New monitor', 'Monitor toevoegen', 'Nieuwe monitor'],
  },
  {
    path: '/testing',
    title: 'Testing',
    icon: '⚗',
    group: 'overig',
    navLabel: 'Testing Overview',
    // Iedere consolerol mag de servicelijst lezen; Pipeline testen vraagt IbisTester.
    permission: ['getServiceListeners', 'testPipeLine'],
    synonyms: ['Testen', 'Testen-overzicht', 'Testtools', 'Test tools', 'Testomgeving'],
  },
  {
    path: '/test-pipeline',
    title: 'Test a PipeLine',
    icon: '⚗',
    group: 'testen',
    permission: 'testPipeLine',
    synonyms: [
      'Test Pipeline',
      'Pipeline testen',
      'Test adapter',
      'Adapter testen',
      'Bericht testen',
      'Session Keys',
    ],
  },
  {
    path: '/test-service-listener',
    title: 'Test Service Listener',
    icon: '⚗',
    group: 'testen',
    permission: 'getServiceListeners',
    synonyms: [
      'Test a ServiceListener',
      'Test ServiceListener',
      'ServiceListener testen',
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
    synonyms: ['Larva Test Tool', 'Scenarios', "Scenario's", 'Test scenario', 'Testscenario'],
  },
  {
    path: '/testing/ladybug',
    title: 'Ladybug',
    icon: '⚗',
    group: 'testen',
    permission: 'getServiceListeners',
    synonyms: ['Ladybug Test Tool', 'Test Tool', 'Debugger', 'Reports', 'Rapporten'],
  },
  {
    path: '/testing/ladybug-legacy',
    title: 'Ladybug (legacy)',
    icon: '⚗',
    group: 'overig',
    permission: 'getServiceListeners',
    synonyms: ['Ladybug legacy', 'Echo2', 'Old Ladybug', 'Oude Ladybug', 'testtool'],
  },
  // Geavanceerd (#12): vaste plek voor specialistische beheertools, gegroepeerd op taak.
  {
    path: '/advanced',
    title: 'Advanced',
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
      'Geavanceerd',
      'Management tools',
      'Beheertools',
      'Specialistisch',
      'Expert',
      'Custom Views',
      // Hulpbronnen (#13) staan onderaan Geavanceerd.
      'Resources',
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
    title: 'Execute Query',
    icon: '⛁',
    group: 'foutopsporing',
    permission: 'executeJdbcQuery',
    synonyms: [
      'Execute JDBC Query',
      'JDBC',
      'SQL',
      'Database query',
      'Query',
      'Query uitvoeren',
      'JDBC-query',
    ],
  },
  {
    path: '/jdbc/browse-tables',
    title: 'Browse Tables',
    icon: '⛁',
    group: 'foutopsporing',
    permission: 'browseJdbcTable',
    synonyms: ['Browse JDBC Tables', 'JDBC', 'Database', 'Table', 'Tabel', 'Tabellen bekijken'],
  },
  {
    path: '/ibisstore-summary',
    title: 'Ibisstore Summary',
    icon: '⛁',
    group: 'foutopsporing',
    permission: 'getIbisStoreSummary',
    synonyms: [
      'IBISSTORE',
      'Ibisstore',
      'Ibisstore-overzicht',
      'Message storage',
      'Berichtopslag',
      'JDBC',
      'Slots',
    ],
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
      'Database migration',
      'Database migratie',
      'Generate SQL',
      'jdbcMigrator',
    ],
  },
  {
    path: '/jms/browse-queue',
    title: 'Browse Queue',
    icon: '⇆',
    group: 'foutopsporing',
    permission: 'browseQueue',
    synonyms: [
      'Browse JMS Queue',
      'JMS',
      'Queue',
      'Topic',
      'JMS-queue bekijken',
      'Wachtrij bekijken',
    ],
  },
  {
    path: '/jms/send-message',
    title: 'Send Message',
    icon: '⇆',
    group: 'foutopsporing',
    permission: 'putJmsMessage',
    synonyms: [
      'Send JMS Message',
      'JMS',
      'Queue',
      'JMS-bericht versturen',
      'Bericht op queue zetten',
    ],
  },
  {
    path: '/inlinestores/overview',
    title: 'Inline Stores',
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
    synonyms: [
      'Web services',
      'WSDL',
      'OpenAPI',
      'API listeners',
      'REST',
      'Service contracts',
      'Servicecontracten',
    ],
  },
  {
    path: '/security-items',
    title: 'Security Items',
    icon: '⚿',
    group: 'beheer',
    permission: 'getSecurityItems',
    synonyms: ['Security', 'Beveiliging', 'Certificates', 'Certificaten', 'Rollen', 'Roles', 'TLS'],
  },
  // Geen upstream-routeguard; getServiceListeners staat voor "iedere consolerol".
  {
    path: '/websocket-test',
    title: 'WebSocket Test',
    icon: '⚙',
    group: 'overig',
    permission: 'getServiceListeners',
    synonyms: [
      'WebSocket-test',
      'WebSocket',
      'STOMP',
      'Live updates',
      'Connection diagnostics',
      'Verbindingsdiagnose',
    ],
  },
  {
    path: '/iaf-update',
    title: 'Version Information',
    icon: '⚙',
    group: 'overig',
    permission: 'getServiceListeners',
    synonyms: [
      'FF! update',
      'IAF update',
      'Update',
      'Version',
      'Versie',
      'Versie-informatie',
      'Release',
      'Frank!Framework version',
    ],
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
    /** All instances: de instantie van deze rij; links openen op dat member. */
    instance?: { key: string; label: string };
  }>;
  /** Recent bezocht (zie recent-items.ts): alleen bij een lege zoekvraag, al gefilterd op rechten. */
  visited?: ReadonlyArray<{
    title: string;
    context: string;
    url: string;
    icon: string;
    disabled?: string;
  }>;
  /** Recent geteste adapters (Pipeline testen); alleen configuratie en adapternaam. */
  recent?: ReadonlyArray<{ configuration: string; adapter: string }>;
  /** Alleen groep en naam van geplande jobs; nooit berichten, jobdata of meldingen. */
  jobs?: ReadonlyArray<{ group: string; name: string }>;
  /** Clusterleden (A7): sleutel voor `?member=`, naam voor mensen, host, adres en versie. */
  instances?: ReadonlyArray<{
    key: string;
    label: string;
    host: string;
    address: string;
    version?: string;
  }>;
}

export type SearchGroup =
  | 'Recent'
  | 'Actions'
  | 'Pages'
  | 'Instances'
  | 'Configurations'
  | 'Adapters'
  | 'Message storage'
  | 'Advanced';

export interface SearchEntry {
  id: string;
  group: SearchGroup;
  title: string;
  /** Configuratie- of omgevingscontext die bij het resultaat wordt getoond. */
  context: string;
  url: string;
  icon: string;
  terms: string[];
  /** Alleen tonen bij een lege zoekvraag (recent bezocht). */
  emptyOnly?: boolean;
  /** Niet tonen bij een lege zoekvraag (staat er dan al als recent bezocht). */
  queryOnly?: boolean;
  /** Grijs en niet te openen, met de reden. */
  disabled?: string;
  /** Commando in plaats van een link; zie palette-actions.ts. */
  action?: PaletteAction;
  /** Alleen bij een zoekvraag die met een van deze werkwoorden begint (niet bij een losse naam). */
  verbs?: string[];
}

export interface SearchResult extends SearchEntry {
  /** Gevonden synoniem of receiver wanneer de titel zelf niet overeenkomt. */
  matched?: string;
}

export const GROUPS: SearchGroup[] = [
  'Recent',
  'Actions',
  'Pages',
  'Instances',
  'Configurations',
  'Adapters',
  'Message storage',
  'Advanced',
];

/** Oude consolenamen per opslagstatus, zodat bijvoorbeeld “error store” blijft werken. */
const STORE_TERMS: Record<string, string[]> = {
  Error: ['Error Store', 'Errorstore', 'Error messages', 'Foutberichten', 'Foutopslag'],
  Done: ['Message Log', 'Messagelog', 'Auditlog', 'Processed', 'Verwerkt'],
  Available: ['Message Store', 'Queue', 'Wachtrij'],
  InProcess: ['Message Store', 'In process', 'In verwerking'],
  Hold: ['Message Store', 'On hold', 'Vastgehouden'],
};

function normalize(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
}

function link(path: string, params: Record<string, string>): string {
  return path + '?' + new URLSearchParams(params).toString();
}

/** Voegt `member=` toe voor een rij uit 'All instances'. */
function onMember(url: string, instance?: { key: string }): string {
  if (!instance) return url;
  return url + (url.includes('?') ? '&' : '?') + new URLSearchParams({ member: instance.key });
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
    group: item.group === 'overig' || item.primary === false ? 'Advanced' : 'Pages',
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
  const visitedUrls = new Set<string>();
  for (const [index, visit] of (source.visited ?? []).entries()) {
    visitedUrls.add(visit.url.replace(/[?&]member=[^&]*/, ''));
    entries.push({
      id: `visited:${index}:${visit.url}`,
      group: 'Recent',
      title: visit.title,
      context: visit.context,
      url: visit.url,
      icon: visit.icon,
      terms: [visit.title],
      emptyOnly: true,
      disabled: visit.disabled,
    });
  }
  if (allowed('testPipeLine'))
    for (const target of source.recent ?? []) {
      const url = link('/test-pipeline', {
        configuration: target.configuration,
        adapter: target.adapter,
      });
      // Al zichtbaar als recent bezocht item: niet dubbel in de lege lijst.
      const seen = visitedUrls.has(url);
      entries.push({
        queryOnly: seen || undefined,
        id: `recent:${target.configuration}/${target.adapter}`,
        group: 'Recent',
        title: `Test a PipeLine · ${target.adapter}`,
        context: [target.configuration, environment].filter(Boolean).join(' · '),
        url: link('/test-pipeline', {
          configuration: target.configuration,
          adapter: target.adapter,
        }),
        icon: '⚗',
        terms: [
          `Test a PipeLine · ${target.adapter}`,
          target.adapter,
          'Recent',
          'Test again',
          'Opnieuw testen',
          'Pipeline testen',
        ],
      });
    }
  // Instanties zijn console-breed zichtbaar; kiezen wisselt alleen het doel, niet de app.
  for (const instance of source.instances ?? []) {
    entries.push({
      id: 'instance:' + instance.key,
      group: 'Instances',
      title: instance.label,
      context: ['Instance', instance.address, instance.version].filter(Boolean).join(' · '),
      url: link('/status', { member: instance.key }),
      icon: '▦',
      terms: [instance.label, instance.key, instance.host, instance.address, 'Instance'],
    });
  }
  // Versiebeheer bestaat alleen voor databaseconfiguraties en volgt het eigen leesrecht.
  if (allowed('getConfigurationDetailsByName'))
    for (const configuration of source.configurations ?? []) {
      if (configuration.type !== 'DatabaseClassLoader') continue;
      entries.push({
        id: 'versions:' + configuration.name,
        group: 'Configurations',
        title: `Versions · ${configuration.name}`,
        context: environment ? `Configuration versions · ${environment}` : 'Configuration versions',
        url: '/configurations/manage/' + encodeURIComponent(configuration.name),
        icon: '▤',
        terms: [
          `Versions · ${configuration.name}`,
          configuration.name,
          'Version History',
          'Versies',
          'Manage Configurations',
        ],
      });
    }
  // Jobs komen uit de scheduler en volgen het eigen leesrecht.
  if (allowed('getSchedules'))
    for (const job of source.jobs ?? []) {
      entries.push({
        id: `job:${job.group}/${job.name}`,
        group: 'Advanced',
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
      group: 'Configurations',
      title: configuration.name,
      context: environment ? `Configuration · ${environment}` : 'Configuration',
      url: link('/status', { configuration: configuration.name }),
      icon: '▤',
      terms: [configuration.name],
    });
  }
  for (const adapter of source.adapters ?? []) {
    const at = adapter.instance ? '@' + adapter.instance.key : '';
    const where = adapter.instance?.label ?? environment;
    entries.push({
      id: `adapter:${adapter.configuration}/${adapter.name}${at}`,
      group: 'Adapters',
      title: adapter.name,
      context: [adapter.configuration, where].filter(Boolean).join(' · '),
      url: onMember(
        link('/status', { configuration: adapter.configuration, adapter: adapter.name }),
        adapter.instance,
      ),
      icon: '◷',
      terms: [
        adapter.name,
        ...(adapter.receivers ?? []),
        ...(adapter.instance ? [adapter.instance.label, adapter.instance.key] : []),
      ],
    });
    // Taken per adapter: in één stap naar statistieken, foutopslag of testen.
    const tasks: Array<[string, string, string, string[]]> = [];
    if (allowed('getAdapterStatistics'))
      tasks.push([
        'statistics',
        `/${encodeURIComponent(adapter.configuration)}/adapter/${encodeURIComponent(adapter.name)}/statistics`,
        '▥',
        ['statistieken'],
      ]);
    const errorStore = adapter.stores?.find((store) => store.state === 'Error');
    if (errorStore && allowed('browseMessages') && allowed('browseMessage'))
      tasks.push([
        'error store',
        storePath({
          configuration: adapter.configuration,
          adapter: adapter.name,
          source: 'receivers',
          sourceName: errorStore.receiver,
          processState: 'Error',
        }),
        '▣',
        ['foutopslag', 'Errorstore'],
      ]);
    if (allowed('testPipeLine'))
      tasks.push([
        'test',
        link('/test-pipeline', { configuration: adapter.configuration, adapter: adapter.name }),
        '⚗',
        ['Test a PipeLine', 'testen'],
      ]);
    for (const [task, url, icon, legacy] of tasks)
      entries.push({
        id: `adapter-${task}:${adapter.configuration}/${adapter.name}${at}`,
        group: 'Adapters',
        title: `${adapter.name} · ${task}`,
        context: [adapter.configuration, where].filter(Boolean).join(' · '),
        url: onMember(url, adapter.instance),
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
        id: `store:${adapter.configuration}/${adapter.name}/${store.receiver}/${store.state}${adapter.instance ? '@' + adapter.instance.key : ''}`,
        group: 'Message storage',
        title,
        context: [adapter.name, adapter.configuration, adapter.instance?.label ?? environment]
          .filter(Boolean)
          .join(' · '),
        url: onMember(
          storePath({
            configuration: adapter.configuration,
            adapter: adapter.name,
            source: 'receivers',
            sourceName: store.receiver,
            processState: store.state,
          }),
          adapter.instance,
        ),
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
  // '>' zoals in VS Code: alleen acties.
  const trimmed = query.trimStart();
  const actionsOnly = trimmed.startsWith('>');
  const needle = normalize(actionsOnly ? trimmed.slice(1) : query);
  const tokens = needle.split(' ').filter(Boolean);
  const ranked: Array<{ result: SearchResult; score: number }> = [];
  for (const entry of index) {
    if (actionsOnly && entry.group !== 'Actions') continue;
    if (!needle) {
      if (entry.queryOnly) continue;
      if (
        actionsOnly ||
        entry.group === 'Recent' ||
        entry.group === 'Pages' ||
        entry.group === 'Advanced'
      )
        ranked.push({ result: entry, score: 0 });
      continue;
    }
    if (entry.emptyOnly) continue;
    if (entry.verbs && !entry.verbs.some((verb) => needle.startsWith(verb))) continue;
    let best: { score: number; term: string } | undefined;
    entry.terms.forEach((term, position) => {
      const value = normalize(term);
      const score =
        (value === needle ? 3 : value.startsWith(needle) ? 2 : value.includes(needle) ? 1 : 0) * 2 +
        (position === 0 ? 1 : 0);
      if (score > 1 && (!best || score > best.score)) best = { score, term };
    });
    // Acties: werkwoord plus (deel van de) naam, in willekeurige volgorde: 'stop invoice'.
    if (!best && entry.group === 'Actions' && tokens.length > 1) {
      const words = normalize(entry.terms.join(' '));
      if (tokens.every((token) => words.includes(token))) best = { score: 2, term: entry.title };
    }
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
      (a.result.emptyOnly || b.result.emptyOnly
        ? 0
        : a.result.title.localeCompare(b.result.title)) ||
      (a.result.emptyOnly || b.result.emptyOnly
        ? 0
        : a.result.context.localeCompare(b.result.context)),
  );
  // Per groep begrenzen houdt de lijst kort, ook bij honderden adapters.
  const max = actionsOnly ? Math.max(limit, 20) : limit;
  const counts = new Map<SearchGroup, number>();
  return ranked
    .map(({ result }) => result)
    .filter((result) => {
      const count = (counts.get(result.group) ?? 0) + 1;
      counts.set(result.group, count);
      return count <= max;
    });
}
