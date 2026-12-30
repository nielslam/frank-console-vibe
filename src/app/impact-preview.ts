import { Component, input } from '@angular/core';
import { Impact } from './impact';
import { AdvancedOnly } from './wearefrank/view-only';

/** Compacte 'Impact'-lijst in bevestigingen; rustig, met waarschuwingstoon bij risico. */
@Component({
  selector: 'app-impact-preview',
  imports: [AdvancedOnly],
  template: `
    @if (impact(); as current) {
      @if (current.stage) {
        <p
          class="banner impact-stage"
          [class.banner--danger]="current.stage === 'PRD'"
          [class.banner--warn]="current.stage !== 'PRD'"
          data-testid="impact-stage"
        >
          <span class="banner__icon" aria-hidden="true">▲</span>
          <span
            ><strong
              >{{ current.stage === 'PRD' ? 'Production' : 'Acceptance' }} ({{
                current.stage
              }})</strong
            >: this action affects a
            {{ current.stage === 'PRD' ? 'production' : 'acceptance' }} environment.</span
          >
        </p>
      }
      <section
        class="impact"
        [class.impact--warn]="current.risky"
        aria-label="Impact"
        data-testid="impact"
      >
        <h3 class="impact__title">Impact</h3>
        @if (current.state === 'loading') {
          <p class="impact__loading" role="status">Checking impact…</p>
        } @else {
          <ul>
            @for (line of current.lines; track $index) {
              <li [class.impact__warn]="line.warn">
                {{ line.text }}
                @if (line.detail) {
                  <span *wfAdvancedOnly class="impact__detail mono">{{ line.detail }}</span>
                }
              </li>
            }
          </ul>
        }
      </section>
    }
  `,
  styles: `
    .impact-stage {
      margin-bottom: 12px;
    }
    .impact {
      margin: 0 0 16px;
      padding: 10px 16px;
      border-left: 3px solid var(--color-border, #ccc);
      font-size: 0.8125rem;
    }
    .impact--warn {
      border-left-color: var(--color-warn, #c80);
    }
    .impact__title {
      margin: 0 0 4px;
      font-size: 0.75rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--color-muted);
    }
    .impact ul {
      margin: 0;
      padding-left: 1.1em;
    }
    .impact li + li {
      margin-top: 2px;
    }
    .impact__warn {
      font-weight: 600;
    }
    .impact__detail {
      display: block;
      color: var(--color-muted);
      font-family: var(--font-mono);
      font-size: 0.75rem;
      overflow-wrap: anywhere;
    }
    .impact__loading {
      margin: 0;
      color: var(--color-muted);
    }
  `,
})
export class ImpactPreview {
  readonly impact = input<Impact | null | undefined>(null);
}
