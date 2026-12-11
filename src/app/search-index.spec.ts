import { routes } from './app.routes';
import {
  NAVIGATION,
  NAV_GROUPS,
  SearchSource,
  buildIndex,
  menuItemFor,
  navigation,
  search,
} from './search-index';

const all = new Set(['getAdapters', 'getLogDirectory', 'getAllConfigurations']);
const source: SearchSource = {
  permissions: all,
  environment: { stage: 'ACC', instance: 'FrankTest' },
  configurations: [{ name: 'PaymentsDemo' }, { name: 'OrdersDemo' }],
  adapters: [
    { configuration: 'PaymentsDemo', name: 'Echo', receivers: ['PaymentReceiver'] },
    { configuration: 'OrdersDemo', name: 'Echo', receivers: ['OrderReceiver'] },
  ],
};

describe('search index', () => {
  it('finds a page by its console name and by its Dutch synonym', () => {
    const [result] = search(buildIndex(source), 'adapter status');
    expect(result).toMatchObject({ title: 'Adapter Status', url: '/status', matched: undefined });
    expect(search(buildIndex(source), 'adapterstatus')[0]).toMatchObject({
      url: '/status',
      matched: 'Adapterstatus',
    });
    const xml = buildIndex({ ...source, permissions: new Set([...all, 'getConfigurationXML']) });
    expect(search(xml, 'show configuration')[0]).toMatchObject({
      url: '/configurations',
      group: 'Pages',
    });
    expect(search(buildIndex(source), 'manage configurations')[0].url).toBe(
      '/configurations/manage',
    );
    expect(search(buildIndex(source), 'log files')[0].title).toBe('Logging');
  });

  it('finds the old help links under Advanced (#13)', () => {
    const index = buildIndex({ ...source, permissions: new Set([...all, 'getSecurityItems']) });
    expect(search(index, 'report a bug')[0]).toMatchObject({ url: '/advanced' });
    expect(search(index, 'frank!manual')[0]).toMatchObject({ url: '/advanced' });
  });

  it('returns nothing for an unknown term', () => {
    expect(search(buildIndex(source), 'does-not-exist')).toEqual([]);
  });

  it('keeps the same adapter name apart per configuration with distinct links', () => {
    const adapters = search(buildIndex(source), 'echo').filter((r) => r.group === 'Adapters');
    expect(adapters.map((r) => [r.context, r.url])).toEqual([
      ['OrdersDemo · FrankTest · ACC', '/status?configuration=OrdersDemo&adapter=Echo'],
      ['PaymentsDemo · FrankTest · ACC', '/status?configuration=PaymentsDemo&adapter=Echo'],
    ]);
  });

  it('finds an adapter through a receiver name', () => {
    const [result] = search(buildIndex(source), 'orderrec');
    expect(result).toMatchObject({ group: 'Adapters', matched: 'OrderReceiver' });
  });

  it('follows the Frank permission names for pages and objects', () => {
    const limited = buildIndex({ ...source, permissions: new Set(['getLogDirectory']) });
    expect(limited.map((entry) => entry.title)).toEqual(['Console Settings', 'Logging']);
    expect(search(limited, 'echo')).toEqual([]);
    expect(search(limited, 'configurations')).toEqual([]);
    expect(buildIndex({ ...source, permissions: new Set() }).map((e) => e.id)).toEqual([
      'page:/settings',
    ]);
  });

  it('indexes only names, even when the API returns payloads and secrets', () => {
    const adapters = [
      {
        configuration: 'PaymentsDemo',
        name: 'Echo',
        receivers: ['PaymentReceiver'],
        messages: [{ level: 'ERROR', message: 'IBAN NL00SECRET' }],
        properties: { password: 'geheim-wachtwoord' },
      },
    ];
    const index = buildIndex({ ...source, adapters });
    expect(JSON.stringify(index)).not.toMatch(/SECRET|geheim/);
    expect(search(index, 'geheim')).toEqual([]);
    expect(search(index, 'NL00SECRET')).toEqual([]);
  });

  it('shows pages without a query and only for existing routes', () => {
    expect(search(buildIndex(source), '').map((r) => r.title)).toEqual([
      'Adapter Status',
      'Console Settings',
      'Logging',
      'Manage Configurations',
      'Statistics',
    ]);
    const paths = routes.map((route) => '/' + route.path);
    for (const item of NAVIGATION) expect(paths).toContain(item.path);
  });

  it('finds a receiver store by its old console name, only with browseMessages and browseMessage', () => {
    const stores = {
      ...source,
      adapters: [
        {
          configuration: 'PaymentsDemo',
          name: 'Echo',
          receivers: ['Inbox'],
          stores: [{ receiver: 'Inbox', state: 'Error' }],
        },
        {
          configuration: 'OrdersDemo',
          name: 'Echo',
          receivers: ['Inbox'],
          stores: [{ receiver: 'Inbox', state: 'Error' }],
        },
      ],
    };
    const allowed = buildIndex({
      ...stores,
      permissions: new Set([...all, 'browseMessages', 'browseMessage']),
    });
    const results = search(allowed, 'error store').filter((r) => r.group === 'Message storage');
    expect(results.map((r) => [r.title, r.url])).toEqual([
      ['Error store · Inbox', '/OrdersDemo/adapters/Echo/receivers/Inbox/stores/Error'],
      ['Error store · Inbox', '/PaymentsDemo/adapters/Echo/receivers/Inbox/stores/Error'],
    ]);
    expect(search(buildIndex(stores), 'error store')).toEqual([]);
    const listOnly = buildIndex({ ...stores, permissions: new Set([...all, 'browseMessages']) });
    expect(search(listOnly, 'error store')).toEqual([]);
  });

  it('finds upload under Advanced and database versions only with their own permissions', () => {
    const configurations = [
      { name: 'ParityDB', type: 'DatabaseClassLoader' },
      { name: 'ParityDir', type: 'DirectoryClassLoader' },
    ];
    const admin = buildIndex({
      ...source,
      configurations,
      permissions: new Set([...all, 'uploadConfiguration', 'getConfigurationDetailsByName']),
    });
    expect(search(admin, 'upload config')[0]).toMatchObject({
      title: 'Upload Configuration',
      group: 'Advanced',
      url: '/configurations/upload',
    });
    const versions = search(admin, 'version history').filter((r) => r.id.startsWith('versions:'));
    expect(versions.map((r) => r.url)).toEqual(['/configurations/manage/ParityDB']);
    const observer = buildIndex({ ...source, configurations });
    expect(search(observer, 'upload config')).toEqual([]);
    expect(search(observer, 'paritydb').some((r) => r.id.startsWith('versions:'))).toBe(false);
  });

  it('groups the menu in a fixed order and hides empty groups', () => {
    const everything = new Set(NAVIGATION.flatMap((item) => [item.permission].flat()));
    const groups = navigation(everything);
    expect(groups.map((group) => group.label)).toEqual([
      'Overview',
      'Testing',
      'Troubleshooting',
      'Management',
      'Other',
    ]);
    expect(groups[1].items.map((item) => item.title)).toEqual([
      'Test a PipeLine',
      'Test Service Listener',
      'Larva',
      'Ladybug',
    ]);
    expect(groups[2].items.map((item) => item.navLabel ?? item.title)).toEqual([
      'Logging',
      'Ibisstore Summary',
      'Execute Query',
      'Browse Tables',
      'Browse Queue',
      'Send Message',
    ]);
    expect(groups[4].items.map((item) => item.navLabel ?? item.title)).toEqual([
      'Liquibase',
      'Inline Stores',
      'WebSocket Test',
      'Version Information',
      'Ladybug (legacy)',
      'Advanced',
      'Testing Overview',
    ]);
    // Upstream names are the titles now: no menu item repeats its title as a subtitle.
    for (const item of groups.flatMap((group) => group.items))
      expect(item.legacyName ?? '').not.toBe(item.navLabel ?? item.title);
    // Toevoegschermen staan niet in het menu, wel in de zoekindex.
    const menu = groups.flatMap((group) => group.items.map((item) => item.path));
    for (const path of [
      '/logging/settings/add',
      '/scheduler/new',
      '/monitors/new',
      '/configurations/upload',
    ])
      expect(menu).not.toContain(path);
    // Elk menu-item hoort bij een bestaande bestemming en staat er één keer in.
    const listed = NAV_GROUPS.flatMap((group) => group.items);
    expect(new Set(listed).size).toBe(listed.length);
    for (const item of NAVIGATION.filter((entry) => entry.primary !== false))
      expect(listed).toContain(item.path);
    // Console Settings staat er voor iedere rol (recht EVERYONE).
    expect(navigation(new Set(['getLogDirectory'])).map((group) => group.id)).toEqual([
      'foutopsporing',
      'beheer',
    ]);
  });

  it('marks exactly one menu item active using the longest match', () => {
    expect(menuItemFor('/testing/ladybug')).toBe('/testing/ladybug');
    expect(menuItemFor('/testing')).toBe('/testing');
    expect(menuItemFor('/logging/settings/add')).toBe('/logging/settings');
    expect(menuItemFor('/configurations/upload')).toBe('/configurations/manage');
    expect(menuItemFor('/scheduler/new')).toBe('/scheduler');
    expect(menuItemFor('/logging/tomcat/x.log')).toBe('/logging');
    expect(menuItemFor('/onbekend')).toBeUndefined();
  });

  it('finds pages by their upstream names and by Dutch synonyms', () => {
    const everything = new Set(NAVIGATION.flatMap((item) => [item.permission].flat()));
    const index = buildIndex({ permissions: everything });
    expect(search(index, 'Test a PipeLine')[0].title).toBe('Test a PipeLine');
    expect(search(index, 'Environment Variables')[0].title).toBe('Environment Variables');
    expect(search(index, 'Browse Queue')[0].title).toBe('Browse Queue');
    expect(search(index, 'pipeline testen')[0].title).toBe('Test a PipeLine');
    expect(search(index, 'omgevingsvariabelen')[0].title).toBe('Environment Variables');
    expect(search(index, 'loginstellingen')[0].title).toBe('Log Settings');
    expect(search(index, 'statistics')[0].url).toBe('/statistics');
  });

  it('adds per-adapter tasks only with the matching permissions', () => {
    const adapters = [
      {
        configuration: 'PaymentsDemo',
        name: 'Echo',
        receivers: ['Inbox'],
        stores: [{ receiver: 'Inbox', state: 'Error' }],
      },
    ];
    const tester = buildIndex({
      ...source,
      adapters,
      permissions: new Set([
        ...all,
        'getAdapterStatistics',
        'testPipeLine',
        'browseMessages',
        'browseMessage',
      ]),
    });
    const tasks = search(tester, 'echo').filter((r) => r.id.startsWith('adapter-'));
    expect(tasks.map((r) => [r.title, r.url])).toEqual([
      ['Echo · error store', '/PaymentsDemo/adapters/Echo/receivers/Inbox/stores/Error'],
      ['Echo · statistics', '/PaymentsDemo/adapter/Echo/statistics'],
      ['Echo · test', '/test-pipeline?configuration=PaymentsDemo&adapter=Echo'],
    ]);
    const observer = buildIndex({ ...source, adapters });
    expect(search(observer, 'echo').filter((r) => r.id.startsWith('adapter-'))).toEqual([]);
  });

  it('lists recent test targets first, only for testers and without payloads', () => {
    const recent = [{ configuration: 'PaymentsDemo', adapter: 'Echo' }];
    const tester = buildIndex({
      ...source,
      recent,
      permissions: new Set([...all, 'testPipeLine']),
    });
    expect(search(tester, '')[0]).toMatchObject({
      group: 'Recent',
      title: 'Test a PipeLine · Echo',
      url: '/test-pipeline?configuration=PaymentsDemo&adapter=Echo',
    });
    expect(buildIndex({ ...source, recent }).some((entry) => entry.group === 'Recent')).toBe(false);
  });
});
