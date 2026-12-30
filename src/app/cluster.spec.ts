import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { UrlTree, DefaultUrlSerializer } from '@angular/router';
import { of } from 'rxjs';
import {
  ClusterMember,
  ClusterService,
  MemberSnapshot,
  MemberUrlSerializer,
  buildMatrix,
  memberFromUrl,
  memberKey,
  memberLabel,
  memberParam,
  resolveMember,
  runningSince,
} from './cluster';
import { buildIndex, search } from './search-index';

const replica = (n: number, extra: Partial<ClusterMember> = {}): ClusterMember => ({
  id: `uuid-${n}`,
  name: 'FrankCluster',
  address: `frank-console-vibe-cluster-frank-${n}.frank-console-vibe-cluster_bus:5701`,
  type: 'worker',
  attributes: { name: `host${n}`, version: '10.3.0' },
  ...extra,
});
const replicas = [replica(1, { selectedMember: true }), replica(2)];

describe('cluster member selection', () => {
  it('keeps duplicate instance names apart by host, with a stable key', () => {
    expect(replicas.map((m) => memberLabel(m, replicas))).toEqual([
      'FrankCluster (frank-console-vibe-cluster-frank-1)',
      'FrankCluster (frank-console-vibe-cluster-frank-2)',
    ]);
    expect(replicas.map((m) => memberKey(m, replicas))).toEqual([
      'frank-console-vibe-cluster-frank-1',
      'frank-console-vibe-cluster-frank-2',
    ]);
  });

  it('uses the name when unique and the UUID as last resort', () => {
    const named = [replica(1, { name: 'FrankA' }), replica(2, { name: 'FrankB' })];
    expect(memberKey(named[1], named)).toBe('FrankB');
    const clash = [
      replica(1),
      replica(2, { address: 'frank-console-vibe-cluster-frank-1.other:5701' }),
    ];
    expect(memberKey(clash[1], clash)).toBe('uuid-2');
  });

  it('resolves a deep link by id, key, address, container name or unique name', () => {
    expect(resolveMember(replicas, 'uuid-2')?.id).toBe('uuid-2');
    expect(resolveMember(replicas, 'frank-console-vibe-cluster-frank-2')?.id).toBe('uuid-2');
    expect(resolveMember(replicas, replicas[1].address)?.id).toBe('uuid-2');
    expect(resolveMember(replicas, 'host2')?.id).toBe('uuid-2');
    // Ambigu: twee members heten FrankCluster.
    expect(resolveMember(replicas, 'FrankCluster')).toBeUndefined();
    expect(resolveMember(replicas, 'missing')).toBeUndefined();
    expect(resolveMember(replicas, null)).toBeUndefined();
  });

  it('reads member from a router url', () => {
    expect(memberFromUrl('/status?configuration=A&member=x')).toBe('x');
    expect(memberFromUrl('/status')).toBeNull();
  });

  it('adds the selected member to every router url unless one is given', () => {
    const serializer = new MemberUrlSerializer();
    const parse = (url: string) => new DefaultUrlSerializer().parse(url);
    memberParam.key = '';
    expect(serializer.serialize(parse('/status'))).toBe('/status');
    memberParam.key = 'frank-console-vibe-cluster-frank-2';
    expect(serializer.serialize(parse('/logging?x=1'))).toBe(
      '/logging?x=1&member=frank-console-vibe-cluster-frank-2',
    );
    expect(serializer.serialize(parse('/status?member=other'))).toBe('/status?member=other');
    expect(serializer.serialize(new UrlTree())).toBe('/?member=frank-console-vibe-cluster-frank-2');
    memberParam.key = '';
  });
});

