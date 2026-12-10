import { Component, input } from '@angular/core';

@Component({
  selector: 'wf-status-chip',
  standalone: true,
  template:
    '<span class="status-chip" [class]="\'status-chip status-chip--\' + tone()"><span class="status-chip__dot"></span><ng-content /></span>',
  styles: [
    `
      :host {
        display: inline-flex;
      }
      .status-chip {
        align-items: center;
        display: inline-flex;
        gap: 0.45rem;
        border: 1px solid #dfe3e8;
        border-radius: 999px;
        padding: 0.32rem 0.62rem;
        color: #414751;
        background: #fff;
        font-size: 0.73rem;
        font-weight: 650;
        letter-spacing: 0.02em;
      }
      .status-chip__dot {
        width: 0.42rem;
        height: 0.42rem;
        border-radius: 50%;
        background: #68717c;
      }
      .status-chip--good .status-chip__dot {
        background: #24794e;
      }
      .status-chip--warn .status-chip__dot {
        background: #b27600;
      }
      .status-chip--error .status-chip__dot {
        background: #b42318;
      }
    `,
  ],
})
export class StatusChip {
  readonly tone = input<'neutral' | 'good' | 'warn' | 'error'>('neutral');
}
