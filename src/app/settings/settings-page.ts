import { Component, computed, inject, signal } from '@angular/core';
import { FrankApi } from '../frank-api';
import { RecentItems } from '../recent-items';
import {
  FfButton,
  FfFormField,
  FfRadioGroup,
  FfSelect,
  FfTextInput,
  FfToggle,
} from '@frankframework/ui-angular';
import type { SelectOption } from '@frankframework/ui-angular';
import { Icon } from '../wearefrank/icon';
import { PageHeader } from '../wearefrank/page-header';
import { MenuItem } from '../wearefrank/action-menu';
import { SETTINGS, SETTING_SECTIONS, SettingDefinition, SettingKey, definition } from './registry';
import { SettingsService } from './settings.service';
import { ViewMode } from './view-mode';

/**
 * Console Settings (/settings): volledig opgebouwd uit het register. Een nieuwe instelling
 * verschijnt hier vanzelf in haar sectie; deze component hoeft daarvoor niet te veranderen.
 */
@Component({
  selector: 'app-settings-page',
  imports: [FfButton, FfFormField, FfRadioGroup, FfSelect, FfTextInput, FfToggle, Icon, PageHeader],
  template: `
    <wf-page-header
      heading="Console Settings"
      context="Your preferences for this browser. They do not change the Frank!Framework."
      [actions]="actions"
      (action)="onAction($event)"
    >
      <button primary ff-button variant="secondary" (click)="exportFile()">
        <wf-icon name="download" [size]="16" />Export
      </button>
    </wf-page-header>
    <input
      #file
      type="file"
      accept="application/json,.json"
      class="visually-hidden"
      tabindex="-1"
      aria-hidden="true"
      (change)="importFile(file)"
    />
    <p class="settings-status" role="status">{{ status() }}</p>

    @for (section of sections(); track section.id) {
      <section class="settings-section" [attr.aria-labelledby]="'settings-' + section.id">
        <div class="settings-section__head">
          <h2 [id]="'settings-' + section.id">{{ section.label }}</h2>
          <p>{{ section.description }}</p>
        </div>
        <div class="settings-section__body">
          @for (setting of section.settings; track setting.key) {
            <div class="setting" [attr.data-setting]="setting.key">
              @switch (setting.type) {
                @case ('choice') {
                  @if (hasDescriptions(setting)) {
                    <!-- ff-radio-group kent geen uitleg per keuze: deze keuzes blijven eigen radio's. -->
                    <fieldset class="setting__control">
                      <legend class="setting__label">{{ setting.label }}</legend>
                      <p class="setting__help" [id]="'help-' + setting.key">
                        {{ setting.description }}
                      </p>
                      <div class="setting__options">
                        @for (option of setting.options; track option.value) {
                          <label class="setting__option">
                            <input
                              type="radio"
                              [name]="setting.key"
                              [value]="option.value"
                              [checked]="current(setting.key) === option.value"
                              (change)="update(setting, option.value)"
                            />
                            <span
                              >{{ option.label }}
                              @if (option.description) {
                                <small>{{ option.description }}</small>
                              }
                            </span>
                          </label>
                        }
                      </div>
                    </fieldset>
                  } @else if (setting.options.length <= 4) {
                    <ff-form-field
                      class="setting__control"
                      [label]="setting.label"
                      [help]="setting.description"
                    >
                      <ff-radio-group
                        [options]="optionsOf(setting)"
                        [value]="$any(current(setting.key))"
                        (valueChange)="update(setting, $event)"
                      />
                    </ff-form-field>
                  } @else {
                    <ff-form-field
                      class="setting__control"
                      [label]="setting.label"
                      [help]="setting.description"
                    >
                      <ff-select
                        [options]="optionsOf(setting)"
                        [value]="$any(current(setting.key))"
                        (valueChange)="update(setting, $event)"
                      />
                    </ff-form-field>
                  }
                }
                @case ('boolean') {
                  <div class="setting__control">
                    <ff-toggle
                      [checked]="current(setting.key) === true"
                      [aria-describedby]="'help-' + setting.key"
                      (checkedChange)="update(setting, $event)"
                      ><span class="setting__label">{{ setting.label }}</span></ff-toggle
                    >
                    <p class="setting__help" [id]="'help-' + setting.key">
                      {{ setting.description }}
                    </p>
                    @if (setting.key === 'navigation.rememberRecent') {
                      <button
                        ff-button
                        variant="secondary"
                        size="sm"
                        class="setting__clear"
                        [disabled]="!recent.visits().length"
                        (click)="clearRecent()"
                      >
                        <wf-icon name="close" [size]="16" />Clear recent items
                      </button>
                    }
                  </div>
                }
                @default {
                  <ff-form-field
                    class="setting__control"
                    [label]="setting.label"
                    [help]="setting.description"
                    [error]="errors()[setting.key]"
                  >
                    <span class="setting__input">
                      <input
                        ff-input
                        [type]="setting.type === 'number' ? 'number' : 'text'"
                        [attr.min]="$any(setting).min ?? null"
                        [attr.max]="$any(setting).max ?? null"
                        [attr.step]="$any(setting).step ?? null"
                        [attr.maxlength]="$any(setting).maxLength ?? null"
                        [value]="current(setting.key)"
                        (change)="updateInput(setting, $any($event.target).value)"
                      />
                      @if ($any(setting).unit) {
                        <span class="muted">{{ $any(setting).unit }}</span>
                      }
                    </span>
                  </ff-form-field>
                }
              }
              @if (!isDefault(setting.key)) {
                <button
                  ff-button
                  variant="ghost"
                  size="sm"
                  class="setting__reset"
                  [attr.aria-label]="'Reset ' + setting.label + ' to default'"
                  (click)="reset(setting.key)"
                >
                  <wf-icon name="history" [size]="16" />Reset
                </button>
              }
            </div>
          }
        </div>
      </section>
    }
    @if (hiddenAdvanced()) {
      <p class="muted">
        {{ hiddenAdvanced() }} more {{ hiddenAdvanced() === 1 ? 'setting is' : 'settings are' }}
        shown in the Advanced view.
      </p>
    }
  `,
  styles: `
    .settings-status:empty {
      display: none;
    }
    .settings-status {
      margin: -12px 0 16px;
      color: var(--ff-color-text-secondary);
    }
    .settings-section {
      display: grid;
      grid-template-columns: minmax(0, 14rem) minmax(0, 1fr);
      gap: 8px 32px;
      padding: var(--ff-gap-section) 0;
      border-top: 1px solid var(--ff-color-border-default);
    }
    .settings-section__head h2 {
      margin: 0;
      font-size: 1rem;
    }
    .settings-section__head p {
      margin: 4px 0 0;
      color: var(--ff-color-text-secondary);
      font-size: 0.8125rem;
    }
    .settings-section__body {
      display: grid;
      gap: 20px;
      max-width: 40rem;
    }
    .setting {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
    }
    .setting__control {
      flex: 1;
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    .setting__label {
      padding: 0;
      font-weight: 600;
    }
    .setting__help {
      margin: 2px 0 8px;
      color: var(--ff-color-text-secondary);
      font-size: 0.8125rem;
    }
    .setting__options {
      display: grid;
      gap: 8px;
    }
    .setting__option {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      font-weight: 500;
    }
    .setting__option input {
      margin-top: 3px;
      accent-color: var(--ff-color-action-primary);
    }
    .setting__option small {
      display: block;
      color: var(--ff-color-text-secondary);
      font-weight: 400;
    }
    .setting__input {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .setting__input input {
      width: 8rem;
    }
    .setting__clear {
      margin-top: 8px;
    }
    .setting__reset {
      flex: none;
    }
    @media (max-width: 760px) {
      .settings-section {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class SettingsPage {
  protected readonly settings = inject(SettingsService);
  private readonly view = inject(ViewMode);
  private readonly permissions = inject(FrankApi).permissions;
  protected readonly recent = inject(RecentItems);
  readonly status = signal('');
  readonly errors = signal<Partial<Record<string, string>>>({});
  readonly actions: MenuItem[] = [
    { id: 'import', label: 'Import from file…', icon: 'upload' },
    { id: 'reset-all', label: 'Reset all to defaults', icon: 'history', danger: true },
  ];

  private readonly visible = computed(() =>
    (SETTINGS as readonly SettingDefinition[]).filter(
      (s) => !s.requiredPermission || this.permissions().has(s.requiredPermission),
    ),
  );
  readonly hiddenAdvanced = computed(() =>
    this.view.advanced() ? 0 : this.visible().filter((s) => s.advancedOnly).length,
  );
  readonly sections = computed(() =>
    SETTING_SECTIONS.map((section) => ({
      ...section,
      settings: this.visible().filter(
        (s) => s.section === section.id && (this.view.advanced() || !s.advancedOnly),
      ),
    })).filter((section) => section.settings.length),
  );

  hasDescriptions(setting: SettingDefinition): boolean {
    return setting.type === 'choice' && setting.options.some((option) => !!option.description);
  }

  private readonly optionCache = new Map<string, SelectOption[]>();

  /** Vaste array per instelling: een nieuwe array per weergave zou de library-select steeds herbouwen. */
  optionsOf(setting: SettingDefinition): SelectOption[] {
    let options = this.optionCache.get(setting.key);
    if (!options) {
      options =
        setting.type === 'choice'
          ? setting.options.map((option) => ({ value: String(option.value), label: option.label }))
          : [];
      this.optionCache.set(setting.key, options);
    }
    return options;
  }

  current(key: string): unknown {
    return this.settings.values()[key as SettingKey];
  }

  update(setting: SettingDefinition, value: unknown): void {
    const error = this.settings.set(setting.key as SettingKey, value as never);
    this.errors.update((errors) => ({ ...errors, [setting.key]: error ?? undefined }));
    this.status.set(error ? '' : `${setting.label} saved.`);
  }

  updateInput(setting: SettingDefinition, raw: string): void {
    this.update(setting, setting.type === 'number' ? (raw.trim() === '' ? NaN : Number(raw)) : raw);
  }

  isDefault(key: string): boolean {
    return this.settings.isDefault(key as SettingKey);
  }

  reset(key: string): void {
    this.settings.reset(key as SettingKey);
    this.errors.update((errors) => ({ ...errors, [key]: undefined }));
    this.status.set(`${definition(key as SettingKey).label} reset to default.`);
  }

  clearRecent(): void {
    this.recent.clear();
    this.status.set('Recent items cleared.');
  }

  onAction(id: string): void {
    if (id === 'reset-all') {
      this.settings.resetAll();
      this.errors.set({});
      this.status.set('All settings reset to defaults.');
    } else if (id === 'import') {
      document.querySelector<HTMLInputElement>('app-settings-page input[type=file]')?.click();
    }
  }

  exportFile(): void {
    const blob = new Blob([this.settings.export()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'frank-console-settings.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    this.status.set('Settings exported.');
  }

  async importFile(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const result = this.settings.import(await file.text());
    this.errors.set({});
    const skipped = result.rejected.map((r) => (r.key ? `${r.key} (${r.reason})` : r.reason));
    this.status.set(
      `Imported ${result.applied.length} ${result.applied.length === 1 ? 'setting' : 'settings'}.` +
        (skipped.length ? ` Skipped: ${skipped.join(', ')}` : ''),
    );
  }
}
