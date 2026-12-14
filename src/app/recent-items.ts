import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { ALL_MEMBERS, memberFromUrl } from './cluster';
import { StorageSource, storePath, storeTitle } from './message-store';
import { NAVIGATION, permitted } from './search-index';
import { SettingsService } from './settings/settings.service';

// Recent bezochte objecten en pagina's voor het zoekpalet. Opgeslagen worden alleen de route
// (pad plus enkele bekende parameters), de instantiesleutel en een tijd. Titels en rechten worden
// bij het lezen opnieuw uit de route afgeleid: wat in de opslag staat, wordt nooit vertrouwd.

export type RecentKind =
  'adapter' | 'configuration' | 'statistics' | 'store' | 'log' | 'test' | 'page';

/** Wat in localStorage staat. Nooit berichten, payloads, bericht-id's of zoektermen. */
export interface StoredVisit {
  url: string;
  /** `?member=`-sleutel of `all`; ontbreekt zonder cluster. */
  member?: string;
  time: number;
}

export interface RecentVisit extends StoredVisit {
  kind: RecentKind;
  title: string;
  context: string;
  icon: string;
  /** Rechten opnieuw beoordeeld bij elke weergave. */
  allowed(permissions: ReadonlySet<string>): boolean;
}

export const RECENT_ITEMS_KEY = 'frank-console:recent-items';
export const RECENT_ITEMS_LIMIT = 8;

const all =
  (...names: string[]) =>
  (permissions: ReadonlySet<string>) =>
    names.every((name) => permissions.has(name));

function link(path: string, params: Record<string, string>): string {
  return path + '?' + new URLSearchParams(params).toString();
}

/**
 * Leidt uit een router-URL af wat er bezocht werd, of null als het geen herkenbaar object of
 * pagina is. Alleen benoemde parameters blijven over; `messageId`, `q` en dergelijke vallen weg.
 */
