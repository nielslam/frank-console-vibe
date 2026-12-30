import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ClusterService, memberHost } from './cluster';
import { Impact } from './impact';
import { ImpactPreview } from './impact-preview';
import { Icon } from './wearefrank/icon';

export interface Confirmation {
  title: string;
  /** Wat er gebeurt, in gewone taal. */
  consequence: string;
  /** Doel van de actie: configuratie, versie, bestand. */
  target: Array<{ label: string; value: string }>;
  /** Extra waarschuwing, zoals onderbroken verwerking. */
  warning?: string;
  confirmLabel: string;
  danger?: boolean;
  /** Impactvoorbeeld: wat er concreet gebeurt (zie impact.ts). */
  impact?: Impact | null;
}

/** Bevestiging vóór elke configuratiemutatie, naar het Penpot-model (doelkaart, waarschuwing, knoppen rechts). */
@Component({
  selector: 'app-confirm-dialog',
  imports: [Icon, ImpactPreview],
  template: `
    <dialog
      #dialog
      class="modal confirm-dialog"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-consequence"
      (cancel)="$event.preventDefault(); cancelled.emit()"
    >
      @if (confirmation(); as current) {
        <div class="confirm-dialog__head">
          <h2 id="confirm-title">{{ current.title }}</h2>
          <button
            type="button"
            class="btn btn--ghost confirm-dialog__close"
            aria-label="Close"
            (click)="cancelled.emit()"
          >
            <wf-icon name="close" [size]="18" />
          </button>
        </div>
        <p id="confirm-consequence" class="modal__description">{{ current.consequence }}</p>
        <dl class="confirm-target">
          @if (instance(); as target) {
            <dt>Instance</dt>
            <dd class="mono" data-testid="confirm-instance">{{ target }}</dd>
          }
          @for (row of current.target; track row.label) {
            <dt>{{ row.label }}</dt>
            <dd class="mono">{{ row.value }}</dd>
          }
        </dl>
        @if (current.warning) {
          <p class="banner banner--warn confirm-warning">
            <span class="banner__icon" aria-hidden="true">▲</span><span>{{ current.warning }}</span>
          </p>
        }
        <app-impact-preview [impact]="current.impact" />
        @if (current.impact?.typeToConfirm; as name) {
          <label class="confirm-type">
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
    .confirm-dialog {
      width: min(34rem, calc(100vw - 32px));
    }
    .confirm-dialog__head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .confirm-dialog__head h2 {
      margin: 0;
    }
    .confirm-dialog__close {
      margin: -6px -8px 0 0;
      padding: 4px;
    }
    .confirm-target {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      gap: 6px 16px;
      margin: 0 0 16px;
      padding: 12px 16px;
      border-radius: var(--radius);
      background: var(--color-surface-subtle);
      font-size: 0.8125rem;
    }
    .confirm-target dt {
      color: var(--color-muted);
    }
    .confirm-target dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .confirm-type {
      display: grid;
      gap: 6px;
      margin: 0 0 16px;
      font-size: 0.8125rem;
    }
    .confirm-warning {
      margin-bottom: 16px;
    }
    .mono {
      font-family: var(--font-mono);
      font-size: 0.75rem;
    }
  `,
})
export class ConfirmDialog {
  readonly confirmation = input<Confirmation | null>(null);
  private readonly cluster = inject(ClusterService);
  /** In een cluster noemt elke bevestiging de instantie waarop de actie uitgevoerd wordt. */
  /** Optioneel: de actie gaat naar dit member in plaats van het gekozen member (All instances). */
  readonly memberId = input<string | null>(null);
  readonly instance = computed(() => {
    const id = this.memberId();
    const member = id
      ? this.cluster.members().find((candidate) => candidate.id === id)
      : this.cluster.selected();
    return member
      ? `${this.cluster.label(member)} · ${member.attributes?.name ?? memberHost(member)} · ${member.address}`
      : '';
  });
  /** Getypte naam voor PRD-bevestiging. */
  readonly typed = signal('');
  /** Bevestigen kan pas als de impact geladen is en (op PRD) de naam klopt. */
  readonly blocked = computed(() => {
    const impact = this.confirmation()?.impact;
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
      if (this.confirmation()) {
        if (!element.open) {
          this.typed.set('');
          element.showModal();
        }
        // Veilige standaard: focus op Annuleren, niet op de mutatie.
        queueMicrotask(() =>
          element.querySelector<HTMLButtonElement>('.modal__footer .btn')?.focus(),
        );
      } else if (element.open) {
        element.close();
      }
    });
  }
}
