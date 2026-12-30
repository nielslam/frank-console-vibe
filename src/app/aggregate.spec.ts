import {
  InstanceData,
  adapterTotals,
  errorRate,
  flatten,
  groupReplicas,
  mergeMetric,
  mergeStatistics,
  StatusAdapter,
} from './aggregate';
import { ClusterMember } from './cluster';
import { buildIndex } from './search-index';

const member = (n: number): ClusterMember => ({
  id: `uuid-${n}`,
  name: 'FrankCluster',
  address: `frank-console-vibe-cluster-frank-${n}.bus:5701`,
  type: 'worker',
});
const adapter = (name: string, extra: Partial<StatusAdapter> = {}): StatusAdapter => ({
  configuration: 'Payments',
  name,
  state: 'started',
  started: true,
  configured: true,
  ...extra,
});
const snapshot = (n: number, adapters: StatusAdapter[], reach: InstanceData['reach'] = 'ok') =>
  ({ member: member(n), reach, configurations: [], adapters }) as InstanceData;
const key = (m: ClusterMember) => `host${m.id.slice(-1)}`;

describe('aggregation over instances', () => {
  it('flattens only instances that answered and tags each adapter with its instance', () => {
    const list = flatten(
      [
        snapshot(1, [adapter('Echo')]),
        snapshot(2, [adapter('Echo')]),
        snapshot(3, [adapter('Echo')], 'timeout'),
      ],
      key,
      key,
    );
    expect(list.map((a) => a.instance?.memberKey)).toEqual(['host1', 'host2']);
  });

  it('sums counts across instances', () => {
    const totals = adapterTotals([
      adapter('A', { messagesProcessed: 10, messagesInError: 1, errorStoreMessageCount: 1 }),
      adapter('A', { messagesProcessed: 30, messagesInError: 3, state: 'error' }),
      adapter('B', { state: 'stopped' }),
    ]);
    expect(totals).toEqual({
      adapters: 3,
      started: 1,
      stopped: 1,
      error: 1,
      processed: 40,
      inError: 4,
      errorStore: 1,
    });
  });

  it('groups replicas with n/m running and names instances that lack the adapter', () => {
    const list = flatten(
      [
        snapshot(1, [adapter('Echo'), adapter('Only')]),
        snapshot(2, [adapter('Echo', { state: 'stopped', started: false })]),
      ],
      key,
      key,
    );
    const responding = [1, 2].map((n) => ({
      memberId: `uuid-${n}`,
      memberKey: `host${n}`,
      memberLabel: `host${n}`,
    }));
    const [echo, only] = groupReplicas(list, responding);
    expect([echo.running, echo.total, echo.state]).toEqual([1, 2, 'partial']);
    expect(echo.rows.length).toBe(2);
    expect([only.running, only.total, only.missing, only.state]).toEqual([
      1,
      2,
      ['host2'],
      'partial',
    ]);
    // Een member zonder antwoord telt mee in de noemer en maakt de groep niet groen.
    const [, partial] = groupReplicas(list, responding.slice(0, 1), responding.slice(1));
    expect([partial.running, partial.total, partial.unknown, partial.state]).toEqual([
      1,
      2,
      ['host2'],
      'partial',
    ]);
  });

  it('weights averages by the number of measurements, never averages averages', () => {
    const merged = mergeMetric([
      { count: 1, avg: 100, min: 100, max: 100 },
      { count: 3, avg: 20, min: 10, max: 30 },
      { count: 0, avg: 999, min: 0, max: 999 },
    ]);
    // (1×100 + 3×20) / 4 = 40, niet (100 + 20) / 2 = 60.
    expect(merged).toEqual({ count: 4, avg: 40, min: 10, max: 100 });
    expect(mergeMetric([undefined, { count: 0 }])).toEqual({ count: 0 });
  });

  it('merges adapter statistics: per pipe weighted, hourly and receivers summed', () => {
    const merged = mergeStatistics([
      {
        totalMessageProccessingTime: { count: 2, avg: 10 },
        durationPerPipe: [{ name: 'p', count: 2, avg: 10, min: 5, max: 15 }],
        hourly: [{ time: '10:00', count: 2 }],
        receivers: [{ name: 'r', messagesReceived: 2 }],
        pipeline: { processed: 2, inError: 1, inProcess: 0 },
      },
      {
        totalMessageProccessingTime: { count: 6, avg: 2 },
        durationPerPipe: { p: { count: 6, avg: 2, min: 1, max: 3 } },
        hourly: [{ time: '10:00', count: 6 }],
        receivers: [{ name: 'r', messagesReceived: 6, messagesRejected: 1 }],
        pipeline: { processed: 6, inError: 0, inProcess: 1 },
      },
    ]);
    expect(merged.totalMessageProccessingTime?.avg).toBe(4);
    expect(merged.durationPerPipe).toEqual([{ name: 'p', count: 8, avg: 4, min: 1, max: 15 }]);
    expect(merged.hourly).toEqual([{ time: '10:00', count: 8 }]);
    expect(merged.receivers?.[0]).toEqual({
      name: 'r',
      messagesReceived: 8,
      messagesRejected: 1,
      messagesRetried: 0,
    });
    expect(merged.pipeline).toEqual({ processed: 8, inError: 1, inProcess: 1 });
  });

  it('computes the error rate from summed counts', () => {
    // Instantie A: 1/100, B: 9/10. Gemiddelde van percentages zou 45,5% zijn; gewogen is 9,1%.
    expect(errorRate(110, 10)).toBeCloseTo(10 / 110);
    expect(errorRate(0, 0)).toBeNull();
  });

  it('tags aggregated adapters in the search palette and routes to their instance', () => {
    const index = buildIndex({
      permissions: new Set(['getAdapters', 'browseMessages', 'browseMessage']),
      adapters: [
        {
          configuration: 'Payments',
          name: 'Echo',
          stores: [{ receiver: 'r', state: 'Error' }],
          instance: { key: 'host2', label: 'FrankCluster (host2)' },
        },
      ],
    });
    const entry = index.find((e) => e.id === 'adapter:Payments/Echo@host2')!;
    expect(entry.context).toContain('FrankCluster (host2)');
    expect(entry.url).toContain('member=host2');
    const store = index.find((e) => e.group === 'Message storage')!;
    expect(store.url).toMatch(/\?member=host2$/);
  });
});