export function describeVisit(url: string): Omit<RecentVisit, 'time'> | null {
  if (typeof url !== 'string' || !url.startsWith('/')) return null;
  const [pathPart, query = ''] = url.split('#')[0].split('?');
  const params = new URLSearchParams(query);
  const rawMember = memberFromUrl(url);
  const member = rawMember ? rawMember : undefined;
  let segments: string[];
  try {
    segments = pathPart.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
  const path = '/' + segments.join('/');
  const configuration = params.get('configuration') ?? '';
  const adapter = params.get('adapter') ?? '';
  const base = { member };

  if (path === '/status' && configuration && adapter)
    return {
      ...base,
      kind: 'adapter',
      title: adapter,
      context: `Adapter · ${configuration}`,
      icon: '◷',
      url: link('/status', { configuration, adapter }),
      allowed: all('getAdapters'),
    };
  if (path === '/status' && configuration)
    return {
      ...base,
      kind: 'configuration',
      title: configuration,
      context: 'Configuration',
      icon: '▤',
      url: link('/status', { configuration }),
      allowed: all('getAdapters'),
    };
  if (path === '/test-pipeline' && configuration && adapter)
    return {
      ...base,
      kind: 'test',
      title: `Test a PipeLine · ${adapter}`,
      context: configuration,
      icon: '⚗',
      url: link('/test-pipeline', { configuration, adapter }),
      allowed: all('testPipeLine'),
    };
  if (segments[0] === 'configurations' && segments[1] === 'manage' && segments.length === 3)
    return {
      ...base,
      kind: 'configuration',
      title: `Versions · ${segments[2]}`,
      context: 'Configuration versions',
      icon: '▤',
      url: '/configurations/manage/' + encodeURIComponent(segments[2]),
      allowed: all('getConfigurationDetailsByName'),
    };
  if (path === '/configurations' && params.get('name')) {
    const name = params.get('name')!;
    return {
      ...base,
      kind: 'configuration',
      title: name,
      context: 'Show Configuration',
      icon: '▤',
      url: link('/configurations', { name }),
      allowed: all('getConfigurationXML'),
    };
  }
  if (segments.length === 4 && segments[1] === 'adapter' && segments[3] === 'statistics')
    return {
      ...base,
      kind: 'statistics',
      title: `${segments[2]} · statistics`,
      context: segments[0],
      icon: '▥',
      url: `/${encodeURIComponent(segments[0])}/adapter/${encodeURIComponent(segments[2])}/statistics`,
      allowed: all('getAdapterStatistics'),
    };
  if (
    segments[1] === 'adapters' &&
    segments.length >= 7 &&
    segments[5] === 'stores' &&
    (segments.length === 7 || (segments.length === 9 && segments[7] === 'messages'))
  ) {
    // Een bericht telt als bezoek aan de opslag; het bericht-id wordt niet bewaard.
    const [conf, , adapterName, rawSource, sourceName, , processState] = segments;
    if (rawSource !== 'receivers' && rawSource !== 'pipes') return null;
    const source: StorageSource = rawSource;
    return {
      ...base,
      kind: 'store',
      title: `${storeTitle({ source, processState })} · ${sourceName}`,
      context: `${adapterName} · ${conf}`,
      icon: '▣',
      url: storePath({
        configuration: conf,
        adapter: adapterName,
        source,
        sourceName,
        processState,
      }),
      allowed: all('browseMessages', 'browseMessage'),
    };
  }
  if (segments[0] === 'logging' && segments.length === 3 && segments[1] !== 'settings')
    return {
      ...base,
      kind: 'log',
      title: segments[2],
      context: 'Log file',
      icon: '≋',
      url: '/logging/' + segments.slice(1).map(encodeURIComponent).join('/'),
      allowed: all('getLogDirectory'),
    };
  const page = NAVIGATION.find((item) => item.path === path);
  if (page && !query.replace(/(^|&)member=[^&]*/g, ''))
    return {
      ...base,
      kind: page.path === '/statistics' ? 'statistics' : 'page',
      title: page.title,
      context: 'Page',
      icon: page.icon,
      url: page.path,
      allowed: (permissions) => permitted(page, permissions),
    };
  if (page)
    // Pagina met filters of zoektermen: alleen de pagina zelf onthouden.
    return describeVisit(page.path + (member ? '?member=' + encodeURIComponent(member) : ''));
  return null;
}

/** Nieuwste eerst, uniek op route plus instantie, hoogstens acht. */
export function rememberVisit(list: readonly StoredVisit[], visit: StoredVisit): StoredVisit[] {
  const clean: StoredVisit = { url: visit.url, time: visit.time };
  if (visit.member) clean.member = visit.member;
  return [
    clean,
    ...list.filter((item) => item.url !== clean.url || item.member !== clean.member),
  ].slice(0, RECENT_ITEMS_LIMIT);
}

/** Leest opgeslagen bezoeken terug; alleen routes die nog herkenbaar zijn blijven over. */
export function parseVisits(value: string | null): StoredVisit[] {
  if (!value) return [];
  try {
    const data: unknown = JSON.parse(value);
    if (!Array.isArray(data)) return [];
    return data
      .filter(
        (item): item is StoredVisit =>
          !!item &&
          typeof item.url === 'string' &&
          typeof item.time === 'number' &&
          (item.member === undefined || typeof item.member === 'string') &&
          describeVisit(item.url) !== null,
      )
      .map(({ url, member, time }) => (member ? { url, member, time } : { url, time }))
      .slice(0, RECENT_ITEMS_LIMIT);
  } catch {
    return [];
  }
}

export interface RecentEntry {
  title: string;
  context: string;
  url: string;
  icon: string;
  /** Reden waarom het item niet te openen is (grijs), of leeg. */
  disabled?: string;
}

/**
 * Bezoeken voor het palet: zonder recht valt een item weg; een instantie die de cluster
 * verliet blijft grijs zichtbaar. In clustermodus noemt de context de instantie.
 */
export function recentEntries(
  visits: readonly StoredVisit[],
  permissions: ReadonlySet<string>,
  instances: ReadonlyArray<{ key: string; label: string }>,
): RecentEntry[] {
  const entries: RecentEntry[] = [];
  for (const visit of visits) {
    const described = describeVisit(visit.url);
    if (!described || !described.allowed(permissions)) continue;
    let where = '';
    let disabled: string | undefined;
    let url = described.url;
    if (instances.length && visit.member) {
      if (visit.member === ALL_MEMBERS) where = 'All instances';
      else {
        const instance = instances.find((candidate) => candidate.key === visit.member);
        where = instance?.label ?? visit.member;
        if (!instance) disabled = 'Instance no longer available';
      }
      url += (url.includes('?') ? '&' : '?') + new URLSearchParams({ member: visit.member });
    }
    entries.push({
      title: described.title,
      context: [described.context, where, disabled].filter(Boolean).join(' · '),
      url,
      icon: described.icon,
      disabled,
    });
  }
  return entries;
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Recent bezochte items per viewer (gebruikersnaam) in localStorage. Werkt ook zonder opslag
 * (privévenster, geblokkeerd): dan alleen voor deze sessie. Uit te zetten in Console Settings.
 */
@Injectable({ providedIn: 'root' })
export class RecentItems {
  private readonly settings = inject(SettingsService);
  private readonly storage: Storage | null = RecentItems.openStorage();
  private viewer = '';
  readonly enabled = this.settings.value('navigation.rememberRecent');
  private readonly stored = signal<StoredVisit[]>([]);
  readonly visits = computed(() => (this.enabled() ? this.stored() : []));

  constructor() {
    // Uitzetten wist wat er al bewaard was.
    effect(() => {
      if (!this.enabled()) this.clear();
    });
  }

  private static openStorage(): Storage | null {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }

  private get key(): string {
    return RECENT_ITEMS_KEY + ':' + encodeURIComponent(this.viewer || 'anonymous');
  }

  /** Kiest de viewer (na het laden van de shell) en leest diens lijst. */
  use(viewer: string): void {
    if (viewer === this.viewer && this.stored().length) return;
    this.viewer = viewer;
    try {
      this.stored.set(parseVisits(this.storage?.getItem(this.key) ?? null));
    } catch {
      this.stored.set([]);
    }
  }

  record(url: string, time = Date.now()): void {
    if (!this.enabled()) return;
    const described = describeVisit(url);
    if (!described) return;
    this.stored.set(
      rememberVisit(this.stored(), { url: described.url, member: described.member, time }),
    );
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.stored()));
    } catch {
      // Opslag vol of geblokkeerd: de lijst blijft voor deze sessie bestaan.
    }
  }

  clear(): void {
    this.stored.set([]);
    try {
      this.storage?.removeItem(this.key);
    } catch {
      // idem
    }
  }
}