describe('configuration matrix', () => {
  const snapshot = (member: ClusterMember, extra: Partial<MemberSnapshot>): MemberSnapshot => ({
    member,
    reach: 'ok',
    configurations: [],
    adapters: [],
    ...extra,
  });

  it('aggregates adapters per configuration and instance', () => {
    const rows = buildMatrix([
      snapshot(replicas[0], {
        configurations: [
          { name: 'Payments', state: 'STARTED' },
          { name: 'Orders', state: 'STARTED' },
        ],
        adapters: [
          {
            configuration: 'Payments',
            name: 'A',
            state: 'started',
            messagesProcessed: 10,
            messagesInError: 0,
          },
          {
            configuration: 'Payments',
            name: 'B',
            state: 'stopped',
            messagesProcessed: 5,
            messagesInError: 2,
          },
          { configuration: 'Orders', name: 'C', state: 'error' },
        ],
      }),
      snapshot(replicas[1], {
        configurations: [{ name: 'Payments', state: 'STARTED' }],
        adapters: [
          { configuration: 'Payments', name: 'A', state: 'started', messagesProcessed: 3 },
        ],
      }),
    ]);
    expect(rows.map((r) => r.configuration)).toEqual(['Orders', 'Payments']);
    expect(rows[0].cells.map((c) => c.state)).toEqual(['error', 'missing']);
    expect(rows[1].cells[0]).toMatchObject({
      state: 'warn',
      adapters: 2,
      adaptersInError: 1,
      processed: 15,
      inError: 2,
    });
    expect(rows[1].cells[1]).toMatchObject({ state: 'ok', adapters: 1, processed: 3 });
  });

  it('marks an unreachable instance as unknown, never as not deployed', () => {
    const rows = buildMatrix([
      snapshot(replicas[0], { configurations: [{ name: 'Payments', state: 'STARTED' }] }),
      snapshot(replicas[1], { reach: 'timeout' }),
    ]);
    expect(rows[0].cells.map((c) => c.state)).toEqual(['ok', 'unknown']);
  });

  it('derives running since from the oldest adapter', () => {
    expect(
      runningSince([
        { configuration: 'a', name: 'b', upSince: 20 },
        { configuration: 'a', name: 'c', upSince: 10 },
      ]),
    ).toBe(10);
    expect(runningSince([])).toBeUndefined();
  });
});

