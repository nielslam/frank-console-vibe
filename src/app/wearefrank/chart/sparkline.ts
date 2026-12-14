import { Component, computed, input } from '@angular/core';
import { ThroughputPoint, sparkPath, throughputSummary } from '../../watchlist';

/**
 * Kleine doorvoerlijn (één reeks, geen legenda: de kolomkop noemt hem). Toont 'collecting…' tot er
 * twee punten zijn. De aria-label vat bereik en huidige waarde samen; de title geeft per instantie.
 */
@Component({
  selector: 'wf-sparkline',
  template: `
    @if (geometry(); as g) {
      <span
        class="spark"
        role="img"
        tabindex="0"
        data-testid="sparkline"
        [attr.aria-label]="label()"
        [attr.title]="tooltip()"
      >
        <svg
          [attr.viewBox]="'0 0 ' + width + ' ' + height"
          [attr.width]="width"
          [attr.height]="height"
          aria-hidden="true"
        >
          <line
            class="spark__base"
            x1="0"
            [attr.y1]="height - 0.5"
            [attr.x2]="width"
            [attr.y2]="height - 0.5"
          />
          <path class="spark__line" [attr.d]="g.line" />
          <circle class="spark__now" [attr.cx]="g.x" [attr.cy]="g.y" r="2.5" />
        </svg>
      </span>
    } @else {
      <span class="spark spark--collecting muted" data-testid="sparkline-collecting"
        >collecting…</span
      >
    }
  `,
  styles: `
    :host {
      display: inline-block;
      vertical-align: middle;
    }
    .spark {
      display: inline-flex;
      align-items: center;
      min-height: 24px;
    }
    .spark:focus-visible {
      outline: 2px solid var(--chart-1-strong);
      outline-offset: 2px;
    }
    .spark--collecting {
      color: var(--color-muted);
      font: 500 0.75rem/1.3 var(--font-ui);
    }
    svg {
      overflow: visible;
    }
    .spark__base {
      stroke: var(--chart-axis);
      stroke-width: 1;
    }
    .spark__line {
      fill: none;
      stroke: var(--chart-1);
      stroke-width: 2;
      stroke-linejoin: round;
      stroke-linecap: round;
    }
    .spark__now {
      fill: var(--chart-1-strong);
      stroke: var(--color-surface, #fff);
      stroke-width: 2;
    }
  `,
})
export class Sparkline {
  readonly points = input<readonly ThroughputPoint[]>([]);
  /** Extra regels voor de tooltip, bijvoorbeeld per instantie. */
  readonly detail = input('');
  readonly width = 96;
  readonly height = 24;
  readonly geometry = computed(() => sparkPath(this.points(), this.width, this.height));
  readonly label = computed(() => throughputSummary(this.points()));
  readonly tooltip = computed(() => [this.label(), this.detail()].filter(Boolean).join('\n'));
}
