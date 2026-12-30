// Register van consoleinstellingen. Eén instelling is één declaratieve regel in SETTINGS;
// pagina, opslag, validatie, export en tests lezen alles hieruit. Zie docs/instellingen.md.

export type SettingType = 'choice' | 'boolean' | 'number' | 'text';

export type SectionId = 'appearance' | 'navigation' | 'refresh' | 'cluster';

/** Vaste volgorde en koppen van de secties op /settings. */
export const SETTING_SECTIONS: ReadonlyArray<{
  id: SectionId;
  label: string;
  description: string;
}> = [
  { id: 'appearance', label: 'Appearance', description: 'How much detail pages show.' },
  { id: 'navigation', label: 'Navigation', description: 'Where the console opens.' },
  { id: 'refresh', label: 'Data refresh', description: 'How often overviews update.' },
  {
    id: 'cluster',
    label: 'Cluster',
    description: 'Behaviour when the console manages several instances.',
  },
];

interface BaseSetting<K extends string, T> {
  /** Stabiele sleutel `<sectie>.<naam>`; nooit hernoemen zonder migratie in store.ts. */
  key: K;
  label: string;
  description: string;
  section: SectionId;
  default: T;
  /** Alleen zichtbaar op /settings in de weergave Advanced; de waarde geldt altijd. */
  advancedOnly?: boolean;
  /** Discoverynaam (of afgeleid recht) die nodig is om de instelling te zien. */
  requiredPermission?: string;
  /** Extra controle na de typecontrole: foutmelding, of null als de waarde goed is. */
  validate?(value: T): string | null;
}

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  description?: string;
}

export interface ChoiceSetting<
  K extends string = string,
  T extends string = string,
> extends BaseSetting<K, T> {
  type: 'choice';
  options: ReadonlyArray<ChoiceOption<T>>;
}
export interface BooleanSetting<K extends string = string> extends BaseSetting<K, boolean> {
  type: 'boolean';
}
export interface NumberSetting<K extends string = string> extends BaseSetting<K, number> {
  type: 'number';
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}
export interface TextSetting<K extends string = string> extends BaseSetting<K, string> {
  type: 'text';
  maxLength?: number;
  placeholder?: string;
}

export type SettingDefinition = ChoiceSetting | BooleanSetting | NumberSetting | TextSetting;

// Hulpjes die het type vastzetten, zodat `settings.value('appearance.view')` 'simple' | 'advanced' geeft.
export const choice = <const K extends string, const T extends string>(
  setting: Omit<ChoiceSetting<K, T>, 'type'>,
): ChoiceSetting<K, T> => ({ ...setting, type: 'choice' });
export const toggle = <const K extends string>(
  setting: Omit<BooleanSetting<K>, 'type'>,
): BooleanSetting<K> => ({ ...setting, type: 'boolean' });
export const number = <const K extends string>(
  setting: Omit<NumberSetting<K>, 'type'>,
): NumberSetting<K> => ({ ...setting, type: 'number' });
export const text = <const K extends string>(
  setting: Omit<TextSetting<K>, 'type'>,
): TextSetting<K> => ({ ...setting, type: 'text' });

/** Startpagina's die iedere rol kent; een pagina zonder recht toont gewoon 'No access'. */
export const START_PAGES = [
  { value: '/status', label: 'Adapter Status' },
  { value: '/statistics', label: 'Statistics' },
  { value: '/instances', label: 'Instances (cluster)' },
  { value: '/logging', label: 'Logging' },
  { value: '/test-pipeline', label: 'Test a PipeLine' },
  { value: '/scheduler', label: 'Scheduler' },
  { value: '/configurations/manage', label: 'Manage Configurations' },
] as const;

