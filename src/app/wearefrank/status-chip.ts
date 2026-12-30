import { Component, computed, input } from '@angular/core';
import { FfTag } from '@frankframework/ui-angular';
import type { TagTone } from '@frankframework/ui-angular';

const TONES: Record<StatusTone, { tone: TagTone; glyph: string }> = {
  neutral: { tone: 'neutral', glyph: '○' },
  good: { tone: 'success', glyph: '●' },
  warn: { tone: 'warning', glyph: '▲' },
  error: { tone: 'error', glyph: '✕' },
  info: { tone: 'info', glyph: '◐' },
};

export type StatusTone = 'neutral' | 'good' | 'warn' | 'error' | 'info';

/**
 * Statuspil op de library-tag (`ff-tag`) met de glyph uit de canonieke statussen (kleur + glyph + label).
 * Niet `ff-status-badge`: die kent alleen vaste labels als tekst, wij projecteren eigen inhoud.
 */
@Component({
  selector: 'wf-status-chip',
  imports: [FfTag],
  template:
    '<ff-tag [tone]="style().tone"><span class="status-chip__glyph" aria-hidden="true" [attr.data-glyph]="style().glyph"></span><ng-content /></ff-tag>',
  styles: `
    :host {
      display: inline-flex;
    }
    /* Glyph via CSS: geen tekst in textContent, zodat het label alleen de statusnaam is. */
    .status-chip__glyph::before {
      content: attr(data-glyph);
      font-size: 0.625rem;
      line-height: 1;
    }
  `,
})
export class StatusChip {
  readonly tone = input<StatusTone>('neutral');
  protected readonly style = computed(() => TONES[this.tone()] ?? TONES.neutral);
}
