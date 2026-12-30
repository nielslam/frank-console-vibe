import {
  Component,
  ElementRef,
  computed,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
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

/** Bevestiging voor elke mutatie: toont bron, berichten en verwachte gevolgen. */
@Component({
  selector: 'app-message-action-dialog',
  imports: [ImpactPreview],
  template: `
    <dialog
      #dialog
      class="modal action-dialog"
      aria-labelledby="action-title"
      aria-describedby="action-consequence"
      (cancel)="$event.preventDefault(); cancelled.emit()"
    >
      @if (action(); as current) {
        <h2 id="action-title">{{ current.title }}</h2>
        <p id="action-consequence" class="modal__description">{{ current.consequence }}</p>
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
          <label class="action-type">
            <span
              >Type <strong class="mono">{{ name }}</strong> to confirm</span
            >
            <input
              class="input mono"
              type="text"
              autocomplete="off"
              spellcheck="false"
              [value]="typed()"
              (input)="typed.set($any($event.target).value)"
            />
          </label>
        }
        <div class="modal__footer">
          <button type="button" class="btn" (click)="cancelled.emit()">Cancel</button>
          <button
            type="button"
            class="btn btn--primary"
            [class.btn--danger]="current.danger"
            [disabled]="blocked()"
            (click)="confirmed.emit()"
          >
            {{ current.confirmLabel }}
          </button>
        </div>
      }
    </dialog>
  `,
  styles: `
    .action-dialog {
      width: min(34rem, calc(100vw - 32px));
    }
    .action-source {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      gap: 6px 16px;
      margin: 0 0 20px;
      font-size: 0.8125rem;
    }
    .action-source dt {
      color: var(--color-muted);
    }
    .action-source dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .action-type {
      display: grid;
      gap: 6px;
      margin: 0 0 16px;
      font-size: 0.8125rem;
    }
    .action-ids {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .mono {
      font-family: var(--font-mono);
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
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    effect(() => {
      const element = this.dialog().nativeElement;
      if (this.action()) {
        if (!element.open) {
          this.typed.set('');
          element.showModal();
        }
        // Veilige standaard: focus op Annuleren, niet op de mutatie.
        queueMicrotask(() => element.querySelector<HTMLButtonElement>('.btn')?.focus());
      } else if (element.open) {
        element.close();
      }
    });
  }
}