describe('ClusterService', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    return { cluster: TestBed.inject(ClusterService), http: TestBed.inject(HttpTestingController) };
  }

  it('keeps single-instance behaviour when the member list is empty or missing', () => {
    const { cluster, http } = setup();
    let done = false;
    cluster.sync(null).subscribe(() => (done = true));
    http.expectOne((r) => r.url.endsWith('cluster/members')).flush([]);
    expect(done).toBe(true);
    expect(cluster.active()).toBe(false);
    cluster.sync(null).subscribe();
    http
      .expectOne((r) => r.url.endsWith('cluster/members'))
      .flush('', { status: 404, statusText: 'Not Found' });
    expect(cluster.active()).toBe(false);
    http.verify();
  });

  it('selects the requested member by posting it as the session target', () => {
    const { cluster, http } = setup();
    let done = false;
    cluster.sync('frank-console-vibe-cluster-frank-2').subscribe(() => (done = true));
    http.expectOne((r) => r.url.endsWith('cluster/members')).flush(replicas);
    const post = http.expectOne((r) => r.method === 'POST');
    expect(post.request.body).toEqual({ id: 'uuid-2' });
    post.flush('', { status: 202, statusText: 'Accepted' });
    expect(done).toBe(true);
    expect(cluster.selected()?.id).toBe('uuid-2');
    expect(memberParam.key).toBe('frank-console-vibe-cluster-frank-2');
    http.verify();
  });

  it('sets the target once per session, then only when the server reports another one', () => {
    const { cluster, http } = setup();
    cluster.sync('frank-console-vibe-cluster-frank-1').subscribe();
    http.expectOne((r) => r.url.endsWith('cluster/members')).flush(replicas);
    // Een nieuwe sessie heeft nog geen echt doel: altijd één keer zetten.
    http.expectOne((r) => r.method === 'POST').flush('');
    cluster.sync(null).subscribe();
    http.expectOne((r) => r.url.endsWith('cluster/members')).flush(replicas);
    http.expectNone((r) => r.method === 'POST');
    expect(cluster.selectedId()).toBe('uuid-1');
  });

  it('reports an unknown member key and falls back to all instances', () => {
    const { cluster, http } = setup();
    cluster.sync('ghost').subscribe();
    http.expectOne((r) => r.url.endsWith('cluster/members')).flush(replicas);
    expect(cluster.unknownKey()).toBe('ghost');
    expect(cluster.aggregated()).toBe(true);
    expect(cluster.selectedId()).toBeNull();
  });

  it('defaults to all instances with more than one worker, without touching the target', () => {
    const { cluster, http } = setup();
    cluster.sync(null).subscribe();
    http.expectOne((r) => r.url.endsWith('cluster/members')).flush(replicas);
    http.expectNone((r) => r.method === 'POST');
    expect(cluster.aggregated()).toBe(true);
    expect(memberParam.key).toBe('all');
    // Een instantie kiezen zoomt in, ?member=all gaat terug.
    cluster.sync('frank-console-vibe-cluster-frank-2').subscribe();
    http.expectOne((r) => r.url.endsWith('cluster/members')).flush(replicas);
    http.expectOne((r) => r.method === 'POST').flush('');
    expect(cluster.aggregated()).toBe(false);
    expect(cluster.selectedId()).toBe('uuid-2');
    cluster.sync('all').subscribe();
    http.expectOne((r) => r.url.endsWith('cluster/members')).flush(replicas);
    expect(cluster.aggregated()).toBe(true);
    memberParam.key = '';
  });

  it('treats ?member=all as the only member when there is just one worker', () => {
    const { cluster, http } = setup();
    cluster.sync('all').subscribe();
    http.expectOne((r) => r.url.endsWith('cluster/members')).flush([replicas[0]]);
    expect(cluster.aggregated()).toBe(false);
    expect(cluster.unknownKey()).toBeNull();
    expect(cluster.selectedId()).toBe('uuid-1');
    memberParam.key = '';
  });

  it('runs member calls serially, each after switching the target', async () => {
    const { cluster, http } = setup();
    const order: string[] = [];
    const first = cluster.forMember('uuid-1', () => {
      order.push('call-1');
      return of(1);
    });
    const second = cluster.forMember('uuid-2', () => {
      order.push('call-2');
      return of(2);
    });
    await Promise.resolve();
    const post1 = http.expectOne((r) => r.method === 'POST');
    expect(post1.request.body).toEqual({ id: 'uuid-1' });
    expect(order).toEqual([]);
    post1.flush('');
    expect(await first).toBe(1);
    await new Promise((r) => setTimeout(r));
    const post2 = http.expectOne((r) => r.method === 'POST');
    expect(post2.request.body).toEqual({ id: 'uuid-2' });
    post2.flush('');
    expect(await second).toBe(2);
    expect(order).toEqual(['call-1', 'call-2']);
  });

  it('can(action, member) follows console-wide roles for now', () => {
    const { cluster } = setup();
    expect(cluster.can('getAdapters', 'uuid-1')).toBe(false);
  });
});

describe('search palette with instances', () => {
  it('finds instances and tags adapters with the instance', () => {
    const index = buildIndex({
      permissions: new Set(['getAdapters']),
      environment: { stage: 'LOC', instance: 'FrankCluster (frank-console-vibe-cluster-frank-2)' },
      adapters: [{ configuration: 'Payments', name: 'Echo' }],
      instances: replicas.map((m) => ({
        key: memberKey(m, replicas),
        label: memberLabel(m, replicas),
        host: m.attributes!.name!,
        address: m.address,
        version: '10.3.0',
      })),
    });
    const found = search(index, 'host2');
    expect(found[0]).toMatchObject({
      group: 'Instances',
      title: 'FrankCluster (frank-console-vibe-cluster-frank-2)',
      url: '/status?member=frank-console-vibe-cluster-frank-2',
    });
    expect(search(index, 'echo')[0].context).toBe(
      'Payments · FrankCluster (frank-console-vibe-cluster-frank-2) · LOC',
    );
  });
});