export const SETTINGS = [
  choice({
    key: 'appearance.view',
    label: 'View',
    description:
      'Simple shows the essentials. Advanced shows every column, technical field and action.',
    section: 'appearance',
    default: 'simple',
    options: [
      { value: 'simple', label: 'Simple', description: 'Calm pages, main columns and actions.' },
      {
        value: 'advanced',
        label: 'Advanced',
        description: 'All columns, ids, addresses, raw values and the full menu.',
      },
    ],
  }),
  choice({
    key: 'appearance.theme',
    label: 'Theme',
    description: 'Light or dark colours. System follows the setting of your operating system.',
    section: 'appearance',
    default: 'system',
    options: [
      { value: 'system', label: 'System' },
      { value: 'light', label: 'Light' },
      { value: 'dark', label: 'Dark' },
    ],
  }),
  choice({
    key: 'appearance.density',
    label: 'Density',
    description: 'Size of controls and spacing of tables and lists.',
    section: 'appearance',
    default: 'compact',
    options: [
      { value: 'compact', label: 'Compact', description: 'More rows on screen; for daily use.' },
      { value: 'comfortable', label: 'Comfortable', description: 'Larger controls and spacing.' },
    ],
  }),
  choice({
    key: 'navigation.startPage',
    label: 'Start page',
    description: 'The page the console opens on.',
    section: 'navigation',
    default: '/status',
    options: START_PAGES,
  }),
  toggle({
    key: 'navigation.rememberRecent',
    label: 'Remember recent items',
    description:
      'Show the pages and objects you opened last at the top of search (Ctrl/Cmd+K). Only names and links are kept, in this browser.',
    section: 'navigation',
    default: true,
  }),
  number({
    key: 'refresh.interval',
    label: 'Refresh interval',
    description: 'How often Adapter Status, Instances and the cluster overview poll for new data.',
    section: 'refresh',
    default: 30,
    min: 10,
    max: 600,
    step: 5,
    unit: 'seconds',
  }),
  choice({
    key: 'cluster.defaultInstance',
    label: 'Default instance',
    description: 'What the console shows when you open it without choosing an instance.',
    section: 'cluster',
    default: 'all',
    requiredPermission: 'clusterMembers',
    options: [
      { value: 'all', label: 'All instances', description: 'Combined view where possible.' },
      {
        value: 'specific',
        label: 'One instance',
        description: 'The instance the server marks as selected, or the first one.',
      },
    ],
  }),
] as const satisfies readonly SettingDefinition[];

export type Setting = (typeof SETTINGS)[number];
export type SettingKey = Setting['key'];
export type SettingValue<K extends SettingKey> = Extract<Setting, { key: K }>['default'];
export type SettingValues = { [K in SettingKey]: SettingValue<K> };

export function definition<K extends SettingKey>(key: K): Extract<Setting, { key: K }> {
  return SETTINGS.find((setting) => setting.key === key) as Extract<Setting, { key: K }>;
}

export function defaults(): SettingValues {
  return Object.fromEntries(SETTINGS.map((s) => [s.key, s.default])) as SettingValues;
}

/** Foutmelding voor een ongeldige waarde, of null. Gedeeld door pagina, import en opslag. */
export function invalid(setting: SettingDefinition, value: unknown): string | null {
  switch (setting.type) {
    case 'choice':
      if (!setting.options.some((option) => option.value === value))
        return 'Choose one of the options.';
      break;
    case 'boolean':
      if (typeof value !== 'boolean') return 'Expected on or off.';
      break;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'Enter a number.';
      if (setting.min !== undefined && value < setting.min) return `Use at least ${setting.min}.`;
      if (setting.max !== undefined && value > setting.max) return `Use at most ${setting.max}.`;
      break;
    case 'text':
      if (typeof value !== 'string') return 'Enter text.';
      if (setting.maxLength !== undefined && value.length > setting.maxLength)
        return `Use at most ${setting.maxLength} characters.`;
      break;
  }
  return (setting.validate as ((value: unknown) => string | null) | undefined)?.(value) ?? null;
}

/** Alleen bekende sleutels met geldige waarden; de rest valt terug op de standaard. */
export function sanitize(values: Record<string, unknown> | null | undefined): SettingValues {
  const result = defaults() as Record<string, unknown>;
  for (const setting of SETTINGS as readonly SettingDefinition[]) {
    const value = values?.[setting.key];
    if (value !== undefined && invalid(setting, value) === null) result[setting.key] = value;
  }
  return result as SettingValues;
}
