import { Component, computed, effect, input, output, signal } from '@angular/core';
import { FfButton, FfFormField, FfModal, FfTextInput } from '@frankframework/ui-angular';
import { Impact } from './impact';
import { ImpactPreview } from './impact-preview';

export interface MessageAction {
  title: string;
  /** Bron: configuratie, adapter, receiver of pipe en opslag. */
  source: Array<{ label: string; value: string }>;
  /** Bericht-ID's waarop de actie werkt. */
  messages: string[];
  consequence: string;
  confirmLabel: string;
  danger?: boolean;
  /** Impactvoorbeeld: aantal, opslag, doeltoestand (zie impact.ts). */
  impact?: Impact | null;
}

/**
 * Bevestiging voor elke mutatie: toont bron, berichten en verwachte gevolgen. Op `ff-modal`
 * (CDK-dialoog: focus blijft binnen, Escape sluit, focus terug naar de opener), net als
 * `app-confirm-dialog`: rol `dialog`, achtergrondklik sluit niet, focus start op Cancel.
 */
@Component({
  selector: 'app-message-action-dialog',
  imports: [FfButton, FfFormField, FfModal, FfTextInput, ImpactPreview],
  template: `
    <ff-modal
      layout="confirm"
      panelClass="action-dialog"
      [title]="action()?.title ?? ''"
      [subtitle]="action()?.consequence"
      [dismissable]="false"
      [open]="!!action()"
      (openChange)="$event || cancelled.emit()"
    >
      @if (action(); as current) {
        <dl class="action-source">
          @for (row of current.source; track row.label) {
            <dt>{{ row.label }}</dt>
            <dd class="mono">{{ row.value }}</dd>
          }
          <dt>{{ current.messages.length === 1 ? 'Message' : 'Messages' }}</dt>
          <dd>
            <ul class="action-ids">
              @for (id of current.messages.slice(0, 8); track id) {
                <li class="mono">{{ id }}</li>
              }
            </ul>
            @if (current.messages.length > 8) {
              <span class="muted">and {{ current.messages.length - 8 }} more messages</span>
            }
          </dd>
        </dl>
        <app-impact-preview [impact]="current.impact" />
        @if (current.impact?.typeToConfirm; as name) {
          <ff-form-field class="action-type" [label]="'Type ' + name + ' to confirm'">
            <input
              ff-input
              class="mono"
              type="text"
              autocomplete="off"
              spellcheck="false"
              [value]="typed()"
              (input)="typed.set($any($event.target).value)"
            />
          </ff-form-field>
        }
      }
      @if (action(); as current) {
        <ng-container footer>
          <button ff-button variant="secondary" class="action-cancel" (click)="cancelled.emit()">
            Cancel
          </button>
          <button
            ff-button
            [variant]="current.danger ? 'danger' : 'primary'"
            [disabled]="blocked()"
            (click)="confirmed.emit()"
          >
            {{ current.confirmLabel }}
          </button>
        </ng-container>
      }
    </ff-modal>
  `,
  styles: `
    ::ng-deep .action-dialog {
      width: min(34rem, calc(100vw - 32px));
    }
    .action-source {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      gap: 6px 16px;
      margin: 0 0 20px;
      padding: 12px 16px;
      border-radius: var(--ff-radius-control);
      background: var(--ff-color-bg-subtle);
      font-size: 0.8125rem;
    }
    .action-source dt {
      color: var(--ff-color-text-secondary);
    }
    .action-source dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .action-type {
      display: block;
      margin: 0 0 16px;
    }
    .action-ids {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .mono {
      font-family: var(--ff-font-family-mono);
      font-size: 0.75rem;
    }
  `,
})
export class MessageActionDialog {
  readonly action = input<MessageAction | null>(null);
  readonly typed = signal('');
  readonly blocked = computed(() => {
    const impact = this.action()?.impact;
    if (!impact) return false;
    if (impact.state === 'loading') return true;
    return !!impact.typeToConfirm && this.typed().trim() !== impact.typeToConfirm;
  });
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();

  constructor() {
    effect(() => {
      if (!this.action()) return;
      this.typed.set('');
      // Veilige standaard: focus op Annuleren, niet op de mutatie (knelpunt 5: de CDK zet de focus
      // eerst op de dialoog zelf; daarna, in de volgende taak, naar Annuleren).
      setTimeout(() =>
        document.querySelector<HTMLButtonElement>('.cdk-overlay-container .action-cancel')?.focus(),
      );
    });
  }
}
