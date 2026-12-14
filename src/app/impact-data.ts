import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, firstValueFrom, forkJoin, map, of, timeout } from 'rxjs';
import { AdapterStatistics, StatusAdapter } from './aggregate';
import { ClusterService, MEMBER_CONTEXT, POLL_INTERVAL } from './cluster';
import { FrankApi } from './frank-api';
import { isStale } from './impact';
import { SettingsService } from './settings/settings.service';

/** Begrenzing van het aantal statistiek-calls bij herladen: daarboven 'onbekend'. */
export const MAX_STATISTICS = 20;
const READ_TIMEOUT = 5000;

/**
 * Haalt de weinige data op die een impactvoorbeeld nodig heeft: de adapterlijst (alleen vers
 * ophalen als de bekende lijst ouder is dan het verversinterval) en 'in process' uit de
 * adapterstatistieken. Fouten worden null: het voorbeeld zegt dan 'unknown'.
 */
@Injectable({ providedIn: 'root' })
export class ImpactData {
  private readonly http = inject(HttpClient);
  private readonly api = inject(FrankApi);
  private readonly cluster = inject(ClusterService);
  private readonly settings = inject(SettingsService);
  private cache: { at: number; adapters: StatusAdapter[] } | null = null;

  intervalMs(): number {
    return this.settings.value('refresh.interval')() * 1000 || POLL_INTERVAL;
  }

  stale(loadedAt: number | null | undefined): boolean {
    return isStale(loadedAt, Date.now(), this.intervalMs());
  }

  private path(configuration: string, adapter: string): string {
    return (
      this.api.apiRoot +
      'configurations/' +
      encodeURIComponent(configuration) +
      '/adapters/' +
      encodeURIComponent(adapter)
    );
  }

  /** Adapterlijst; vers als de cache ouder is dan het verversinterval. null = niet op te halen. */
  async adapters(): Promise<StatusAdapter[] | null> {
    if (this.cache && !this.stale(this.cache.at)) return this.cache.adapters;
    try {
      const adapters = await firstValueFrom(
        this.http
          .get<Record<string, StatusAdapter>>(this.api.apiRoot + 'adapters', {
            params: { expanded: 'receivers' },
          })
          .pipe(timeout(READ_TIMEOUT)),
      );
      this.cache = { at: Date.now(), adapters: Object.values(adapters ?? {}) };
      return this.cache.adapters;
    } catch {
      return null;
    }
  }

  /** Eén adapter vers ophalen (voor een verouderde statuspagina). */
  async adapter(
    configuration: string,
    name: string,
    memberId?: string,
  ): Promise<StatusAdapter | null> {
    const call = () =>
      this.http.get<StatusAdapter>(this.path(configuration, name), {
        params: { expanded: 'receivers' },
        ...(memberId ? { context: MEMBER_CONTEXT } : {}),
      });
    return this.read(call, memberId);
  }

  private statistics(
    configuration: string,
    name: string,
    memberId?: string,
  ): Observable<number | null> {
    return this.http
      .get<AdapterStatistics>(this.path(configuration, name) + '/statistics', {
        ...(memberId ? { context: MEMBER_CONTEXT } : {}),
      })
      .pipe(
        timeout(READ_TIMEOUT),
        map((stats) => stats?.pipeline?.inProcess ?? null),
        catchError(() => of(null)),
      );
  }

  private async read<T>(call: () => Observable<T>, memberId?: string): Promise<T | null> {
    try {
      if (memberId) {
        try {
          return await this.cluster.forMember(memberId, call);
        } finally {
          void this.cluster.restore();
        }
      }
      return await firstValueFrom(call().pipe(timeout(READ_TIMEOUT)));
    } catch {
      return null;
    }
  }

  /** Berichten in verwerking van één adapter; null = onbekend. */
  inProcess(configuration: string, name: string, memberId?: string): Promise<number | null> {
    return this.read(() => this.statistics(configuration, name, memberId), memberId);
  }

  /** 'In process' per adapter van een configuratie (maximaal MAX_STATISTICS; de rest onbekend). */
  async inProcessAll(
    adapters: ReadonlyArray<{ configuration: string; name: string; state?: string }>,
  ): Promise<Record<string, number | null>> {
    const asked = adapters.filter((a) => a.state !== 'stopped').slice(0, MAX_STATISTICS);
    const result: Record<string, number | null> = {};
    for (const adapter of adapters) if (adapter.state === 'stopped') result[adapter.name] = 0;
    if (!asked.length) return result;
    const values = await firstValueFrom(
      forkJoin(asked.map((a) => this.statistics(a.configuration, a.name))),
    );
    asked.forEach((a, index) => (result[a.name] = values[index]));
    return result;
  }
}
