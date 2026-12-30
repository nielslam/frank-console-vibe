import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FfButton, FfModal, FfPageBanner } from '@frankframework/ui-angular';
import { ClusterService, memberHost } from './cluster';
import { Impact } from './impact';
import { ImpactPreview } from './impact-preview';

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

/**
 * Bevestiging vóór elke configuratiemutatie, naar het Penpot-model (doelkaart, waarschuwing, knoppen
 * rechts), op `ff-modal` (CDK-dialoog: focus blijft binnen, Escape sluit, focus terug naar de opener).
 * Rol `dialog` en niet `alertdialog`: een klik op de achtergrond sluit niet (dismissable=false).
 */
@Component({
  selector: 'app-confirm-dialog',
  imports: [FfButton, FfModal, FfPageBanner, ImpactPreview],
  template: `
    <ff-modal
      layout="confirm"
      panelClass="confirm-dialog"
      [title]="confirmation()?.title ?? ''"
      [subtitle]="confirmation()?.consequence"
      [dismissable]="false"
      [open]="!!confirmation()"
      (openChange)="$event || cancelled.emit()"
    >
      @if (confirmation(); as current) {
        <div class="confirm-dialog__body">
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
            <ff-page-banner class="confirm-warning" status="warning" [title]="current.warning" />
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
        </div>
      }
      @if (confirmation(); as current) {
        <ng-container footer>
          <button ff-button variant="secondary" class="confirm-cancel" (click)="cancelled.emit()">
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
    ::ng-deep .confirm-dialog {
      width: min(34rem, calc(100vw - 32px));
    }
    .confirm-target {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      gap: 6px 16px;
      margin: 0 0 16px;
      padding: 12px 16px;
      border-radius: var(--radius);
      background: var(--color-surface-subtle);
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
    }
    .confirm-warning {
      display: block;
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
  constructor() {
    effect(() => {
      if (!this.confirmation()) return;
      this.typed.set('');
      // Veilige standaard: focus op Annuleren, niet op de mutatie. De CDK zet de focus eerst op de
      // dialoog zelf; daarna (volgende taak) naar Annuleren.
      setTimeout(() =>
        document
          .querySelector<HTMLButtonElement>('.cdk-overlay-container .confirm-cancel')
          ?.focus(),
      );
    });
  }
}
