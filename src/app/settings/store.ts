import { InjectionToken } from '@angular/core';

/** Huidige schemaversie van de opgeslagen instellingen. Ophogen = migratie toevoegen. */
export const SCHEMA_VERSION = 1;
export const STORAGE_KEY = 'frank-console:settings';

export interface StoredSettings {
  version: number;
  values: Record<string, unknown>;
}

/**
 * Opslag achter de SettingsService. Nu localStorage per viewer; een serveropslag kan dezelfde
 * interface implementeren (laden vóór de start via `provideAppInitializer`, opslaan fire-and-forget).
 */
export interface SettingsStore {
  /** Opgeslagen instellingen in het huidige schema, of null als er niets (leesbaars) is. */
  load(): StoredSettings | null;
  save(settings: StoredSettings): void;
  clear(): void;
}

/**
 * Migraties per versie: `MIGRATIONS[n]` zet waarden van schema n om naar n + 1.
 * Versie 0 is een los object zonder versie-omhulsel (nooit uitgerold, wel afgevangen).
 */
export const MIGRATIONS: Record<
  number,
  (values: Record<string, unknown>) => Record<string, unknown>
> = {
  0: (values) => {
    // v0 kende korte sleutels zonder sectie.
    const renamed: Record<string, string> = {
      view: 'appearance.view',
      density: 'appearance.density',
      startPage: 'navigation.startPage',
    };
    return Object.fromEntries(
      Object.entries(values).map(([key, value]) => [renamed[key] ?? key, value]),
    );
  },
};

/** Brengt willekeurige opgeslagen JSON naar het huidige schema; null als het onbruikbaar is. */
export function migrate(raw: unknown): StoredSettings | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const wrapped = typeof record['version'] === 'number' && typeof record['values'] === 'object';
  let version = wrapped ? (record['version'] as number) : 0;
  let values = (wrapped ? record['values'] : record) as Record<string, unknown> | null;
  if (!values || typeof values !== 'object' || Array.isArray(values)) return null;
  while (version < SCHEMA_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) return null;
    values = step(values);
    version++;
  }
  // Nieuwer schema (oudere console na een downgrade): bekende sleutels blijven bruikbaar.
  return { version: SCHEMA_VERSION, values };
}

/** localStorage per viewer. Elke toegang kan falen (privévenster, geblokkeerd): dan standaarden. */
export class LocalStorageSettingsStore implements SettingsStore {
  constructor(private readonly key = STORAGE_KEY) {}

  load(): StoredSettings | null {
    try {
      const text = globalThis.localStorage?.getItem(this.key);
      return text ? migrate(JSON.parse(text)) : null;
    } catch {
      return null;
    }
  }

  save(settings: StoredSettings): void {
    try {
      globalThis.localStorage?.setItem(this.key, JSON.stringify(settings));
    } catch {
      // Opslag niet beschikbaar: de instelling geldt alleen voor deze sessie.
    }
  }

  clear(): void {
    try {
      globalThis.localStorage?.removeItem(this.key);
    } catch {
      // idem
    }
  }
}

/** Voor tests en als terugval: alleen in het geheugen. */
export class MemorySettingsStore implements SettingsStore {
  constructor(public stored: StoredSettings | null = null) {}
  load(): StoredSettings | null {
    return this.stored ? migrate(structuredClone(this.stored)) : null;
  }
  save(settings: StoredSettings): void {
    this.stored = structuredClone(settings);
  }
  clear(): void {
    this.stored = null;
  }
}

export const SETTINGS_STORE = new InjectionToken<SettingsStore>('SettingsStore', {
  providedIn: 'root',
  factory: () => new LocalStorageSettingsStore(),
});
