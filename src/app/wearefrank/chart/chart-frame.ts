import { Component, ElementRef, input, signal, viewChild } from '@angular/core';
import {
  FfButton,
  FfTable,
  FfTableCell,
  FfTableContainer,
  FfTableHeaderCell,
  FfTableHeaderRow,
  FfTableRow,
} from '@frankframework/ui-angular';

export type ChartCell = string | number;

let next = 0;

/**
 * Omlijsting voor elke grafiek: `<figure>` met bijschrift, een samenvattend label voor
 * hulptechnologie en een knop "Show as table" die dezelfde cijfers als echte tabel toont
 * (WCAG 1.1.1). Ook de hover-/focus-tooltip van de grafiek in de inhoud woont hier.
 */
@Component({
  selector: 'wf-chart-frame',
  imports: [
    FfButton,
    FfTable,
    FfTableCell,
    FfTableContainer,
    FfTableHeaderCell,
    FfTableHeaderRow,
    FfTableRow,
  ],
  template: `
    <figure class="wf-chart" [attr.aria-labelledby]="id">
      <div class="wf-chart__head">
        <figcaption [id]="id">
          {{ caption() }}
          @if (note()) {
            <span class="wf-chart__note">{{ note() }}</span>
          }
        </figcaption>
        @if (rows().length) {
          <button
            type="button"
            ff-button
            variant="ghost"
            size="sm"
            class="wf-chart__toggle"
            [attr.aria-pressed]="table()"
            (click)="table.set(!table())"
          >
            Show as table
          </button>
        }
      </div>
      <div
        #plot
        class="wf-chart__plot"
        role="group"
        [attr.aria-label]="summary()"
        [hidden]="table()"
        (mouseleave)="hide()"
      >
        <ng-content />
        <div
          class="wf-chart__tip"
          aria-hidden="true"
          [hidden]="!tip()"
          [style.left.px]="tip()?.x"
          [style.top.px]="tip()?.y"
        >
          {{ tip()?.text }}
        </div>
      </div>
      @if (table()) {
        <ff-table-container class="wf-chart__table">
          <table ff-table [attr.aria-labelledby]="id">
            <thead>
              <tr ff-header-row>
                @for (column of columns(); track $index) {
                  <th ff-header-cell scope="col" [class.num]="$index > 0">{{ column }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (row of rows(); track $index) {
                <tr ff-row>
                  @for (cell of row; track $index) {
                    @if ($first) {
                      <th scope="row">{{ cell }}</th>
                    } @else {
                      <td ff-cell class="num">{{ cell }}</td>
                    }
                  }
                </tr>
              }
            </tbody>
          </table>
        </ff-table-container>
      }
    </figure>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .wf-chart {
      margin: 0;
      min-width: 0;
    }
    .wf-chart__head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 4px 12px;
      margin-bottom: 8px;
    }
    figcaption {
      font: 700 0.875rem/1.3 var(--font-heading);
      color: var(--color-ink);
    }
    .wf-chart__note {
      display: block;
      color: var(--color-muted);
      font: 500 0.75rem/1.4 var(--font-ui);
    }
    .wf-chart__toggle[aria-pressed='true'] {
      background: var(--ff-color-action-subtle);
    }
    /* Grafiek scrolt binnen eigen vak, nooit de pagina (390px). */
    .wf-chart__plot {
      position: relative;
      overflow-x: auto;
      padding: 4px 2px 2px;
    }
    .wf-chart__plot[hidden] {
      display: none;
    }
    .wf-chart__tip {
      position: absolute;
      z-index: 2;
      transform: translate(-50%, calc(-100% - 6px));
      padding: 4px 8px;
      border-radius: var(--radius-sm);
      background: var(--color-black);
      color: var(--color-on-action);
      font: 600 0.75rem/1.3 var(--font-ui);
      white-space: nowrap;
      pointer-events: none;
    }
    .wf-chart__tip[hidden] {
      display: none;
    }
    .wf-chart__table {
      display: block;
      max-height: 24rem;
      overflow: auto;
    }
    @media (forced-colors: active) {
      .wf-chart__tip {
        border: 1px solid CanvasText;
      }
    }
  `,
})
export class ChartFrame {
  readonly caption = input.required<string>();
  readonly note = input('');
  /** Samenvatting voor schermlezers: wat laat de grafiek zien en wat valt op. */
  readonly summary = input.required<string>();
  readonly columns = input<string[]>([]);
  readonly rows = input<ChartCell[][]>([]);
  readonly table = signal(false);
  readonly tip = signal<{ text: string; x: number; y: number } | null>(null);
  protected readonly id = `wf-chart-${++next}`;
  private readonly plot = viewChild.required<ElementRef<HTMLElement>>('plot');

  /** Tooltip boven het element (muis of toetsenbordfocus). */
  show(target: EventTarget | null, text: string): void {
    if (!(target instanceof Element)) return;
    const plot = this.plot().nativeElement;
    const box = plot.getBoundingClientRect();
    const mark = target.getBoundingClientRect();
    this.tip.set({
      text,
      x: Math.min(
        Math.max(mark.left - box.left + plot.scrollLeft + mark.width / 2, 60),
        plot.scrollWidth - 60,
      ),
      y: mark.top - box.top + plot.scrollTop,
    });
  }

  hide(): void {
    this.tip.set(null);
  }
}
