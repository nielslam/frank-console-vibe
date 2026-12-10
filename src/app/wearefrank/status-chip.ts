import { Component, input } from '@angular/core';

/** Statuspil: randloos, volledig rond, getinte achtergrond met gekleurde tekst en stip (driehoek bij warn). */
@Component({
  selector: 'wf-status-chip',
  standalone: true,
  template:
    '<span class="status-chip" [class]="\'status-chip status-chip--\' + tone()"><span class="status-chip__dot" aria-hidden="true"></span><ng-content /></span>',
  styles: [
    `
      :host {
        display: inline-flex;
      }
      .status-chip {
        align-items: center;
        display: inline-flex;
        gap: 6px;
        border-radius: 999px;
        padding: 2px 9px;
        color: var(--color-muted);
        background: var(--color-surface-subtle);
        font: 600 0.75rem/18px var(--font-heading);
        white-space: nowrap;
      }
      .status-chip__dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: currentColor;
      }
      .status-chip--good {
        color: var(--color-success-text);
        background: var(--color-success-tint);
      }
      .status-chip--warn {
        color: var(--color-warn-text);
        background: var(--color-warn-tint);
      }
      .status-chip--warn .status-chip__dot {
        width: 0;
        height: 0;
        border-radius: 0;
        border: 4px solid transparent;
        border-bottom: 7px solid currentColor;
        border-top: 0;
        background: none;
      }
      .status-chip--info {
        color: var(--color-indigo);
        background: var(--color-indigo-tint);
      }
      .status-chip--error {
        color: var(--color-danger-text);
        background: var(--color-danger-tint);
      }
    `,
  ],
})
export class StatusChip {
  readonly tone = input<'neutral' | 'good' | 'warn' | 'error' | 'info'>('neutral');
}
