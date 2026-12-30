import { Component, computed, inject, input, output } from '@angular/core';
import { FfButton, FfMenu, FfMenuItem, FfMenuTrigger } from '@frankframework/ui-angular';
import { Icon } from './icon';
import { ViewMode } from '../settings/view-mode';

export interface MenuItem {
  id: string;
  label: string;
  icon?: string;
  danger?: boolean;
  /** Reden waarom het item niet kan; het item blijft zichtbaar zodat de functie vindbaar blijft. */
  disabledReason?: string;
  /** Alleen in de weergave Advanced; in Simple blijft de functie via de pagina of zoeken bereikbaar. */
  advancedOnly?: boolean;
}

/**
 * Actiemenu (Penpot “Actions ▾”) op het library-menu (`ff-menu`, gedrag van het CDK-menu:
 * pijltjes, Home/End, typeahead, Escape en focus terug naar de knop). Items zonder recht blijven
 * zichtbaar met reden, zodat functies vindbaar blijven.
 */
@Component({
  selector: 'wf-action-menu',
  imports: [FfButton, FfMenu, FfMenuItem, FfMenuTrigger, Icon],
  template: `
    <button
      ff-button
      variant="secondary"
      ff-menu-trigger
      class="action-menu__trigger"
      [menu]="list"
      [attr.aria-label]="ariaLabel() || null"
    >
      {{ label() }}<wf-icon name="chevronDown" [size]="14" />
    </button>
    <ng-template #list>
      <div ff-menu class="action-menu__list" [attr.aria-label]="ariaLabel() || label()">
        @for (item of shown(); track item.id) {
          <button
            ff-menu-item
            class="action-menu__item"
            [destructive]="!!item.danger"
            [disabled]="!!item.disabledReason"
            [attr.title]="item.disabledReason ?? null"
            (triggered)="choose(item)"
          >
            <wf-icon [name]="item.icon ?? 'chevron'" [size]="16" />
            <span class="action-menu__text">
              {{ item.label }}
              @if (item.disabledReason) {
                <small>{{ item.disabledReason }}</small>
              }
            </span>
          </button>
        }
      </div>
    </ng-template>
  `,
  styles: `
    :host {
      display: inline-block;
    }
    .action-menu__list {
      width: min(15rem, calc(100vw - 32px));
    }
    .action-menu__item {
      height: auto;
      min-height: var(--ff-option-height);
      align-items: flex-start;
      padding-block: 8px;
      white-space: normal;
      text-align: left;
    }
    .action-menu__text small {
      display: block;
      color: var(--color-muted);
      font-size: 0.75rem;
    }
  `,
})
export class ActionMenu {
  readonly label = input('Actions');
  readonly ariaLabel = input('');
  readonly items = input.required<MenuItem[]>();
  readonly selected = output<string>();
  private readonly view = inject(ViewMode);
  /** Items voor de huidige weergave (Simple laat `advancedOnly` weg). */
  readonly shown = computed(() =>
    this.view.advanced() ? this.items() : this.items().filter((item) => !item.advancedOnly),
  );

  choose(item: MenuItem): void {
    if (item.disabledReason) return;
    this.selected.emit(item.id);
  }
}
