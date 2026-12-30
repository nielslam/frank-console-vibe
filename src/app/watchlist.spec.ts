import { TestBed } from '@angular/core/testing';
import { countersOf, combinedState } from './adapter-status';
import type { AggAdapter } from './aggregate';
import { buildActions } from './palette-actions';
import {
  Ring,
  ThroughputTracker,
  WATCHLIST_KEY,
  WATCHLIST_LIMIT,
  Watchlist,
  delta,
  parsePins,
  sparkPath,
  throughputSummary,
  togglePin,
} from './watchlist';

const pin = (adapter: string, instance = '') => ({ configuration: 'C', adapter, instance });
const MIN = 60_000;

describe('watchlist pins', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('toggles, puts new pins first and caps the list', () => {
    let pins = togglePin([], pin('A'));
    pins = togglePin(pins, pin('B'));
    expect(pins.map((p) => p.adapter)).toEqual(['B', 'A']);
    expect(togglePin(pins, pin('A')).map((p) => p.adapter)).toEqual(['B']);
    for (let i = 0; i < 30; i++) pins = togglePin(pins, pin('X' + i));
    expect(pins).toHaveLength(WATCHLIST_LIMIT);
    expect(togglePin([pin('A', 'one')], pin('A', 'all'))).toHaveLength(2);
  });

  it('parses defensively and drops unknown fields and duplicates', () => {
    expect(parsePins('nonsense')).toEqual([]);
    expect(parsePins('{}')).toEqual([]);
    expect(
      parsePins(
        JSON.stringify([
          { configuration: 'C', adapter: 'A', payload: 'secret' },
          { configuration: 'C', adapter: 'A' },
          { configuration: 'C' },
          { configuration: 'C', adapter: 'B', instance: 'all' },
        ]),
      ),
    ).toEqual([pin('A'), pin('B', 'all')]);
  });

  it('stores per viewer, only configuration, adapter and instance', () => {
    const service = TestBed.inject(Watchlist);
    service.use('admin');
    expect(service.toggle(pin('A', 'all'))).toBe(true);
    const stored = JSON.parse(localStorage.getItem(WATCHLIST_KEY + ':admin')!);
    expect(Object.keys(stored[0]).sort()).toEqual(['adapter', 'configuration', 'instance']);
    expect(localStorage.getItem(WATCHLIST_KEY + ':observer')).toBeNull();
    expect(service.toggle(pin('A', 'all'))).toBe(false);
  });

  it('keeps working when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    const service = TestBed.inject(Watchlist);
    service.use('admin');
    service.toggle(pin('A'));
    expect(service.isPinned(pin('A'))).toBe(true);
  });
});

