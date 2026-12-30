import { TestBed } from '@angular/core/testing';
import { NAVIGATION, SIMPLE_HIDDEN, navigation } from '../search-index';
import {
  SETTINGS,
  SETTING_SECTIONS,
  SettingDefinition,
  defaults,
  invalid,
  sanitize,
} from './registry';
import { SettingsService } from './settings.service';
import {
  LocalStorageSettingsStore,
  MemorySettingsStore,
  SCHEMA_VERSION,
  SETTINGS_STORE,
  STORAGE_KEY,
  migrate,
} from './store';
import { ViewMode } from './view-mode';

function service(store = new MemorySettingsStore()) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [{ provide: SETTINGS_STORE, useValue: store }] });
  return { settings: TestBed.inject(SettingsService), store };
}

describe('settings registry', () => {
  it('has unique keys, known sections and valid defaults', () => {
    const keys = SETTINGS.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    const sections = SETTING_SECTIONS.map((s) => s.id);
    for (const setting of SETTINGS as readonly SettingDefinition[]) {
      expect(sections).toContain(setting.section);
      expect(setting.key.startsWith(setting.section + '.')).toBe(true);
      expect(invalid(setting, setting.default)).toBeNull();
      expect(setting.label && setting.description).toBeTruthy();
    }
  });

  it('starts in Simple, system theme, compact, on Adapter Status, remembering recent items, all instances, 30 s', () => {
    expect(defaults()).toEqual({
      'appearance.view': 'simple',
      'appearance.theme': 'system',
      'appearance.density': 'compact',
      'navigation.rememberRecent': true,
      'navigation.startPage': '/status',
      'refresh.interval': 30,
      'cluster.defaultInstance': 'all',
    });
  });

  it('rejects wrong types, unknown options and out-of-range numbers', () => {
    const find = (key: string) => SETTINGS.find((s) => s.key === key) as SettingDefinition;
    expect(invalid(find('appearance.view'), 'fancy')).toBe('Choose one of the options.');
    expect(invalid(find('refresh.interval'), 5)).toBe('Use at least 10.');
    expect(invalid(find('refresh.interval'), 601)).toBe('Use at most 600.');
    expect(invalid(find('refresh.interval'), '30')).toBe('Enter a number.');
    expect(sanitize({ 'appearance.view': 'fancy', 'refresh.interval': 60, x: 1 })).toEqual({
      ...defaults(),
      'refresh.interval': 60,
    });
  });
});

describe('settings store and migration', () => {
  it('wraps a version-0 flat object and renames its keys', () => {
    expect(migrate({ view: 'advanced', density: 'compact' })).toEqual({
      version: SCHEMA_VERSION,
      values: { 'appearance.view': 'advanced', 'appearance.density': 'compact' },
    });
    expect(migrate({ version: 1, values: { 'appearance.view': 'advanced' } })?.values).toEqual({
      'appearance.view': 'advanced',
    });
    expect(migrate(null)).toBeNull();
    expect(migrate([1, 2])).toBeNull();
    expect(migrate('text')).toBeNull();
  });

  it('keeps known keys from a newer schema', () => {
    expect(migrate({ version: 99, values: { 'appearance.view': 'advanced' } })).toEqual({
      version: SCHEMA_VERSION,
      values: { 'appearance.view': 'advanced' },
    });
  });

  it('survives unavailable or corrupt localStorage', () => {
    const store = new LocalStorageSettingsStore('frank-console:test-settings');
    localStorage.setItem('frank-console:test-settings', '{not json');
    expect(store.load()).toBeNull();
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error('QuotaExceeded');
    };
    try {
      expect(() => store.save({ version: 1, values: {} })).not.toThrow();
    } finally {
      Storage.prototype.setItem = original;
    }
    store.clear();
    expect(localStorage.getItem('frank-console:test-settings')).toBeNull();
  });

  it('uses localStorage under one versioned key by default', () => {
    localStorage.removeItem(STORAGE_KEY);
    TestBed.resetTestingModule();
    const settings = TestBed.inject(SettingsService);
    settings.set('appearance.density', 'comfortable');
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      version: SCHEMA_VERSION,
      values: { ...defaults(), 'appearance.density': 'comfortable' },
    });
    localStorage.removeItem(STORAGE_KEY);
  });
});

