import { Component, computed, input } from '@angular/core';
import { ChartFrame } from './chart-frame';
import { ChartUnit, formatValue, niceMax, share, tickLabel, ticks } from './chart-scale';

export interface BarDatum {
  label: string;
  value: number;
  /** Optioneel bereik (minimum–maximum) dat als dun streepje over de staaf loopt. */
  min?: number;
  max?: number;
  /** Kort asetiket (staand), bijvoorbeeld "09" voor "09:00". */
  short?: string;
  /** Extra tekst in tooltip en tabel, bijvoorbeeld "10 metingen". */
  detail?: string;
}

/**
 * Staafdiagram met één reeks, liggend of staand. Dunne staven met 4px ronde datakant op een
 * gedeelde basislijn, 2px lucht ertussen, alleen de hoogste waarde direct gelabeld; de rest via
 * tooltip (hover en Tab) en de tabelweergave.
 */
@Component({
  selector: 'wf-bar-chart',
  imports: [ChartFrame],
  template: `
    @if (!hasData()) {
      <div class="wf-chart-empty">
        <strong>{{ caption() }}</strong>
        <p class="muted">{{ empty() }}</p>
      </div>
    } @else {
      <wf-chart-frame
        #frame
        [caption]="caption()"
        [note]="note()"
        [summary]="summary()"
        [columns]="columns()"
        [rows]="rows()"
      >
        @if (orientation() === 'horizontal') {
          <div class="hbars" [style.--grid]="gridStep()">
            @for (bar of bars(); track $index) {
              <span class="hbars__label" [title]="bar.label">{{ bar.label }}</span>
              <span
                class="hbars__track"
                tabindex="0"
                role="img"
                [attr.aria-label]="bar.text"
                (mouseenter)="frame.show($event.target, bar.text)"
                (focus)="frame.show($event.target, bar.text)"
                (blur)="frame.hide()"
              >
                <span class="hbars__bar" [style.width.%]="bar.size"></span>
                @if (bar.range; as range) {
                  <span
                    class="hbars__range"
                    [style.left.%]="range.from"
                    [style.width.%]="range.to - range.from"
                  ></span>
                }
                @if (bar.peak) {
                  <span class="hbars__value" [style.left.%]="bar.labelAt">{{ bar.value }}</span>
                }
              </span>
            }
            <span></span>
            <span class="hbars__axis" aria-hidden="true">
              @for (tick of axis(); track $index) {
                <span [style.left.%]="tick.at">{{ tick.label }}</span>
              }
            </span>
          </div>
        } @else {
          <div class="vbars" [style.--columns]="bars().length">
            <span class="vbars__axis" aria-hidden="true">
              @for (tick of axis(); track $index) {
                <span [style.bottom.%]="tick.at">{{ tick.label }}</span>
              }
            </span>
            <span class="vbars__plot">
              @for (tick of axis(); track $index) {
                <span class="vbars__grid" [style.bottom.%]="tick.at" aria-hidden="true"></span>
              }
              @for (bar of bars(); track $index) {
                <span
                  class="vbars__col"
                  tabindex="0"
                  role="img"
                  [attr.aria-label]="bar.text"
                  (mouseenter)="frame.show($event.target, bar.text)"
                  (focus)="frame.show($event.target, bar.text)"
                  (blur)="frame.hide()"
                >
                  <span class="vbars__bar" [style.height.%]="bar.size"></span>
                  @if (bar.peak) {
                    <span class="vbars__value" [style.bottom.%]="bar.size">{{ bar.value }}</span>
                  }
                </span>
              }
            </span>
            <span></span>
            <span class="vbars__labels" aria-hidden="true">
              @for (bar of bars(); track $index) {
                <span>{{ $index % labelEvery() === 0 ? bar.short : '' }}</span>
              }
            </span>
          </div>
        }
      </wf-chart-frame>
    }
  `,
  styleUrl: './chart.css',
})
export class BarChart {
  readonly data = input.required<BarDatum[]>();
  readonly caption = input.required<string>();
  readonly note = input('');
  readonly orientation = input<'horizontal' | 'vertical'>('horizontal');
  readonly unit = input<ChartUnit>('count');
  readonly labelHeader = input('Naam');
  readonly valueHeader = input('Waarde');
  /** Staand: alleen elke n-de categorie krijgt een asetiket (bijvoorbeeld elke 3 uur). */
  readonly labelEvery = input(1);
  readonly empty = input('Nog geen gegevens.');

  /** Waar: elke datum is een meting, ook met waarde 0 (bijv. gemiddelde onder 0,05 ms). */
  readonly zeroIsData = input(false);

  readonly hasData = computed(() =>
    this.zeroIsData()
      ? this.data().length > 0
      : this.data().some((datum) => datum.value > 0),
  );
  private readonly ranged = computed(() =>
    this.data().some((datum) => datum.min != null && datum.max != null),
  );
  readonly top = computed(() =>
    niceMax(Math.max(0, ...this.data().map((datum) => Math.max(datum.value, datum.max ?? 0)))),
  );
  readonly axis = computed(() =>
    ticks(this.top(), this.orientation() === 'horizontal' ? 2 : 2).map((value) => ({
      at: share(value, this.top()),
      label: tickLabel(value, this.unit()),
    })),
  );
  readonly gridStep = computed(() => '50%');
  readonly bars = computed(() => {
    const data = this.data();
    const peak = data.reduce(
      (best, datum, index) => (datum.value > (data[best]?.value ?? -1) ? index : best),
      0,
    );
    return data.map((datum, index) => {
      const value = formatValue(datum.value, this.unit());
      const range =
        datum.min != null && datum.max != null
          ? {
              from: share(datum.min, this.top()),
              to: share(datum.max, this.top()),
            }
          : null;
      const size = share(datum.value, this.top());
      return {
        label: datum.label,
        short: datum.short ?? datum.label,
        value,
        size,
        range,
        peak: index === peak && datum.value > 0,
        labelAt: Math.max(size, range?.to ?? 0),
        text:
          `${datum.label}: ${value}` +
          (range
            ? ` (min ${formatValue(datum.min, this.unit())}, max ${formatValue(datum.max, this.unit())})`
            : '') +
          (datum.detail ? ` · ${datum.detail}` : ''),
      };
    });
  });
  readonly summary = computed(() => {
    const data = this.data();
    const peak = data.reduce((best, datum) => (datum.value > best.value ? datum : best), data[0]);
    return `${this.caption()}: ${data.length} ${data.length === 1 ? 'waarde' : 'waarden'}; hoogste ${peak?.label} met ${formatValue(peak?.value, this.unit())}.`;
  });
  readonly columns = computed(() => [
    this.labelHeader(),
    this.valueHeader(),
    ...(this.ranged() ? ['Minimum', 'Maximum'] : []),
    ...(this.data().some((datum) => datum.detail) ? ['Toelichting'] : []),
  ]);
  readonly rows = computed(() =>
    this.data().map((datum) => [
      datum.label,
      formatValue(datum.value, this.unit()),
      ...(this.ranged()
        ? [formatValue(datum.min, this.unit()), formatValue(datum.max, this.unit())]
        : []),
      ...(this.data().some((item) => item.detail) ? [datum.detail ?? ''] : []),
    ]),
  );
}
