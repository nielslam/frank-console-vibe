import { TestBed } from '@angular/core/testing';
import { buildActions, confirmationFor, mutating } from './palette-actions';
import {
  RECENT_ITEMS_KEY,
  RecentItems,
  describeVisit,
  parseVisits,
  recentEntries,
  rememberVisit,
} from './recent-items';
import { buildIndex, search } from './search-index';
import { SettingsService } from './settings/settings.service';

const ADMIN = new Set([
  'getAdapters',
  'getAdapterStatistics',
  'browseMessages',
  'browseMessage',
  'testPipeLine',
  'getLogDirectory',
  'updateAdapter',
  'updateConfiguration',
]);
const OBSERVER = new Set(['getAdapters', 'getLogDirectory']);

describe('recent items', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('recognises objects and pages and keeps only route and instance', () => {
    expect(describeVisit('/status?configuration=C&adapter=A&member=two')).toMatchObject({
      kind: 'adapter',
      title: 'A',
      url: '/status?configuration=C&adapter=A',
      member: 'two',
    });
    // Bericht-id's en zoektermen vallen weg.
    const store = describeVisit('/C/adapters/A/receivers/R/stores/Error/messages/secret-id-1');
    expect(store?.kind).toBe('store');
    expect(store?.url).toBe('/C/adapters/A/receivers/R/stores/Error');
    expect(JSON.stringify(store)).not.toContain('secret-id-1');
    expect(describeVisit('/logging?q=payload-geheim')?.url).toBe('/logging');
    expect(describeVisit('/C/adapter/A/statistics')?.kind).toBe('statistics');
    expect(describeVisit('/logging/logs/app.log')).toMatchObject({ kind: 'log', title: 'app.log' });
    expect(describeVisit('/test-pipeline?configuration=C&adapter=A')?.kind).toBe('test');
    expect(describeVisit('/login')).toBeNull();
    expect(describeVisit('/nope/x')).toBeNull();
  });

  it('keeps the eight newest unique visits per route and instance', () => {
    let list = [] as ReturnType<typeof rememberVisit>;
    for (let i = 0; i < 10; i++)
      list = rememberVisit(list, { url: '/status', member: 'm' + i, time: i });
    list = rememberVisit(list, { url: '/status', member: 'm5', time: 99 });
    expect(list).toHaveLength(8);
    expect(list.map((item) => item.member)).toEqual([
      'm5',
      'm9',
      'm8',
      'm7',
      'm6',
      'm4',
      'm3',
      'm2',
    ]);
  });

  it('ignores corrupt or foreign storage values and strips extra fields', () => {
    expect(parseVisits('{oops')).toEqual([]);
    expect(
      parseVisits('[{"url":"/status","time":1,"payload":"x"},{"url":"javascript:1","time":2}]'),
    ).toEqual([{ url: '/status', time: 1 }]);
  });

  it('drops items without permission and greys items of a departed instance', () => {
    const visits = [
      { url: '/C/adapters/A/receivers/R/stores/Error', member: 'one', time: 3 },
      { url: '/status?configuration=C&adapter=A', member: 'gone', time: 2 },
      { url: '/status?configuration=C&adapter=A', member: 'one', time: 1 },
    ];
    const instances = [{ key: 'one', label: 'Frank (one)' }];
    const observer = recentEntries(visits, OBSERVER, instances);
    expect(observer.map((entry) => entry.title)).toEqual(['A', 'A']);
    expect(observer[0].disabled).toBe('Instance no longer available');
    expect(observer[1]).toMatchObject({
      disabled: undefined,
      context: 'Adapter · C · Frank (one)',
    });
    expect(observer[1].url).toBe('/status?configuration=C&adapter=A&member=one');
    expect(recentEntries(visits, ADMIN, instances)).toHaveLength(3);
  });

  it('keeps working when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const service = TestBed.inject(RecentItems);
    service.use('admin');
    service.record('/status?configuration=C&adapter=A');
    expect(service.visits().map((visit) => visit.url)).toEqual([
      '/status?configuration=C&adapter=A',
    ]);
    service.clear();
    expect(service.visits()).toEqual([]);
  });

  it('stores per viewer, only url, member and time; off means nothing is kept', () => {
    const service = TestBed.inject(RecentItems);
    service.use('admin');
    service.record('/C/adapters/A/receivers/R/stores/Error/messages/m1?member=one');
    const stored = JSON.parse(localStorage.getItem(RECENT_ITEMS_KEY + ':admin')!);
    expect(stored).toHaveLength(1);
    expect(Object.keys(stored[0]).sort()).toEqual(['member', 'time', 'url']);
    expect(localStorage.getItem(RECENT_ITEMS_KEY + ':observer')).toBeNull();
    TestBed.inject(SettingsService).set('navigation.rememberRecent', false);
    TestBed.tick();
    expect(service.visits()).toEqual([]);
    service.record('/status');
    expect(service.visits()).toEqual([]);
    expect(localStorage.getItem(RECENT_ITEMS_KEY + ':admin')).toBeNull();
  });

  it('shows Recent only for an empty query, first', () => {
    const index = buildIndex({
      permissions: ADMIN,
      visited: [{ title: 'Echo', context: 'Adapter · C', url: '/status?x', icon: '◷' }],
    });
    expect(search(index, '')[0]).toMatchObject({ group: 'Recent', title: 'Echo' });
    expect(search(index, 'echo').some((result) => result.group === 'Recent')).toBe(false);
  });
});

