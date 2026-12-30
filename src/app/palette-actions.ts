import type { Confirmation } from './confirm-dialog';
import { storePath } from './message-store';
import type { SearchEntry } from './search-index';
import { type Pin, samePin } from './watchlist';

// Acties in het zoekpalet. Puur en zonder Angular: welke acties er zijn volgt uit dezelfde rechten
// als de knoppen op de schermen. Muterende acties lopen altijd via de bevestigingsdialoog.

export type PaletteAction =
  | {
      kind: 'adapter';
      verb: 'start' | 'stop';
      configuration: string;
      adapter: string;
      /** All instances: het member van de rij; anders het gekozen member. */
      instance?: { key: string; label: string; memberId: string };
    }
  | { kind: 'reload'; configuration: string }
  | { kind: 'pin'; pin: Pin; on: boolean }
  | { kind: 'navigate'; url: string }
  | { kind: 'refresh' }
  | { kind: 'view'; to: 'simple' | 'advanced' }
  | { kind: 'instance'; key: string; label: string };

/** Acties die iets in Frank veranderen; die openen eerst de bevestiging. */
export function mutating(action: PaletteAction): boolean {
  return action.kind === 'adapter' || action.kind === 'reload';
}

export interface ActionSource {
  /** Rechtencontrole, per instantie waar dat kan (ClusterService.can). */
  can(permission: string, memberId?: string): boolean;
  environment?: string;
  adapters?: ReadonlyArray<{
    configuration: string;
    name: string;
    /** 'started', 'stopped', …; onbekend: zowel Start als Stop. */
    state?: string;
    /** Receiver met een foutopslag, indien aanwezig. */
    errorReceiver?: string;
    instance?: { key: string; label: string; memberId: string };
  }>;
  configurations?: ReadonlyArray<{ name: string }>;
  /** All instances: configuraties herladen kan dan niet gericht; die actie vervalt. */
  aggregated?: boolean;
  view: 'simple' | 'advanced';
  /** Clusterleden; leeg zonder cluster. */
  instances?: ReadonlyArray<{ key: string; label: string }>;
  /** Huidige keuze: een membersleutel, 'all' of leeg. */
  current?: string;
  /** Vastgepinde adapters (volglijst). */
  pins?: readonly Pin[];
}

/** Pin/Unpin per adapter: in All instances één pin 'all' per adapter, anders per instantie. */
function pinActions(source: ActionSource): SearchEntry[] {
  if (!source.can('getAdapters')) return [];
  const pins = source.pins ?? [];
  const entries: SearchEntry[] = [];
  const seen = new Set<string>();
  const add = (pin: Pin, on: boolean, where: string) => {
    const id = `${on ? 'pin' : 'unpin'}:${pin.instance}|${pin.configuration}/${pin.adapter}`;
    if (seen.has(id)) return;
    seen.add(id);
    const label = on ? 'Pin' : 'Unpin';
    entries.push(
      entry(
        id,
        `${label} adapter ${pin.adapter}`,
        where,
        on ? '☆' : '★',
        [
          `${label} adapter ${pin.adapter}`,
          `${on ? 'watch' : 'unwatch'} ${pin.adapter}`,
          `${on ? 'vastpinnen' : 'losmaken'} ${pin.adapter}`,
        ],
        { kind: 'pin', pin, on },
      ),
    );
    // Een losse adapternaam vindt de adapter, niet ook nog Pin/Unpin.
    entries[entries.length - 1].verbs = on
      ? ['pin', 'watch', 'vastpin']
      : ['unpin', 'unwatch', 'losma'];
  };
  for (const pin of pins)
    add(
      pin,
      false,
      [pin.configuration, pin.instance === 'all' ? 'All instances' : pin.instance]
        .filter(Boolean)
        .join(' · '),
    );
  for (const adapter of source.adapters ?? []) {
    const instance = source.aggregated ? 'all' : (source.current ?? '');
    const pin = { configuration: adapter.configuration, adapter: adapter.name, instance };
    if (pins.some((p) => samePin(p, pin))) continue;
    add(
      pin,
      true,
      [adapter.configuration, source.aggregated ? 'All instances' : ''].filter(Boolean).join(' · '),
    );
  }
  return entries;
}

const VERB_TERMS: Record<'start' | 'stop', string[]> = {
  start: ['start', 'starten', 'resume'],
  stop: ['stop', 'stoppen', 'halt'],
};

function withMember(url: string, instance?: { key: string }): string {
  if (!instance) return url;
  return url + (url.includes('?') ? '&' : '?') + new URLSearchParams({ member: instance.key });
}

function entry(
  id: string,
  title: string,
  context: string,
  icon: string,
  terms: string[],
  action: PaletteAction,
): SearchEntry {
  return { id: 'action:' + id, group: 'Actions', title, context, url: '', icon, terms, action };
}

