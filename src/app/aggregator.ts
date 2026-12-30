import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, forkJoin, map } from 'rxjs';
import {
  AggAdapter,
  Configuration,
  InstanceData,
  InstanceRef,
  StatusAdapter,
  flatten,
} from './aggregate';
import { ClusterMember, ClusterService, MEMBER_CONTEXT, Reachability } from './cluster';
import { FrankApi } from './frank-api';

export interface MemberResult<T> {
  member: ClusterMember;
  reach: Exclude<Reachability, 'loading' | 'gone'>;
  value?: T;
  /** HTTP-status bij een fout (404: bestaat niet op dit member). */
  status?: number;
}

function failure(error: unknown): { reach: 'timeout' | 'error'; status?: number } {
  if ((error as { name?: string })?.name === 'TimeoutError') return { reach: 'timeout' };
  return { reach: 'error', status: (error as HttpErrorResponse)?.status };
}

/**
 * Eén bron voor data van alle members (A7, 'All instances'). Haalt per member serieel op via
 * `ClusterService.forMember` (maximaal MEMBER_TIMEOUT per member), bewaart het resultaat per
 * member en deelt het tussen Instances, Adapter Status, Statistics en het zoekpalet. Een lopende
 * ronde wordt hergebruikt; `maxAge` slaat members over waarvan de data nog vers is.
 */
@Injectable({ providedIn: 'root' })
export class Aggregator {
  private readonly cluster = inject(ClusterService);
  private readonly http = inject(HttpClient);
  private readonly api = inject(FrankApi);
  private readonly data = signal<Record<string, InstanceData>>({});
  private running?: Promise<void>;
  readonly busy = signal(false);
  /** Einde van de laatste volledige ronde. */
  readonly completedAt = signal<number | null>(null);

  /** Huidige members plus vertrokken members ('Left the cluster'), in vaste volgorde. */
  readonly snapshots = computed(() =>
    [...this.cluster.members(), ...this.cluster.departed()].map((member): InstanceData => {
      const known = this.data()[member.id];
      if (this.cluster.departed().includes(member))
        return { ...(known ?? { configurations: [], adapters: [] }), member, reach: 'gone' };
      return (
        known ?? {
          member,
          reach: this.cluster.reach()[member.id]?.reach ?? 'loading',
          configurations: [],
          adapters: [],
        }
      );
    }),
  );
  /** Members die in de laatste ronde antwoordden. */
  readonly responding = computed<InstanceRef[]>(() =>
    this.snapshots()
      .filter((s) => s.reach === 'ok')
      .map((s) => this.ref(s.member)),
  );
  /** Members zonder actuele data (timeout of fout); voor de banner 'Partial data'. */
  readonly missing = computed(() =>
    this.snapshots().filter((s) => s.reach === 'timeout' || s.reach === 'error'),
  );
  readonly adapters = computed<AggAdapter[]>(() =>
    flatten(
      this.snapshots(),
      (m) => this.cluster.key(m),
      (m) => this.cluster.label(m),
    ),
  );
  /** Unie van configuratienamen over de members die antwoordden. */
  readonly configurations = computed<Configuration[]>(() => {
    const seen = new Map<string, Configuration>();
    for (const snapshot of this.snapshots())
      if (snapshot.reach === 'ok')
        for (const config of snapshot.configurations)
          if (!seen.has(config.name)) seen.set(config.name, config);
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  });

  ref(member: ClusterMember): InstanceRef {
    return {
      memberId: member.id,
      memberKey: this.cluster.key(member),
      memberLabel: this.cluster.label(member),
    };
  }

  /**
   * Ververst alle members serieel. Een lopende ronde wordt gedeeld (geen dubbele calls tussen
   * schermen); met `maxAge` worden members met verse data overgeslagen.
   */
  refresh(maxAge = 0): Promise<void> {
    if (this.running) return this.running;
    const now = Date.now();
    const due = this.cluster.members().filter((member) => {
      const known = this.data()[member.id];
      return (
        this.stale.has(member.id) ||
        !(known?.reach === 'ok' && known.fetchedAt && now - known.fetchedAt < maxAge)
      );
    });
    if (!due.length) return Promise.resolve();
    this.busy.set(true);
    this.running = (async () => {
      for (const member of due) await this.fetch(member);
      await this.cluster.restore();
    })().finally(() => {
      this.running = undefined;
      this.busy.set(false);
      this.completedAt.set(Date.now());
    });
    return this.running;
  }

  /** Bij uitloggen/inloggen: geen data van een vorige sessie tonen of hergebruiken. */
  reset(): void {
    this.data.set({});
    this.stale.clear();
    this.completedAt.set(null);
  }

  /** Na een actie op één member: de volgende ronde haalt dat member zeker opnieuw op. */
  invalidate(memberId: string): void {
    this.stale.add(memberId);
  }
  private readonly stale = new Set<string>();

  /** Willekeurige call op elk member (niet gecachet), bijvoorbeeld statistieken van één adapter. */
  async each<T>(
    call: () => Observable<T>,
    members: readonly ClusterMember[] = this.cluster.members(),
  ): Promise<Array<MemberResult<T>>> {
    const results: Array<MemberResult<T>> = [];
    for (const member of members) {
      try {
        const value = await this.cluster.forMember(member.id, call);
        results.push({ member, reach: 'ok', value });
      } catch (error) {
        results.push({ member, ...failure(error) });
      }
    }
    await this.cluster.restore();
    return results;
  }

  private async fetch(member: ClusterMember): Promise<void> {
    const previous = this.data()[member.id];
    try {
      const result = await this.cluster.forMember(member.id, () =>
        forkJoin({
          configurations: this.http.get<Configuration[]>(
            this.api.apiRoot + 'server/configurations',
            {
              context: MEMBER_CONTEXT,
            },
          ),
          adapters: this.http
            .get<Record<string, StatusAdapter>>(this.api.apiRoot + 'adapters', {
              params: { expanded: 'all' },
              context: MEMBER_CONTEXT,
            })
            .pipe(map((all) => Object.values(all ?? {}))),
        }),
      );
      const at = Date.now();
      this.stale.delete(member.id);
      this.cluster.mark(member.id, 'ok', at);
      this.store({
        member,
        reach: 'ok',
        fetchedAt: at,
        configurations: (result.configurations ?? []).map(({ name, state, type }) => ({
          name,
          state,
          type,
        })),
        adapters: result.adapters,
      });
    } catch (error) {
      const { reach } = failure(error);
      this.cluster.mark(member.id, reach);
      // Oude data blijft niet staan als actueel: alleen de tijd van de laatste geslaagde ophaling.
      this.store({
        member,
        reach,
        fetchedAt: previous?.fetchedAt,
        configurations: [],
        adapters: [],
      });
    }
  }

  private store(snapshot: InstanceData): void {
    this.data.update((all) => ({ ...all, [snapshot.member.id]: snapshot }));
  }
}
