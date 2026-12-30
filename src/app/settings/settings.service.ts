import { Injectable, Signal, computed, inject, signal } from '@angular/core';
import {
  SETTINGS,
  SettingDefinition,
  SettingKey,
  SettingValue,
  SettingValues,
  defaults,
  definition,
  invalid,
  sanitize,
} from './registry';
import { SCHEMA_VERSION, SETTINGS_STORE, migrate } from './store';

export interface ImportResult {
  applied: SettingKey[];
  /** Sleutel met reden: onbekend of ongeldig. */
  rejected: Array<{ key: string; reason: string }>;
}

/** Consoleinstellingen per viewer, als signals. Waarden zijn altijd geldig (anders standaard). */
@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly store = inject(SETTINGS_STORE);
  private readonly state = signal<SettingValues>(sanitize(this.store.load()?.values));
  private readonly cache = new Map<SettingKey, Signal<unknown>>();

  /** Alle waarden; handig voor export en de pagina. */
  readonly values = this.state.asReadonly();

  /** Getypeerd signal per sleutel: `settings.value('appearance.view')()` is 'simple' | 'advanced'. */
  value<K extends SettingKey>(key: K): Signal<SettingValue<K>> {
    let cached = this.cache.get(key);
    if (!cached) {
      cached = computed(() => this.state()[key]);
      this.cache.set(key, cached);
    }
    return cached as Signal<SettingValue<K>>;
  }

  isDefault(key: SettingKey): boolean {
    return this.state()[key] === definition(key).default;
  }

  /** Zet een waarde; geeft de foutmelding terug als die ongeldig is (er verandert dan niets). */
  set<K extends SettingKey>(key: K, value: SettingValue<K>): string | null {
    const error = invalid(definition(key) as SettingDefinition, value);
    if (error) return error;
    this.state.update((values) => ({ ...values, [key]: value }));
    this.persist();
    return null;
  }

  reset(key: SettingKey): void {
    this.state.update((values) => ({ ...values, [key]: definition(key).default }));
    this.persist();
  }

  resetAll(): void {
    this.state.set(defaults());
    this.persist();
  }

  /** JSON met alleen afwijkende waarden plus de schemaversie; zie `import`. */
  export(): string {
    const values = Object.fromEntries(
      SETTINGS.filter((s) => !this.isDefault(s.key)).map((s) => [s.key, this.state()[s.key]]),
    );
    return JSON.stringify({ version: SCHEMA_VERSION, values }, null, 2);
  }

  /** Leest geëxporteerde JSON (ook oudere schema's); geldige waarden gelden, de rest wordt gemeld. */
  import(json: string): ImportResult {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      return { applied: [], rejected: [{ key: '', reason: 'Not a valid JSON file.' }] };
    }
    const stored = migrate(parsed);
    if (!stored)
      return { applied: [], rejected: [{ key: '', reason: 'Not a Frank!Console settings file.' }] };
    const result: ImportResult = { applied: [], rejected: [] };
    const next = { ...this.state() } as Record<string, unknown>;
    for (const [key, value] of Object.entries(stored.values)) {
      const setting = SETTINGS.find((s) => s.key === key) as SettingDefinition | undefined;
      const error = setting ? invalid(setting, value) : 'Unknown setting.';
      if (error) result.rejected.push({ key, reason: error });
      else {
        next[key] = value;
        result.applied.push(key as SettingKey);
      }
    }
    this.state.set(next as SettingValues);
    this.persist();
    return result;
  }

  private persist(): void {
    this.store.save({ version: SCHEMA_VERSION, values: { ...this.state() } });
  }
}
