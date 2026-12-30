import { Component, input, output } from '@angular/core';
import { ActionMenu, MenuItem } from './action-menu';

/**
 * Vaste paginakop (docs/design-system.md, 'Rust en weergaven'): titel, één regel context,
 * één primaire actie rechts en de rest in “Actions ▾”.
 *
 * <wf-page-header heading="Error store" context="MessagesDemo · InvoiceProcessor"
 *   [actions]="menu" (action)="run($event)">
 *   <wf-status-chip context tone="bad">Error</wf-status-chip>
 *   <button primary class="btn btn--primary" (click)="resend()">Resend</button>
 * </wf-page-header>
 */
@Component({
  selector: 'wf-page-header',
  imports: [ActionMenu],
  template: `
    <header class="page-header wf-page-header">
      <div class="wf-page-header__text">
        <h1>{{ heading() }}</h1>
        <!-- Eén ng-content: Angular projecteert niet in een slot binnen @if/@else. -->
        <p class="wf-page-header__context">
          @if (context()) {
            {{ context() }}
          }
          <ng-content select="[context]" />
        </p>
      </div>
      <div class="wf-page-header__actions">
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
    </header>
  `,
  styles: `
    :host {
      display: block;
    }
    .wf-page-header__text {
      min-width: 0;
      flex: 1 1 20rem;
    }
    .wf-page-header__context {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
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