describe('SettingsService', () => {
  it('falls back to defaults and exposes typed signals', () => {
    const { settings } = service(
      new MemorySettingsStore({ version: 1, values: { 'appearance.view': 'bogus' } }),
    );
    const view = settings.value('appearance.view');
    expect(view()).toBe('simple');
    expect(settings.set('appearance.view', 'advanced')).toBeNull();
    expect(view()).toBe('advanced');
    expect(settings.isDefault('appearance.view')).toBe(false);
  });

  it('refuses invalid values without changing anything', () => {
    const { settings, store } = service();
    expect(settings.set('refresh.interval', 1)).toBe('Use at least 10.');
    expect(settings.value('refresh.interval')()).toBe(30);
    expect(store.stored).toBeNull();
  });

  it('resets one setting or all of them and persists', () => {
    const { settings, store } = service();
    settings.set('appearance.view', 'advanced');
    settings.set('refresh.interval', 60);
    settings.reset('refresh.interval');
    expect(settings.value('refresh.interval')()).toBe(30);
    expect(store.stored?.values['appearance.view']).toBe('advanced');
    settings.resetAll();
    expect(settings.values()).toEqual(defaults());
    expect(store.stored?.values).toEqual(defaults());
  });

  it('exports only changed values and imports them back, reporting rejects', () => {
    const { settings } = service();
    settings.set('appearance.density', 'comfortable');
    const json = settings.export();
    expect(JSON.parse(json)).toEqual({
      version: SCHEMA_VERSION,
      values: { 'appearance.density': 'comfortable' },
    });
    const other = service().settings;
    const result = other.import(
      JSON.stringify({
        version: 1,
        values: { 'appearance.density': 'comfortable', 'refresh.interval': 3, unknown: true },
      }),
    );
    expect(result.applied).toEqual(['appearance.density']);
    expect(result.rejected).toEqual([
      { key: 'refresh.interval', reason: 'Use at least 10.' },
      { key: 'unknown', reason: 'Unknown setting.' },
    ]);
    expect(other.value('appearance.density')()).toBe('comfortable');
    expect(other.import('nope').rejected[0].reason).toBe('Not a valid JSON file.');
    // Oud schema importeert via dezelfde migratie.
    expect(other.import(JSON.stringify({ view: 'advanced' })).applied).toEqual(['appearance.view']);
  });
});

describe('ViewMode', () => {
  it('derives Simple/Advanced, filters columns and marks <html>', () => {
    const { settings } = service();
    const view = TestBed.inject(ViewMode);
    const columns = [{ key: 'name' }, { key: 'id', advancedOnly: true }];
    expect(view.simple()).toBe(true);
    expect(view.columns(columns).map((c) => c.key)).toEqual(['name']);
    TestBed.tick();
    expect(document.documentElement.dataset['density']).toBe('compact');
    settings.set('appearance.view', 'advanced');
    settings.set('appearance.density', 'comfortable');
    settings.set('appearance.theme', 'dark');
    TestBed.tick();
    expect(view.columns(columns).map((c) => c.key)).toEqual(['name', 'id']);
    expect(document.documentElement.dataset['view']).toBe('advanced');
    expect(document.documentElement.dataset['density']).toBe('comfortable');
    expect(document.documentElement.dataset['theme']).toBe('dark');
    settings.set('appearance.theme', 'light');
    TestBed.tick();
    expect(document.documentElement.dataset['theme']).toBe('light');
  });
});

describe('Simple navigation', () => {
  const everything = new Set(NAVIGATION.flatMap((item) => [item.permission].flat()));

  it('hides specialist items but keeps the Advanced hub and Settings', () => {
    const simple = navigation(everything, 'simple').flatMap((g) => g.items.map((i) => i.path));
    const full = navigation(everything).flatMap((g) => g.items.map((i) => i.path));
    for (const path of SIMPLE_HIDDEN) {
      expect(simple).not.toContain(path);
      expect(full).toContain(path);
    }
    expect(simple).toContain('/advanced');
    expect(simple).toContain('/settings');
    expect(simple).toContain('/logging');
    expect(simple).not.toContain('/jdbc/execute-query');
  });

  it('shows Settings to every signed-in role', () => {
    expect(navigation(new Set(), 'simple').flatMap((g) => g.items.map((i) => i.path))).toEqual([
      '/settings',
    ]);
  });
});
