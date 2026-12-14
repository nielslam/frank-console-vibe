import {
  ElementRef,
  Component,
  Directive,
  TemplateRef,
  computed,
  contentChild,
  contentChildren,
  inject,
  input,
  model,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ViewMode } from '../settings/view-mode';
import { DetailPanel } from './detail-panel';

export interface TableColumn<T> {
  key: string;
  label: string;
  /** Tekst in de cel; zonder `value` en zonder `wfCell`-sjabloon: `row[key]`. */
  value?: (row: T) => string | number | null | undefined;
  /** Alleen in Advanced (ids, adressen, ruwe waarden). */
  advancedOnly?: boolean;
  align?: 'start' | 'end';
  /** Monospace en zonder afbreken (ids, paden). */
  mono?: boolean;
  /** CSS-breedte, bijvoorbeeld '40%' of '8rem'. */
  width?: string;
}

/** Eigen celinhoud: `<ng-template wfCell="state" let-row>…</ng-template>`. */
@Directive({ selector: 'ng-template[wfCell]' })
export class CellTemplate {
  readonly wfCell = input.required<string>();
  readonly template = inject(TemplateRef);
}

/** Inhoud van het detailpaneel: `<ng-template wfDetail let-row>…</ng-template>`. */
@Directive({ selector: 'ng-template[wfDetail]' })
export class DetailTemplate {
  readonly template = inject(TemplateRef);
}

/**
 * Compacte tabel, één rij per item, met rijkeuze en detailpaneel rechts (lade op smalle schermen).
 * De eerste kolom is een knop: toetsenbord kiest met Tab + Enter, muis kan de hele rij aanklikken.
 * Kolommen met `advancedOnly` verdwijnen in Simple.
 */
@Component({
  selector: 'wf-data-table',
  imports: [NgTemplateOutlet, DetailPanel],
  host: { '[class.wf-data-table--with-detail]': '!!selectedRow()' },
  template: `
    <div class="wf-data-table__scroll">
      <table class="wf-data-table__table">
        <caption class="visually-hidden">
          {{
            caption()
          }}
        </caption>
        <thead>
          <tr>
            @for (column of shownColumns(); track column.key) {
              <th
                scope="col"
                [style.width]="column.width ?? null"
                [class.wf-data-table__end]="column.align === 'end'"
              >
                {{ column.label }}
              </th>
            }
          </tr>
        </thead>
        <tbody>
          @for (row of rows(); track rowKey()(row); let first = $first) {
            <tr
              [class.wf-data-table__row--selected]="rowKey()(row) === selected()"
              (click)="onRowClick($event, row)"
            >
              @for (column of shownColumns(); track column.key; let firstColumn = $first) {
                <td
                  [class.wf-data-table__end]="column.align === 'end'"
                  [class.wf-data-table__mono]="column.mono"
                  [attr.data-label]="column.label"
                >
                  @if (firstColumn && hasDetail()) {
                    <button
                      type="button"
                      class="wf-data-table__select"
                      [attr.data-row-key]="rowKey()(row)"
                      [attr.aria-expanded]="rowKey()(row) === selected()"
                      [attr.aria-controls]="panelId"
                      (click)="toggle(row); $event.stopPropagation()"
                    >
                      <ng-container *ngTemplateOutlet="cell; context: { column, row }" />
                    </button>
                  } @else {
                    <ng-container *ngTemplateOutlet="cell; context: { column, row }" />
                  }
                </td>
              }
            </tr>
          } @empty {
            <tr>
              <td class="wf-data-table__empty" [attr.colspan]="shownColumns().length">
                {{ emptyText() }}
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
    @if (hasDetail()) {
      <wf-detail-panel
        [open]="!!selectedRow()"
        [heading]="selectedRow() ? detailHeading()(selectedRow()!) : ''"
        [panelId]="panelId"
        [returnFocus]="selectButton()"
        (closed)="selected.set(null)"
      >
        @if (selectedRow(); as row) {
          <ng-container *ngTemplateOutlet="detail()!.template; context: { $implicit: row }" />
        }
      </wf-detail-panel>
    }
    <ng-template #cell let-column="column" let-row="row">
      @if (templateFor(column.key); as custom) {
        <ng-container *ngTemplateOutlet="custom; context: { $implicit: row }" />
      } @else {
        {{ text(column, row) }}
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 16px;
      align-items: start;
    }
    @media (min-width: 1100px) {
      :host(.wf-data-table--with-detail) {
        grid-template-columns: minmax(0, 1fr) minmax(18rem, 26rem);
      }
    }
    .wf-data-table__scroll {
      overflow-x: auto;
      border: 1px solid var(--color-border);
      border-radius: var(--radius);
      background: var(--color-surface);
    }
    .wf-data-table__table {
      width: 100%;
      border-collapse: collapse;
      font-size: var(--table-font-size, 0.8125rem);
    }
    th,
    td {
      padding: var(--row-pad-y, 10px) var(--row-pad-x, 12px);
      border-bottom: 1px solid var(--color-border);
      text-align: left;
      vertical-align: middle;
    }
    th {
      color: var(--color-muted);
      font-weight: 600;
      white-space: nowrap;
    }
    tbody tr:last-child td {
      border-bottom: 0;
    }
    tbody tr {
      cursor: pointer;
    }
    tbody tr:hover {
      background: var(--color-surface-subtle);
    }
    .wf-data-table__row--selected,
    .wf-data-table__row--selected:hover {
      background: var(--color-accent-tint);
      box-shadow: inset 3px 0 0 var(--color-accent);
    }
    .wf-data-table__end {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .wf-data-table__mono {
      font-family: var(--font-mono);
      font-size: 0.75rem;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 20rem;
    }
    .wf-data-table__select {
      /* WCAG 2.5.8: doel minstens 24px hoog. */
      min-height: 24px;
      padding: 0;
      border: 0;
      background: none;
      font: inherit;
      font-weight: 600;
      text-align: left;
      color: var(--color-ink);
    }
    .wf-data-table__select:hover {
      background: none;
      text-decoration: underline;
    }
    .wf-data-table__empty {
      color: var(--color-muted);
      cursor: default;
    }
    /* Smal: elke rij als blok met label vóór de waarde, geen horizontale scroll. */
    @media (max-width: 760px) {
      .wf-data-table__table thead {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
      }
      .wf-data-table__table,
      .wf-data-table__table tbody,
      .wf-data-table__table tr,
      .wf-data-table__table td {
        display: block;
      }
      .wf-data-table__table tr {
        padding: 8px 0;
        border-bottom: 1px solid var(--color-border);
      }
      .wf-data-table__table td {
        padding: 2px var(--row-pad-x, 12px);
        border: 0;
        text-align: left;
      }
      .wf-data-table__table td:not(:first-child)::before {
        content: attr(data-label) ': ';
        color: var(--color-muted);
      }
      .wf-data-table__mono {
        max-width: none;
      }
    }
  `,
})
export class DataTable<T> {
  private readonly view = inject(ViewMode);
  private readonly tableHost = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly rows = input.required<readonly T[]>();
  readonly columns = input.required<readonly TableColumn<T>[]>();
  readonly rowKey = input.required<(row: T) => string>();
  /** Toegankelijke naam van de tabel (verborgen caption). */
  readonly caption = input.required<string>();
  readonly detailHeading = input<(row: T) => string>((row) => this.rowKey()(row));
  readonly emptyText = input('Nothing to show.');
  /** Sleutel van de gekozen rij; twee-weg te binden en dus ook in de URL te bewaren. */
  readonly selected = model<string | null>(null);
  readonly panelId = 'wf-table-detail-' + Math.random().toString(36).slice(2, 8);