describe('throughput', () => {
  it('derives a rate per minute and treats a lower counter as a restart', () => {
    expect(delta({ t: 0, processed: 10, errors: 1 }, { t: MIN, processed: 22, errors: 1 })).toEqual(
      { perMinute: 12, errorsPerMinute: 0, reset: false },
    );
    expect(
      delta({ t: 0, processed: 50, errors: 3 }, { t: 2 * MIN, processed: 8, errors: 0 }),
    ).toEqual({ perMinute: 4, errorsPerMinute: 0, reset: true });
    expect(delta({ t: 5, processed: 0, errors: 0 }, { t: 5, processed: 1, errors: 0 })).toBeNull();
  });

  it('keeps a bounded ring buffer', () => {
    const ring = new Ring<number>(3);
    [1, 2, 3, 4, 5].forEach((n) => ring.push(n));
    expect(ring.toArray()).toEqual([3, 4, 5]);
    ring.dropWhile((n) => n < 4);
    expect(ring.toArray()).toEqual([4, 5]);
  });

  it('needs two samples, skips long gaps and drops points outside the window', () => {
    const tracker = new ThroughputTracker(100, 30 * MIN);
    tracker.record('p', 0, [{ instance: 'a', processed: 0, errors: 0 }], 2 * MIN);
    expect(tracker.points('p')).toEqual([]);
    tracker.record('p', MIN, [{ instance: 'a', processed: 6, errors: 0 }], 2 * MIN);
    expect(tracker.points('p').map((p) => p.perMinute)).toEqual([6]);
    // Gemiste metingen: gat van 10 minuten levert geen punt, wel een nieuwe basis.
    tracker.record('p', 11 * MIN, [{ instance: 'a', processed: 100, errors: 0 }], 2 * MIN);
    expect(tracker.points('p')).toHaveLength(1);
    tracker.record('p', 12 * MIN, [{ instance: 'a', processed: 103, errors: 0 }], 2 * MIN);
    expect(tracker.points('p').map((p) => p.perMinute)).toEqual([6, 3]);
    tracker.record('p', 40 * MIN, [{ instance: 'a', processed: 103, errors: 0 }]);
    expect(tracker.points('p').map((p) => p.t)).toEqual([12 * MIN, 40 * MIN]);
    expect(tracker.sampleCount('p')).toBe(5);
  });

  it('sums instances and keeps the per-instance split', () => {
    const tracker = new ThroughputTracker();
    tracker.record('p', 0, [
      { instance: 'a', processed: 0, errors: 0 },
      { instance: 'b', processed: 10, errors: 0 },
    ]);
    // b herstart (teller terug naar 2), c is nieuw en telt pas vanaf de volgende ronde.
    tracker.record('p', MIN, [
      { instance: 'a', processed: 5, errors: 1 },
      { instance: 'b', processed: 2, errors: 0 },
      { instance: 'c', processed: 99, errors: 0 },
    ]);
    const [point] = tracker.points('p');
    expect(point.perMinute).toBe(7);
    expect(point.errorsPerMinute).toBe(1);
    expect(point.reset).toBe(true);
    expect(point.perInstance).toEqual([
      { instance: 'a', perMinute: 5 },
      { instance: 'b', perMinute: 2 },
    ]);
  });

  it('summarises for assistive technology and draws only with two points', () => {
    const at = (t: number, perMinute: number) => ({
      t,
      perMinute,
      errorsPerMinute: 0,
      perInstance: [],
      reset: false,
    });
    expect(throughputSummary([])).toBe('Throughput: collecting samples');
    expect(throughputSummary([at(0, 0), at(MIN, 12), at(2 * MIN, 4)])).toBe(
      'Throughput last 30 min: 0–12 per minute, now 4',
    );
    expect(sparkPath([at(0, 1)], 96, 24)).toBeNull();
    expect(sparkPath([at(0, 0), at(MIN, 10)], 96, 24)?.x).toBe(96);
  });
});

describe('watching rows', () => {
  const adapter = (memberKey: string, processed: number, state = 'started') =>
    ({
      name: 'A',
      configuration: 'C',
      state,
      messagesProcessed: processed,
      messagesInError: 0,
      instance: { memberId: memberKey, memberKey, memberLabel: memberKey },
    }) as unknown as AggAdapter;

  it('takes counters per instance and a combined state', () => {
    expect(countersOf([adapter('one', 3), adapter('two', 4)])).toEqual([
      { instance: 'one', processed: 3, errors: 0 },
      { instance: 'two', processed: 4, errors: 0 },
    ]);
    expect(combinedState([adapter('one', 1), adapter('two', 1, 'stopped')])).toBe('stopped');
    expect(combinedState([adapter('one', 1), adapter('two', 1, 'error')])).toBe('error');
    expect(combinedState([])).toBeUndefined();
  });

  it('offers Pin and Unpin in the palette only with permission', () => {
    const titles = (permissions: string[]) =>
      buildActions({
        can: (p) => permissions.includes(p),
        adapters: [
          { configuration: 'C', name: 'A' },
          { configuration: 'C', name: 'B' },
        ],
        pins: [pin('B')],
        view: 'simple',
      }).map((entry) => entry.title);
    expect(titles(['getAdapters'])).toEqual(
      expect.arrayContaining(['Pin adapter A', 'Unpin adapter B']),
    );
    expect(titles(['getAdapters'])).not.toContain('Pin adapter B');
    expect(titles([]).some((title) => /pin/i.test(title))).toBe(false);
  });
});
