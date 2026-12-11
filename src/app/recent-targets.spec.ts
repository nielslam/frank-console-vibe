import { TestBed } from '@angular/core/testing';
import { RECENT_KEY, RecentTargets, parse, remember } from './recent-targets';

describe('recent test targets', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps the five newest unique targets and nothing else', () => {
    let list = [] as ReturnType<typeof remember>;
    for (let i = 0; i < 7; i++)
      list = remember(list, { configuration: 'C', adapter: 'A' + i, time: i });
    list = remember(list, { configuration: 'C', adapter: 'A4', time: 9 });
    expect(list.map((item) => item.adapter)).toEqual(['A4', 'A6', 'A5', 'A3', 'A2']);
    const leaked = remember([], {
      configuration: 'C',
      adapter: 'A',
      time: 1,
      message: '<secret/>',
    } as never);
    expect(JSON.stringify(leaked)).not.toContain('secret');
  });

  it('ignores corrupt or foreign storage values', () => {
    expect(parse(null)).toEqual([]);
    expect(parse('{niet json')).toEqual([]);
    expect(parse('{"a":1}')).toEqual([]);
    expect(
      parse('[{"configuration":"C","adapter":"A","time":1,"message":"x"},{"adapter":2}]'),
    ).toEqual([{ configuration: 'C', adapter: 'A', time: 1 }]);
  });

  it('keeps working when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    const service = TestBed.inject(RecentTargets);
    expect(service.items()).toEqual([]);
    service.add('Payments', 'Echo');
    expect(service.items().map((item) => item.adapter)).toEqual(['Echo']);
  });

  it('stores only configuration, adapter and time', () => {
    localStorage.removeItem(RECENT_KEY);
    TestBed.resetTestingModule();
    const service = TestBed.inject(RecentTargets);
    service.add('Payments', 'Echo');
    expect(Object.keys(JSON.parse(localStorage.getItem(RECENT_KEY)!)[0]).sort()).toEqual([
      'adapter',
      'configuration',
      'time',
    ]);
    localStorage.removeItem(RECENT_KEY);
  });
});
