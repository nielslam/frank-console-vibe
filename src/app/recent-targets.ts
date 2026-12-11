import { Injectable, signal } from '@angular/core';

/** Eén recent getest doel. Bewust zonder bericht, sessiesleutels of resultaat. */
export interface RecentTarget {
  configuration: string;
  adapter: string;
  time: number;
}

export const RECENT_KEY = 'frank-console:recent-test-targets';
export const RECENT_LIMIT = 5;

/** Nieuwste eerst, zonder dubbele adapter, hoogstens vijf. Puur, zodat het los te testen is. */
export function remember(list: readonly RecentTarget[], target: RecentTarget): RecentTarget[] {
  return [
    { configuration: target.configuration, adapter: target.adapter, time: target.time },
    ...list.filter(
      (item) => item.configuration !== target.configuration || item.adapter !== target.adapter,
    ),
  ].slice(0, RECENT_LIMIT);
}

/** Leest alleen geldige items terug; alles wat niet klopt (of ontbreekt) wordt genegeerd. */
export function parse(value: string | null): RecentTarget[] {
  if (!value) return [];
  try {
    const data: unknown = JSON.parse(value);
    if (!Array.isArray(data)) return [];
    return data
      .filter(
        (item): item is RecentTarget =>
          !!item &&
          typeof item.configuration === 'string' &&
          typeof item.adapter === 'string' &&
          typeof item.time === 'number',
      )
      .map(({ configuration, adapter, time }) => ({ configuration, adapter, time }))
      .slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

/**
 * Recent geteste adapters voor Pipeline testen en het zoekpalet. Per browser in localStorage;
 * werkt ook zonder (privévenster, geblokkeerde opslag): dan alleen voor deze sessie.
 */
@Injectable({ providedIn: 'root' })
export class RecentTargets {
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  readonly items = signal<RecentTarget[]>([]);

  constructor() {
    let storage: Storage | null = null;
    try {
      storage = window.localStorage;
    } catch {
      storage = null;
    }
    this.storage = storage;
    try {
      this.items.set(parse(this.storage?.getItem(RECENT_KEY) ?? null));
    } catch {
      this.items.set([]);
    }
  }

  add(configuration: string, adapter: string): void {
    if (!configuration || !adapter) return;
    this.items.set(remember(this.items(), { configuration, adapter, time: Date.now() }));
    try {
      this.storage?.setItem(RECENT_KEY, JSON.stringify(this.items()));
    } catch {
      // Opslag vol of geblokkeerd: de lijst blijft voor deze sessie bestaan.
    }
  }
}
