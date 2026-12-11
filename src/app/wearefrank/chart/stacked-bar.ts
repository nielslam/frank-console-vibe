import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ChartFrame } from './chart-frame';
import { formatValue } from './chart-scale';

/** Statuskleuren alleen voor toestand; `series` is de neutrale reekskleur. */
export type SegmentTone = 'ok' | 'neutral' | 'warn' | 'error' | 'series';

export interface StackSegment {
  key: string;
  label: string;
  value: number;
  tone: SegmentTone;
  /** Optionele link naar de gefilterde lijst. */
  link?: { path: string; query?: Record<string, string> };
}

export interface StackRow {
  label: string;
  segments: StackSegment[];
}

/**
 * Gestapelde balk: één of meer rijen, delen van een geheel. 2px lucht tussen segmenten, legenda
 * met totalen (identiteit nooit alleen via kleur), fout gearceerd als tweede codering.
 */
@Component({
  selector: 'wf-stacked-bar',
  imports: [ChartFrame, RouterLink],
  template: `
    <wf-chart-frame
      #frame
      [caption]="caption()"
      [note]="note()"
      [summary]="summary()"
      [columns]="columns()"
      [rows]="table()"
    >
      <ul class="legend">
        @for (key of keys(); track key.key) {
          <li>
            <span class="swatch" [attr.data-tone]="key.tone" aria-hidden="true"></span>
            {{ key.label }} <strong>{{ key.total }}</strong>
          </li>
        }
      </ul>
      <div class="stack" [class.stack--rows]="rows().length > 1">
        @for (row of rows(); track row.label) {
          @if (rows().length > 1) {
            <span class="stack__label" [title]="row.label">{{ row.label }}</span>
          }
          <span class="stack__bar">
            @for (segment of visible(row); track segment.key) {
              @if (segment.link) {
                <a
                  class="stack__seg"
                  [attr.data-tone]="segment.tone"
                  [style.flex-grow]="segment.value"
                  [routerLink]="segment.link.path"
                  [queryParams]="segment.link.query"
                  [attr.aria-label]="text(row, segment)"
                  (mouseenter)="frame.show($event.target, text(row, segment))"
                  (focus)="frame.show($event.target, text(row, segment))"
                  (blur)="frame.hide()"
                ></a>
              } @else {
                <span
                  class="stack__seg"
                  tabindex="0"
                  role="img"
                  [attr.data-tone]="segment.tone"
                  [style.flex-grow]="segment.value"
                  [attr.aria-label]="text(row, segment)"
                  (mouseenter)="frame.show($event.target, text(row, segment))"
                  (focus)="frame.show($event.target, text(row, segment))"
                  (blur)="frame.hide()"
                ></span>
              }
            } @empty {
              <span class="stack__none">Geen</span>
            }
            @if (rows().length > 1 && rest(row) > 0) {
              <span class="stack__rest" [style.flex-grow]="rest(row)" aria-hidden="true"></span>
            }
          </span>
          @if (rows().length > 1) {
            <span class="stack__total">{{ total(row) }}</span>
          }
        }
      </div>
    </wf-chart-frame>
  `,
  styleUrl: './chart.css',
})
export class StackedBar {
  readonly rows = input.required<StackRow[]>();
  readonly caption = input.required<string>();
  readonly note = input('');
  /** Zelfstandig naamwoord voor de eenheid, bijvoorbeeld "adapters" of "berichten". */
  readonly noun = input('items');
  readonly rowHeader = input('Groep');

  readonly keys = computed(() => {
    const keys = new Map<string, { key: string; label: string; tone: SegmentTone; sum: number }>();
    for (const row of this.rows())
      for (const segment of row.segments) {
        const known = keys.get(segment.key);
        if (known) known.sum += segment.value;
        else keys.set(segment.key, { ...segment, sum: segment.value });
      }
    return [...keys.values()].map((key) => ({ ...key, total: formatValue(key.sum) }));
  });
  readonly summary = computed(() => {
    const parts = this.keys().map((key) => `${key.total} ${key.label.toLocaleLowerCase()}`);
    return `${this.caption()}: ${parts.join(', ')} ${this.noun()}.`;
  });
  readonly columns = computed(() => [
    this.rowHeader(),
    ...this.keys().map((key) => key.label),
    'Totaal',
  ]);
  readonly table = computed(() =>
    this.rows().map((row) => [
      row.label,
      ...this.keys().map((key) =>
        formatValue(row.segments.find((segment) => segment.key === key.key)?.value ?? 0),
      ),
      this.total(row),
    ]),
  );

  /** Rijen delen één schaal: de grootste rij vult de breedte, de rest blijft lucht. */
  rest(row: StackRow): number {
    const sum = (r: StackRow) => r.segments.reduce((total, segment) => total + segment.value, 0);
    return Math.max(...this.rows().map(sum)) - sum(row);
  }

  visible(row: StackRow): StackSegment[] {
    return row.segments.filter((segment) => segment.value > 0);
  }

  total(row: StackRow): string {
    return formatValue(row.segments.reduce((sum, segment) => sum + segment.value, 0));
  }

  text(row: StackRow, segment: StackSegment): string {
    const prefix = this.rows().length > 1 ? `${row.label} · ` : '';
    return `${prefix}${segment.label}: ${formatValue(segment.value)} ${this.noun()}`;
  }
}