  private readonly cells = contentChildren(CellTemplate);
  readonly detail = contentChild(DetailTemplate);
  readonly hasDetail = computed(() => !!this.detail());
  readonly shownColumns = computed(() => this.view.columns(this.columns()));
  readonly selectedRow = computed(() => {
    const key = this.selected();
    return key === null ? undefined : this.rows().find((row) => this.rowKey()(row) === key);
  });

  templateFor(key: string): TemplateRef<unknown> | undefined {
    return this.cells().find((cell) => cell.wfCell() === key)?.template;
  }

  text(column: TableColumn<T>, row: T): string {
    const value = column.value ? column.value(row) : (row as Record<string, unknown>)[column.key];
    return value === null || value === undefined || value === '' ? '–' : String(value);
  }

  toggle(row: T): void {
    const key = this.rowKey()(row);
    this.selected.set(this.selected() === key ? null : key);
  }

  /** Klik op de rij (niet op een knop of link in de rij) kiest de rij. */
  onRowClick(event: MouseEvent, row: T): void {
    if (!this.hasDetail()) return;
    if ((event.target as HTMLElement).closest('a, button, input, select, textarea, label')) return;
    (event.currentTarget as HTMLElement)
      .querySelector<HTMLElement>('.wf-data-table__select')
      ?.focus();
    this.toggle(row);
  }

  /** Knop van de gekozen rij: krijgt de focus terug na sluiten (ook bij een ?selected=-deeplink). */
  selectButton(): HTMLElement | null {
    const key = this.selected();
    if (key === null || key === undefined) return null;
    const buttons =
      this.tableHost.nativeElement.querySelectorAll<HTMLElement>('.wf-data-table__select');
    return Array.from(buttons).find((b) => b.dataset['rowKey'] === String(key)) ?? null;
  }
}
