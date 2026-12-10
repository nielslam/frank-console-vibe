import { Component, ElementRef, effect, input, output, viewChild } from '@angular/core';

export interface MessageAction {
  title: string;
  /** Bron: configuratie, adapter, receiver of pipe en opslag. */
  source: Array<{ label: string; value: string }>;
  /** Bericht-ID's waarop de actie werkt. */
  messages: string[];
  consequence: string;
  confirmLabel: string;
  danger?: boolean;
}

/** Bevestiging voor elke mutatie: toont bron, berichten en verwachte gevolgen. */
@Component({
  selector: 'app-message-action-dialog',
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
          <dt>{{ current.messages.length === 1 ? 'Bericht' : 'Berichten' }}</dt>
          <dd>
            <ul class="action-ids">
              @for (id of current.messages.slice(0, 8); track id) {
                <li class="mono">{{ id }}</li>
              }
            </ul>
            @if (current.messages.length > 8) {
              <span class="muted">en nog {{ current.messages.length - 8 }} berichten</span>
            }
          </dd>
        </dl>
        <div class="modal__footer">
          <button type="button" class="btn" (click)="cancelled.emit()">Annuleren</button>
          <button
            type="button"
            class="btn btn--primary"
            [class.btn--danger]="current.danger"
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
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    effect(() => {
      const element = this.dialog().nativeElement;
      if (this.action()) {
        if (!element.open) element.showModal();
        // Veilige standaard: focus op Annuleren, niet op de mutatie.
        queueMicrotask(() => element.querySelector<HTMLButtonElement>('.btn')?.focus());
      } else if (element.open) {
        element.close();
      }
    });
  }
}
