import { DOCUMENT, Injectable, computed, effect, inject } from '@angular/core';
import { SettingsService } from './settings.service';

/**
 * Weergave afgeleid van de instellingen: Simple of Advanced en de dichtheid.
 * Zet `data-view` en `data-density` op <html>, zodat CSS-tokens (styles.css) meeschakelen.
 */
@Injectable({ providedIn: 'root' })
export class ViewMode {
  private readonly settings = inject(SettingsService);
  readonly mode = this.settings.value('appearance.view');
  readonly density = this.settings.value('appearance.density');
  readonly simple = computed(() => this.mode() === 'simple');
  readonly advanced = computed(() => this.mode() === 'advanced');
  readonly compact = computed(() => this.density() === 'compact');

  private readonly root = inject(DOCUMENT, { optional: true })?.documentElement;
  private readonly apply = effect(() => {
    const root = this.root;
    root?.setAttribute('data-view', this.mode());
    root?.setAttribute('data-density', this.density());
  });

  /** Kolommen voor deze weergave: in Simple vallen kolommen met `advancedOnly` weg. */
  columns<T extends { advancedOnly?: boolean }>(all: readonly T[]): T[] {
    return this.advanced() ? [...all] : all.filter((column) => !column.advancedOnly);
  }
}