export function buildActions(source: ActionSource): SearchEntry[] {
  const entries: SearchEntry[] = [];
  const env = source.environment ?? '';
  for (const adapter of source.adapters ?? []) {
    const memberId = adapter.instance?.memberId;
    const at = adapter.instance ? '@' + adapter.instance.key : '';
    const where = [adapter.configuration, adapter.instance?.label ?? env]
      .filter(Boolean)
      .join(' · ');
    if (source.can('updateAdapter', memberId)) {
      const verbs: Array<'start' | 'stop'> =
        adapter.state === 'started'
          ? ['stop']
          : adapter.state === 'stopped' || adapter.state === 'error'
            ? ['start']
            : ['stop', 'start'];
      for (const verb of verbs) {
        const label = verb === 'stop' ? 'Stop' : 'Start';
        entries.push(
          entry(
            `${verb}:${adapter.configuration}/${adapter.name}${at}`,
            `${label} adapter ${adapter.name}`,
            where,
            '◷',
            [
              `${label} adapter ${adapter.name}`,
              ...VERB_TERMS[verb].map((term) => `${term} ${adapter.name}`),
              ...(adapter.instance ? [adapter.instance.label] : []),
            ],
            {
              kind: 'adapter',
              verb,
              configuration: adapter.configuration,
              adapter: adapter.name,
              instance: adapter.instance,
            },
          ),
        );
      }
    }
    if (
      adapter.errorReceiver &&
      source.can('browseMessages', memberId) &&
      source.can('browseMessage', memberId)
    )
      entries.push(
        entry(
          `resend:${adapter.configuration}/${adapter.name}${at}`,
          `Resend error store of ${adapter.name}`,
          where + ' · opens the store',
          '▣',
          [
            `Resend error store of ${adapter.name}`,
            `resend ${adapter.name}`,
            `retry ${adapter.name}`,
            `opnieuw versturen ${adapter.name}`,
            `error store ${adapter.name}`,
          ],
          {
            kind: 'navigate',
            url: withMember(
              storePath({
                configuration: adapter.configuration,
                adapter: adapter.name,
                source: 'receivers',
                sourceName: adapter.errorReceiver,
                processState: 'Error',
              }),
              adapter.instance,
            ),
          },
        ),
      );
  }
  entries.push(...pinActions(source));
  if (!source.aggregated && source.can('updateConfiguration'))
    for (const configuration of source.configurations ?? [])
      entries.push(
        entry(
          'reload:' + configuration.name,
          `Reload configuration ${configuration.name}`,
          env,
          '▤',
          [
            `Reload configuration ${configuration.name}`,
            `reload ${configuration.name}`,
            `herladen ${configuration.name}`,
          ],
          { kind: 'reload', configuration: configuration.name },
        ),
      );
  entries.push(
    entry(
      'refresh',
      'Refresh',
      'Reload the data of this page',
      '◷',
      ['Refresh', 'Reload page', 'Verversen'],
      {
        kind: 'refresh',
      },
    ),
  );
  const instances = source.instances ?? [];
  if (instances.length > 1) {
    for (const instance of instances) {
      if (instance.key === source.current) continue;
      entries.push(
        entry(
          'instance:' + instance.key,
          `Switch instance to ${instance.label}`,
          'Keeps this page',
          '▦',
          [`Switch instance to ${instance.label}`, `switch ${instance.label}`, instance.key],
          { kind: 'instance', key: instance.key, label: instance.label },
        ),
      );
    }
    if (source.current !== 'all')
      entries.push(
        entry(
          'instance:all',
          'Switch instance to All instances',
          'Keeps this page',
          '▦',
          ['Switch instance to All instances', 'switch all instances'],
          { kind: 'instance', key: 'all', label: 'All instances' },
        ),
      );
  }
  const to = source.view === 'simple' ? 'advanced' : 'simple';
  entries.push(
    entry(
      'view',
      `Toggle Simple/Advanced view`,
      `Switch to ${to === 'simple' ? 'Simple' : 'Advanced'}`,
      '⚙',
      ['Toggle Simple/Advanced view', 'Simple view', 'Advanced view', 'Weergave', 'toggle view'],
      { kind: 'view', to },
    ),
  );
  entries.push(
    entry(
      'settings',
      'Open Console Settings',
      'Settings',
      '⚙',
      ['Open Console Settings', 'open settings'],
      { kind: 'navigate', url: '/settings' },
    ),
  );
  return entries;
}

/** Bevestiging voor een muterende actie: doel, gevolg en (via de dialoog) de instantie. */
export function confirmationFor(action: PaletteAction, instanceName = ''): Confirmation | null {
  const single = instanceName ? [{ label: 'Instance', value: instanceName }] : [];
  if (action.kind === 'adapter')
    return action.verb === 'stop'
      ? {
          title: 'Stop adapter?',
          consequence: `Frank stops adapter “${action.adapter}”. Its receivers stop accepting messages until the adapter is started again.`,
          target: [
            ...single,
            { label: 'Adapter', value: action.adapter },
            { label: 'Configuration', value: action.configuration },
          ],
          warning: 'Messages that arrive while the adapter is stopped are not processed.',
          confirmLabel: 'Stop adapter',
          danger: true,
        }
      : {
          title: 'Start adapter?',
          consequence: `Frank starts adapter “${action.adapter}” and its receivers, which then accept messages again.`,
          target: [
            ...single,
            { label: 'Adapter', value: action.adapter },
            { label: 'Configuration', value: action.configuration },
          ],
          confirmLabel: 'Start adapter',
        };
  if (action.kind === 'reload')
    return {
      title: 'Reload configuration?',
      consequence: `Frank stops the adapters of “${action.configuration}” and reloads the configuration.`,
      target: [...single, { label: 'Configuration', value: action.configuration }],
      warning: 'The adapters of this configuration are briefly unavailable.',
      confirmLabel: 'Reload',
    };
  return null;
}
