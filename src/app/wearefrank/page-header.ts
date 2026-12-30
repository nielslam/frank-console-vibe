import { Component, input, output } from '@angular/core';
import { FfPageHeader } from '@frankframework/ui-angular';
import { ActionMenu, MenuItem } from './action-menu';

/**
 * Vaste paginakop (docs/design-system.md, 'Rust en weergaven'): titel, één regel context,
 * één primaire actie rechts en de rest in “Actions ▾”.
 *
 * <wf-page-header heading="Error store" context="MessagesDemo · InvoiceProcessor"
 *   [actions]="menu" (action)="run($event)">
 *   <wf-status-chip context tone="bad">Error</wf-status-chip>
 *   <button primary ff-button (click)="resend()">Resend</button>
 * </wf-page-header>
 */
@Component({
  selector: 'wf-page-header',
  imports: [ActionMenu, FfPageHeader],
  template: `
    <ff-page-header class="wf-page-header" [title]="heading()">
      <div header-actions class="wf-page-header__actions">
        <ng-content select="[secondary]" />
        @if (actions().length) {
          <wf-action-menu
            [label]="actionsLabel()"
            [ariaLabel]="actionsLabel() + ' for ' + heading()"
            [items]="actions()"
            (selected)="action.emit($event)"
          />
        }
        <ng-content select="[primary]" />
      </div>
    </ff-page-header>
    <!-- Contextregel onder de titel: ff-page-header kent alleen een tekst (description), wij projecteren chips. -->
    <p class="wf-page-header__context">
      @if (context()) {
        {{ context() }}
      }
      <ng-content select="[context]" />
    </p>
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: var(--space-section);
    }
    .wf-page-header__context {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
      margin: 4px 0 0;
      color: var(--color-muted);
    }
    .wf-page-header__context:empty {
      display: none;
    }
    .wf-page-header__actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
  `,
})
export class PageHeader {
  readonly heading = input.required<string>();
  /** Eén regel context (configuratie, opslag, aantallen). Geen tweede kaart of banner. */
  readonly context = input('');
  readonly actions = input<MenuItem[]>([]);
  readonly actionsLabel = input('Actions');
  readonly action = output<string>();
}
