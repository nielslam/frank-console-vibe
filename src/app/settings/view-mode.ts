import { DOCUMENT, Injectable, computed, effect, inject, signal } from '@angular/core';
import { SettingsService } from './settings.service';

/**
 * Weergave afgeleid van de instellingen: Simple of Advanced, thema en dichtheid.
 * Zet `data-view`, `data-theme` en `data-density` op <html>: de library-tokens (--ff-*) en onze
 * aliassen in styles.css schakelen mee. Dichtheid is 1-op-1 die van de library (compact/comfortable).
 * Niet via FfTheme: die bewaart een eigen keuze in localStorage; hier is Console Settings de bron.
 */
@Injectable({ providedIn: 'root' })
export class ViewMode {
  private readonly settings = inject(SettingsService);
  readonly mode = this.settings.value('appearance.view');
  readonly density = this.settings.value('appearance.density');
  readonly simple = computed(() => this.mode() === 'simple');
  readonly advanced = computed(() => this.mode() === 'advanced');
  readonly compact = computed(() => this.density() === 'compact');
  readonly themePreference = this.settings.value('appearance.theme');

  /** Donkere modus van het OS, voor thema 'System'. */
  private readonly darkQuery =
    typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : undefined;
  private readonly systemDark = signal(this.darkQuery?.matches ?? false);
  private readonly watchSystem = this.darkQuery?.addEventListener('change', (event) =>
    this.systemDark.set(event.matches),
  );
  /** Thema dat nu geldt: de keuze, of het OS bij 'System'. */
  readonly theme = computed(() => {
    const preference = this.themePreference();
    if (preference === 'light' || preference === 'dark') return preference;
    return this.systemDark() ? 'dark' : 'light';
  });

  private readonly root = inject(DOCUMENT, { optional: true })?.documentElement;
  private readonly apply = effect(() => {
    const root = this.root;
    root?.setAttribute('data-view', this.mode());
    root?.setAttribute('data-density', this.density());
    root?.setAttribute('data-theme', this.theme());
  });

  /** Kolommen voor deze weergave: in Simple vallen kolommen met `advancedOnly` weg. */
  columns<T extends { advancedOnly?: boolean }>(all: readonly T[]): T[] {
    return this.advanced() ? [...all] : all.filter((column) => !column.advancedOnly);
  }
}
