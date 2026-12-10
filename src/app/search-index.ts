// Zoekindex voor het commandopalet. Puur en zonder Angular, zodat rechten en
// indexering los te testen zijn. Alleen namen en toegestane metadata komen erin.

export interface Destination {
  path: string;
  title: string;
  icon: string;
  permission: string;
  /** Namen uit de bestaande console en andere zoektermen. */
  synonyms: string[];
  /** Specialistische schermen verschijnen onder Geavanceerd, niet in de zijbalk. */
  advanced?: boolean;
}

// Alleen gerouteerde schermen. Een scherm zonder route hoort hier pas bij zodra
// het in app.routes.ts staat; zie docs/werkwijze-zoekbaarheid.md.
export const NAVIGATION: Destination[] = [
  {
    path: '/status',
    title: 'Status',
    icon: '◷',
    permission: 'getAdapters',
    synonyms: ['Adapter Status', 'Adapterstatus', 'Adapters', 'Dashboard', 'Receivers'],
  },
  {
    path: '/logging',
    title: 'Logging',
    icon: '≋',
    permission: 'getLogDirectory',
    synonyms: ['Log Files', 'Logbestanden', 'Logs'],
  },
  {
    path: '/configurations',
    title: 'Configuraties',
    icon: '▤',
    permission: 'getAllConfigurations',
    synonyms: ['Configurations', 'Show Configurations', 'Show configuration', 'Configuratie-XML'],
  },
];

/** Bewust smalle invoer: velden als berichten, properties of payloads bestaan hier niet. */
export interface SearchSource {
  permissions: ReadonlySet<string>;
  environment?: { stage: string; instance: string };
  configurations?: ReadonlyArray<{ name: string }>;
  adapters?: ReadonlyArray<{ configuration: string; name: string; receivers?: string[] }>;
}

export type SearchGroup = "Pagina's" | 'Configuraties' | 'Adapters' | 'Geavanceerd';

export interface SearchEntry {
  id: string;
  group: SearchGroup;
  title: string;
  /** Configuratie- of omgevingscontext die bij het resultaat wordt getoond. */
  context: string;
  url: string;
  icon: string;
  terms: string[];
}

export interface SearchResult extends SearchEntry {
  /** Gevonden synoniem of receiver wanneer de titel zelf niet overeenkomt. */
  matched?: string;
}

export const GROUPS: SearchGroup[] = ["Pagina's", 'Configuraties', 'Adapters', 'Geavanceerd'];

function normalize(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
}

function link(path: string, params: Record<string, string>): string {
  return path + '?' + new URLSearchParams(params).toString();
}

export function buildIndex(source: SearchSource): SearchEntry[] {
  const allowed = (permission: string) => source.permissions.has(permission);
  const environment = source.environment
    ? `${source.environment.instance} · ${source.environment.stage}`
    : '';
  const entries: SearchEntry[] = NAVIGATION.filter((item) => allowed(item.permission)).map(
    (item) => ({
      id: 'page:' + item.path,
      group: item.advanced ? 'Geavanceerd' : "Pagina's",
      title: item.title,
      context: environment,
      url: item.path,
      icon: item.icon,
      terms: [item.title, ...item.synonyms],
    }),
  );
  // Objecten komen uit adapterstatus en volgen daarom hetzelfde recht.
  if (!allowed('getAdapters')) return entries;
  for (const configuration of source.configurations ?? []) {
    entries.push({
      id: 'configuration:' + configuration.name,
      group: 'Configuraties',
      title: configuration.name,
      context: environment ? `Configuratie · ${environment}` : 'Configuratie',
      url: link('/status', { configuration: configuration.name }),
      icon: '▤',
      terms: [configuration.name],
    });
  }
  for (const adapter of source.adapters ?? []) {
    entries.push({
      id: `adapter:${adapter.configuration}/${adapter.name}`,
      group: 'Adapters',
      title: adapter.name,
      context: [adapter.configuration, environment].filter(Boolean).join(' · '),
      url: link('/status', { configuration: adapter.configuration, adapter: adapter.name }),
      icon: '◷',
      terms: [adapter.name, ...(adapter.receivers ?? [])],
    });
  }
  return entries;
}

export function search(index: SearchEntry[], query: string, limit = 8): SearchResult[] {
  const needle = normalize(query);
  const ranked: Array<{ result: SearchResult; score: number }> = [];
  for (const entry of index) {
    if (!needle) {
      if (entry.group === "Pagina's" || entry.group === 'Geavanceerd')
        ranked.push({ result: entry, score: 0 });
      continue;
    }
    let best: { score: number; term: string } | undefined;
    entry.terms.forEach((term, position) => {
      const value = normalize(term);
      const score =
        (value === needle ? 3 : value.startsWith(needle) ? 2 : value.includes(needle) ? 1 : 0) * 2 +
        (position === 0 ? 1 : 0);
      if (score > 1 && (!best || score > best.score)) best = { score, term };
    });
    if (best)
      ranked.push({
        result: { ...entry, matched: best.term === entry.title ? undefined : best.term },
        score: best.score,
      });
  }
  ranked.sort(
    (a, b) =>
      GROUPS.indexOf(a.result.group) - GROUPS.indexOf(b.result.group) ||
      b.score - a.score ||
      a.result.title.localeCompare(b.result.title) ||
      a.result.context.localeCompare(b.result.context),
  );
  // Per groep begrenzen houdt de lijst kort, ook bij honderden adapters.
  const counts = new Map<SearchGroup, number>();
  return ranked
    .map(({ result }) => result)
    .filter((result) => {
      const count = (counts.get(result.group) ?? 0) + 1;
      counts.set(result.group, count);
      return count <= limit;
    });
}