describe('palette actions', () => {
  const adapters = [
    { configuration: 'Billing', name: 'InvoiceProcessing', state: 'started', errorReceiver: 'r' },
    { configuration: 'Billing', name: 'Archive', state: 'stopped' },
  ];
  const actions = (permissions: ReadonlySet<string>, extra = {}) =>
    buildActions({
      can: (permission) => permissions.has(permission),
      adapters,
      configurations: [{ name: 'Billing' }],
      view: 'simple',
      ...extra,
    });

  it('offers mutations only with the same permissions as the buttons', () => {
    const admin = actions(ADMIN).map((entry) => entry.title);
    expect(admin).toContain('Stop adapter InvoiceProcessing');
    expect(admin).toContain('Start adapter Archive');
    expect(admin).not.toContain('Start adapter InvoiceProcessing');
    expect(admin).toContain('Reload configuration Billing');
    expect(admin).toContain('Resend error store of InvoiceProcessing');
    const observer = actions(OBSERVER);
    expect(observer.filter((entry) => entry.action && mutating(entry.action))).toEqual([]);
    // Vastpinnen verandert niets in Frank en mag dus met alleen leesrecht.
    expect(observer.map((entry) => entry.title)).toEqual([
      'Pin adapter InvoiceProcessing',
      'Pin adapter Archive',
      'Refresh',
      'Toggle Simple/Advanced view',
      'Open Console Settings',
    ]);
    // All instances: herladen kan niet gericht en vervalt.
    expect(actions(ADMIN, { aggregated: true }).map((e) => e.title)).not.toContain(
      'Reload configuration Billing',
    );
  });

  it('matches verb plus part of the name, and > shows only actions', () => {
    const index = [...buildIndex({ permissions: ADMIN, adapters }), ...actions(ADMIN)];
    expect(search(index, 'stop invoice')[0].title).toBe('Stop adapter InvoiceProcessing');
    expect(search(index, 'stop processing')[0].title).toBe('Stop adapter InvoiceProcessing');
    expect(search(index, '>stop').map((r) => r.title)).toEqual(['Stop adapter InvoiceProcessing']);
    const only = search(index, '>');
    expect(only.length).toBeGreaterThan(3);
    expect(only.every((result) => result.group === 'Actions')).toBe(true);
    expect(search(index, '').some((result) => result.group === 'Actions')).toBe(false);
  });

  it('switch instance skips the current one and names the targets in confirmations', () => {
    const titles = actions(ADMIN, {
      instances: [
        { key: 'one', label: 'One' },
        { key: 'two', label: 'Two' },
      ],
      current: 'one',
    }).map((entry) => entry.title);
    expect(titles).toContain('Switch instance to Two');
    expect(titles).toContain('Switch instance to All instances');
    expect(titles).not.toContain('Switch instance to One');
    const confirmation = confirmationFor(
      { kind: 'adapter', verb: 'stop', configuration: 'Billing', adapter: 'X' },
      'FrankTest',
    );
    expect(confirmation?.target).toEqual([
      { label: 'Instance', value: 'FrankTest' },
      { label: 'Adapter', value: 'X' },
      { label: 'Configuration', value: 'Billing' },
    ]);
    expect(confirmation?.consequence).toContain('stops adapter “X”');
  });
});
