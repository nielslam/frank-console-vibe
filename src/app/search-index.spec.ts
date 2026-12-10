import { routes } from './app.routes';
import { NAVIGATION, SearchSource, buildIndex, search } from './search-index';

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
  it('finds a page by its old console name', () => {
    const [result] = search(buildIndex(source), 'adapter status');
    expect(result).toMatchObject({ title: 'Status', url: '/status', matched: 'Adapter Status' });
    expect(search(buildIndex(source), 'show configuration')[0].url).toBe('/configurations');
    expect(search(buildIndex(source), 'log files')[0].title).toBe('Logging');
  });

  it('returns nothing for an unknown term', () => {
    expect(search(buildIndex(source), 'bestaat-niet')).toEqual([]);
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
    expect(limited.map((entry) => entry.title)).toEqual(['Logging']);
    expect(search(limited, 'echo')).toEqual([]);
    expect(search(limited, 'configurations')).toEqual([]);
    expect(buildIndex({ ...source, permissions: new Set() })).toEqual([]);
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
      'Configuraties',
      'Logging',
      'Status',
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
    const results = search(allowed, 'error store').filter((r) => r.group === 'Berichtopslag');
    expect(results.map((r) => [r.title, r.url])).toEqual([
      ['Foutopslag · Inbox', '/OrdersDemo/adapters/Echo/receivers/Inbox/stores/Error'],
      ['Foutopslag · Inbox', '/PaymentsDemo/adapters/Echo/receivers/Inbox/stores/Error'],
    ]);
    expect(search(buildIndex(stores), 'error store')).toEqual([]);
    const listOnly = buildIndex({ ...stores, permissions: new Set([...all, 'browseMessages']) });
    expect(search(listOnly, 'error store')).toEqual([]);
  });
});
