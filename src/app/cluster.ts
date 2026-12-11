import { HttpClient, HttpContext, HttpContextToken, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { DefaultUrlSerializer, UrlTree } from '@angular/router';
import { Observable, catchError, from, map, of, switchMap, tap, timeout } from 'rxjs';
import { FrankApi } from './frank-api';
import { SettingsService } from './settings/settings.service';

// Clusterselectie (A7). Een losse Frank!Console (HazelcastOutboundGateway) praat met meerdere
// Frank!Framework-instanties (workers). Frank 10.3.0 bewaart het doel-member per HTTP-sessie;
// zie docs/console-parity.md en het onderzoek naar scenario A+ (MemberClient).

export interface ClusterMember {
  id: string;
  /** `instance.name`; niet uniek, bijvoorbeeld bij replica's. */
  name: string;
  address: string;
  type: string;
  localMember?: boolean;
  selectedMember?: boolean;
  attributes?: { name?: string; application?: string; version?: string };
}

export type Reachability = 'loading' | 'ok' | 'timeout' | 'error' | 'gone';

/** Eén woordenlijst voor bereikbaarheid: overzicht, badge en wisselaar. */
export const REACH_TEXT: Record<string, string> = {
  loading: 'Loading…',
  ok: 'Reachable',
  timeout: 'Timed out',
  error: 'Not reachable',
  gone: 'Left the cluster',
};

/** Tijd per member; een trage instantie blokkeert de andere niet langer dan dit. */
export const MEMBER_TIMEOUT = 8000;
/** Overzicht en ledenlijst verversen elke 30 seconden. */
export const POLL_INTERVAL = 30000;

/** Hostdeel van het Hazelcast-adres: `frank-cluster-frank-1.frank-cluster_bus:5701` → `frank-cluster-frank-1`. */
export function memberHost(member: Pick<ClusterMember, 'address'>): string {
  return member.address.replace(/:\d+$/, '').split('.')[0] || member.address;
}

function unique<T>(items: readonly T[], value: T): boolean {
  return items.filter((item) => item === value).length === 1;
}

/**
 * Stabiele sleutel voor `?member=`: de naam als die uniek is, anders de host uit het adres,
 * anders het UUID. Het UUID verandert bij elke herstart, de host meestal niet.
 */
export function memberKey(member: ClusterMember, members: readonly ClusterMember[]): string {
  if (
    unique(
      members.map((m) => m.name),
      member.name,
    )
  )
    return member.name;
  const host = memberHost(member);
  if (unique(members.map(memberHost), host)) return host;
  return member.id;
}

/** Naam voor mensen; dubbele namen krijgen de host erbij. */
export function memberLabel(member: ClusterMember, members: readonly ClusterMember[]): string {
  if (
    unique(
      members.map((m) => m.name),
      member.name,
    )
  )
    return member.name;
  return `${member.name} (${memberHost(member)})`;
}

/** Zoekt een member op UUID, sleutel, adres, containernaam of (unieke) instantienaam. */
export function resolveMember(
  members: readonly ClusterMember[],
  key: string | null | undefined,
): ClusterMember | undefined {
  if (!key) return undefined;
  return (
    members.find((m) => m.id === key) ??
    members.find((m) => memberKey(m, members) === key) ??
    members.find((m) => m.address === key || memberHost(m) === key) ??
    members.find((m) => m.attributes?.name === key) ??
    (unique(
      members.map((m) => m.name),
      key,
    )
      ? members.find((m) => m.name === key)
      : undefined)
  );
}

export interface MemberAdapter {
  configuration: string;
  name: string;
  state?: string;
  upSince?: number;
  messagesProcessed?: number;
  messagesInError?: number;
}

/** Wat het overzicht per member ophaalt. */
export interface MemberSnapshot {
  member: ClusterMember;
  reach: Reachability;
  /** Tijd van de laatste geslaagde ophaling. */
  fetchedAt?: number;
  configurations: Array<{ name: string; state?: string }>;
  adapters: MemberAdapter[];
}

export type CellState = 'ok' | 'warn' | 'error' | 'stopped' | 'missing' | 'unknown';

export interface MatrixCell {
  memberId: string;
  state: CellState;
  adapters: number;
  adaptersInError: number;
  processed: number;
  inError: number;
}

export interface MatrixRow {
  configuration: string;
  cells: MatrixCell[];
}

/**
 * Matrix configuraties × instanties. Members zonder data (timeout, fout) krijgen 'unknown',
 * zodat ontbrekende data nooit als "geen configuratie" telt.
 */
export function buildMatrix(snapshots: readonly MemberSnapshot[]): MatrixRow[] {
  const names = new Set<string>();
  for (const snapshot of snapshots) {
    if (snapshot.reach !== 'ok') continue;
    snapshot.configurations.forEach((c) => names.add(c.name));
    snapshot.adapters.forEach((a) => names.add(a.configuration));
  }
  return [...names]
    .sort((a, b) => a.localeCompare(b))
    .map((configuration) => ({
      configuration,
      cells: snapshots.map((snapshot): MatrixCell => {
        const empty = {
          memberId: snapshot.member.id,
          adapters: 0,
          adaptersInError: 0,
          processed: 0,
          inError: 0,
        };
        if (snapshot.reach !== 'ok') return { ...empty, state: 'unknown' };
        const config = snapshot.configurations.find((c) => c.name === configuration);
        const adapters = snapshot.adapters.filter((a) => a.configuration === configuration);
        if (!config && !adapters.length) return { ...empty, state: 'missing' };
        const adaptersInError = adapters.filter((a) => a.state !== 'started').length;
        const inError = adapters.reduce((sum, a) => sum + (a.messagesInError ?? 0), 0);
        const configState = (config?.state ?? '').toUpperCase();
        const state: CellState =
          adapters.some((a) => a.state === 'error') || /ERROR/.test(configState)
            ? 'error'
            : configState && configState !== 'STARTED'
              ? 'stopped'
              : adaptersInError || inError
                ? 'warn'
                : 'ok';
        return {
          memberId: snapshot.member.id,
          state,
          adapters: adapters.length,
          adaptersInError,
          processed: adapters.reduce((sum, a) => sum + (a.messagesProcessed ?? 0), 0),
          inError,
        };
      }),
    }));
}

/** Oudste adapterstart: de 10.3.0-console geeft geen uptime per member terug. */
export function runningSince(adapters: readonly MemberAdapter[]): number | undefined {
  const times = adapters.map((a) => a.upSince ?? 0).filter((t) => t > 0);
  return times.length ? Math.min(...times) : undefined;
}

/** `?member=all`: alle instanties samen (standaard bij meer dan één worker). */
export const ALL_MEMBERS = 'all';

/** Houdt de gekozen sleutel bij voor de URL-serializer (buiten Angular DI bereikbaar). */
export const memberParam = { key: '' };

/**
 * Elke router-URL draagt `?member=` zodra een cluster actief is: routerLinks, navigaties en
 * deeplinks houden zo de gekozen instantie vast. Een expliciete `member` wint altijd.
 */
export class MemberUrlSerializer extends DefaultUrlSerializer {
  override serialize(tree: UrlTree): string {
    if (!memberParam.key || 'member' in tree.queryParams) return super.serialize(tree);
    return super.serialize(
      new UrlTree(tree.root, { ...tree.queryParams, member: memberParam.key }, tree.fragment),
    );
  }
}

/** `member` uit een router-URL zoals `/status?configuration=x&member=y`. */
export function memberFromUrl(url: string): string | null {
  const query = url.split('#')[0].split('?')[1];
  return query ? new URLSearchParams(query).get('member') : null;
}

/** Markeert een call die al via forMember op een bepaald member loopt; de interceptor laat hem met rust. */
export const MEMBER_CALL = new HttpContextToken<boolean>(() => false);
const memberCall = () => new HttpContext().set(MEMBER_CALL, true);
/** Context voor calls die al via forMember lopen (overzicht, aggregatie, acties per rij). */
export const MEMBER_CONTEXT = memberCall();

/**
 * Bindt gewone schermcalls aan het gekozen member. Het sessiedoel wordt gedeeld door alle tabs;
 * een andere tab (of het overzicht) kan het verzetten. Daarom: elke wijziging (niet-GET) zet het
 * doel vlak ervoor opnieuw, en een GET doet dat zodra het doel mogelijk verzet is.
 */
export const memberInterceptor: HttpInterceptorFn = (req, next) => {
  const cluster = inject(ClusterService);
  const api = inject(FrankApi);
  if (
    req.context.get(MEMBER_CALL) ||
    !cluster.selectedId() ||
    !req.url.startsWith(api.apiRoot) ||
    req.url.startsWith(api.apiRoot + 'cluster/members')
  )
    return next(req);
  return from(cluster.ensureTarget(req.method !== 'GET')).pipe(switchMap(() => next(req)));
};

@Injectable({ providedIn: 'root' })
export class ClusterService {
  private readonly http = inject(HttpClient);
  private readonly api = inject(FrankApi);
  private readonly settings = inject(SettingsService);
  readonly members = signal<ClusterMember[]>([]);
  readonly selectedId = signal<string | null>(null);
  /** `?member=` die niet (meer) bestaat; de shell meldt dit en valt terug op een ander member. */
  readonly unknownKey = signal<string | null>(null);
  /** Laatste bereikbaarheid per member, bijgewerkt door het overzicht. */
  readonly reach = signal<Record<string, { reach: Reachability; at?: number }>>({});
  readonly active = computed(() => this.members().length > 0);
  /** Alle instanties samen: geen gekozen member, schermen aggregeren of vragen om een instantie. */
  readonly aggregated = signal(false);
  readonly selected = computed(() => this.members().find((m) => m.id === this.selectedId()));
  /** Het sessiedoel is onbekend (nieuwe sessie) of gewisseld (overzicht); de volgende sync zet het. */
  private dirty = true;
  private queue: Promise<unknown> = Promise.resolve();
  /** Sleutel van het gekozen member dat de cluster verliet; de shell kiest dan een ander. */
  readonly lost = signal<string | null>(null);
  /** Members die de cluster verlieten, voor 'Left the cluster' op het overzicht. */
  readonly departed = signal<ClusterMember[]>([]);
  /** Andere tabs delen de sessie; een doelwissel daar maakt het doel hier onzeker. */
  private readonly channel =
    typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('frank-cluster-target');

  constructor() {
    if (this.channel)
      this.channel.onmessage = (event: MessageEvent<string>) => {
        if (event.data !== this.selectedId()) this.dirty = true;
      };
  }

  key(member: ClusterMember): string {
    return memberKey(member, this.members());
  }

  label(member: ClusterMember | undefined): string {
    return member ? memberLabel(member, this.members()) : '';
  }

  /**
   * Haalt de workers op en zet het sessiedoel op het gevraagde member. Een lege lijst of een
   * fout (zoals 404 op een console met LocalGateway) betekent: één instantie, gedrag ongewijzigd.
   */
  sync(requested: string | null): Observable<void> {
    return this.http
      .get<ClusterMember[]>(this.api.apiRoot + 'cluster/members', { params: { type: 'worker' } })
      .pipe(
        timeout(MEMBER_TIMEOUT),
        catchError(() => of([] as ClusterMember[])),
        switchMap((list) => {
          const members = Array.isArray(list) ? list.filter((m) => m.type !== 'controller') : [];
          this.members.set(members);
          this.departed.update((gone) => gone.filter((g) => !members.some((m) => m.id === g.id)));
          if (!members.length) {
            this.selectedId.set(null);
            this.aggregated.set(false);
            memberParam.key = '';
            return of(undefined);
          }
          const wanted = resolveMember(members, requested);
          this.unknownKey.set(
            requested && requested !== ALL_MEMBERS && !wanted ? requested : this.lost(),
          );
          this.lost.set(null);
          const current = members.find((m) => m.id === this.selectedId());
          // Meer dan één worker: zonder (geldige) keuze toont de console alle instanties samen.
          if (
            members.length > 1 &&
            (requested === ALL_MEMBERS ||
              (!wanted &&
                ((!current && this.settings.value('cluster.defaultInstance')() === 'all') ||
                  this.aggregated())))
          ) {
            this.aggregated.set(true);
            this.selectedId.set(null);
            memberParam.key = ALL_MEMBERS;
            return of(undefined);
          }
          this.aggregated.set(false);
          const target = wanted ?? current ?? members.find((m) => m.selectedMember) ?? members[0];
          this.selectedId.set(target.id);
          memberParam.key = memberKey(target, members);
          if (target.selectedMember && !this.dirty) return of(undefined);
          return this.target(target.id).pipe(
            tap(() => (this.dirty = false)),
            catchError(() => of(undefined)),
          );
        }),
      );
  }

  /** Ververst alleen de ledenlijst (polling), zonder het sessiedoel te raken. */
  refreshMembers(): Observable<ClusterMember[]> {
    return this.http
      .get<ClusterMember[]>(this.api.apiRoot + 'cluster/members', { params: { type: 'worker' } })
      .pipe(
        timeout(MEMBER_TIMEOUT),
        map((list) => (Array.isArray(list) ? list.filter((m) => m.type !== 'controller') : [])),
        tap((members) => {
          const gone = this.members().filter((m) => !members.some((n) => n.id === m.id));
          if (!members.length) return;
          this.members.set(members);
          for (const member of gone) this.mark(member.id, 'gone');
          this.departed.update((old) => [
            ...old.filter((o) => !members.some((m) => m.id === o.id)),
            ...gone.filter((g) => !old.some((o) => o.id === g.id)),
          ]);
          const selected = gone.find((m) => m.id === this.selectedId());
          if (selected) {
            this.lost.set(memberKey(selected, [...members, selected]));
            this.selectedId.set(null);
            this.dirty = true;
          }
        }),
        catchError(() => of(this.members())),
      );
  }

  mark(id: string, reach: Reachability, at?: number): void {
    this.reach.update((all) => ({ ...all, [id]: { reach, at: at ?? all[id]?.at } }));
  }

  /** POST zoals de upstream-console; Angular stuurt de XSRF-TOKEN-cookie mee als X-XSRF-TOKEN. */
  private target(id: string): Observable<void> {
    return this.http
      .post(
        this.api.apiRoot + 'cluster/members',
        { id },
        { responseType: 'text', context: memberCall() },
      )
      .pipe(
        map(() => undefined),
        tap(() => this.channel?.postMessage(id)),
      );
  }

  /**
   * MemberClient: voert een call uit tegen precies één member. In 10.3.0 kan dat alleen via
   * het sessiedoel, dus calls lopen serieel in een rij. Zodra upstream een doel per request
   * ondersteunt, wordt dit een parameter en veranderen de schermen niet.
   */
  forMember<T>(memberId: string, call: () => Observable<T>): Promise<T> {
    const run = () =>
      new Promise<T>((resolve, reject) => {
        if (memberId !== this.selectedId()) this.dirty = true;
        this.target(memberId)
          .pipe(switchMap(call), timeout(MEMBER_TIMEOUT))
          .subscribe({ next: resolve, error: reject });
      });
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Zet het sessiedoel terug op het gekozen member, na een rondgang langs alle members. */
  restore(): Promise<void> {
    return this.ensureTarget(false);
  }

  /**
   * Zorgt dat het sessiedoel het gekozen member is, in dezelfde rij als forMember. Mislukt het
   * zetten, dan blijft het doel 'dirty' en probeert de volgende call het opnieuw.
   */
  ensureTarget(force: boolean): Promise<void> {
    const id = this.selectedId();
    if (!id || (!force && !this.dirty)) return Promise.resolve();
    const run = () =>
      new Promise<void>((resolve) => {
        if (!force && !this.dirty) return resolve();
        this.target(id).subscribe({
          next: () => {
            if (id === this.selectedId()) this.dirty = false;
            resolve();
          },
          error: () => resolve(),
        });
      });
    const next = this.queue.then(run, run);
    this.queue = next;
    return next;
  }

  /**
   * Haakje voor rechten per instantie. Nu gelden de rollen voor de hele console; zodra Frank
   * rechten per member kent, vult deze functie dat in en hoeven de schermen niet te veranderen.
   */
  can(action: string, memberId?: string | null): boolean {
    void memberId;
    return this.api.permissions().has(action);
  }
}
