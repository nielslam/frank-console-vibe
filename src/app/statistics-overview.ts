import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FrankApi } from './frank-api';
import { BarChart, BarDatum, Stat, compact, formatValue, share } from './wearefrank/chart';
import { Icon } from './wearefrank/icon';

interface AdapterRow {
  configuration: string;
  name: string;
  state: string;
  messagesProcessed?: number;
  messagesInError?: number;
  errorStoreMessageCount?: number;
}

export type SortKey = 'name' | 'processed' | 'inError' | 'errorStore';

/** Sorteert op een kolom; gelijke waarden op naam en configuratie, zodat de volgorde vast is. */
export function sortRows(
  rows: readonly AdapterRow[],
  key: SortKey,
  descending: boolean,
): AdapterRow[] {
  const value = (row: AdapterRow): number | string =>
    key === 'name'
      ? row.name.toLocaleLowerCase()
      : key === 'processed'
        ? (row.messagesProcessed ?? 0)
        : key === 'inError'
          ? (row.messagesInError ?? 0)
          : (row.errorStoreMessageCount ?? 0);
  const direction = descending ? -1 : 1;
  return [...rows].sort((a, b) => {
    const left = value(a);
    const right = value(b);
    const primary =
      typeof left === 'number' && typeof right === 'number'
        ? left - right
        : String(left).localeCompare(String(right));
    return (
      primary * direction ||
      a.name.localeCompare(b.name) ||
      a.configuration.localeCompare(b.configuration)
    );
  });
}

const PRESETS: Record<string, { key: SortKey; descending: boolean; label: string }> = {
  fouten: { key: 'inError', descending: true, label: 'Meeste fouten' },
  verwerkt: { key: 'processed', descending: true, label: 'Meest verwerkt' },
};

/**
 * `/statistics`: alle adapters naast elkaar, uit één `GET /adapters?expanded=all` (geen
 * verzoek per adapter). Sorteerbaar; een klik opent de statistieken van één adapter.
 */
@Component({
  selector: 'app-statistics-overview',
  imports: [BarChart, Icon, RouterLink, Stat],
  template: `
    <header class="page-header status-header">
      <div>
        <p class="eyebrow">Overzicht</p>
        <h1>Statistieken</h1>
        <p>Berichten en fouten per adapter sinds de start van elke adapter.</p>
      </div>
      <button type="button" class="btn" (click)="load()" [disabled]="loading()">
        <wf-icon name="refresh" [size]="16" />Vernieuwen
      </button>
    </header>

    @if (error()) {
      <div class="banner banner--warn" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span>
        <strong class="banner__title">{{ error() }}</strong>
      </div>
    }
    @if (loading() && !rows().length) {
      <p role="status">Statistieken laden…</p>
    }

    @if (rows().length) {
      <div class="kpis">
        <wf-stat label="Adapters" [value]="rows().length" hint="met berichttellingen" />
        <wf-stat
          label="Berichten verwerkt"
          [value]="compact(sum('messagesProcessed'))"
          hint="sinds start"
        />
        <wf-stat
          label="Berichten in fout"
          [value]="compact(sum('messagesInError'))"
          [hint]="sum('messagesInError') ? 'sinds start' : 'geen fouten sinds start'"
          [tone]="sum('messagesInError') ? 'error' : 'ok'"
        />
        <wf-stat
          label="In foutopslag"
          [value]="compact(sum('errorStoreMessageCount'))"
          [hint]="sum('errorStoreMessageCount') ? 'wachten op afhandeling' : 'foutopslag leeg'"
          [tone]="sum('errorStoreMessageCount') ? 'warn' : 'ok'"
        />
      </div>

      <div class="panel chart-panel">
        <wf-bar-chart
          caption="Meeste fouten per adapter"
          note="Top 10, berichten in fout sinds start"
          labelHeader="Adapter"
          valueHeader="In fout"
          [data]="errorBars()"
          empty="Geen berichten in fout. Alles is zonder fouten verwerkt."
        />
      </div>

      <section class="panel" aria-labelledby="stats-table-title">
        <div class="table-head">
          <h2 id="stats-table-title">Alle adapters</h2>
          <div class="segmented" role="group" aria-label="Snel sorteren">
            @for (preset of presets; track preset.id) {
              <button
                type="button"
                [attr.aria-pressed]="sort().key === preset.key && sort().descending"
                (click)="choose(preset.key, true)"
              >
                {{ preset.label }}
              </button>
            }
          </div>
        </div>
        <div class="table-scroll">
          <table class="table">
            <thead>
              <tr>
                @for (column of columns; track column.key) {
                  <th
                    scope="col"
                    [class.num]="column.key !== 'name'"
                    [attr.aria-sort]="
                      sort().key === column.key
                        ? sort().descending
                          ? 'descending'
                          : 'ascending'
                        : null
                    "
                  >
                    <button type="button" class="sort" (click)="toggle(column.key)">
                      {{ column.label }}
                      <span aria-hidden="true">{{
                        sort().key === column.key ? (sort().descending ? '↓' : '↑') : ''
                      }}</span>
                    </button>
                  </th>
                }
              </tr>
            </thead>
            <tbody>
              @for (row of sorted(); track row.configuration + '/' + row.name) {
                <tr>
                  <th scope="row">
                    @if (canOpen()) {
                      <a
                        [routerLink]="['/', row.configuration, 'adapter', row.name, 'statistics']"
                        >{{ row.name }}</a
                      >
                    } @else {
                      {{ row.name }}
                    }
                    <span class="sub">{{ row.configuration }}</span>
                  </th>
                  <td class="num">
                    <span class="mini">
                      <span class="mini__track" aria-hidden="true"
                        ><span
                          class="mini__bar"
                          [style.width.%]="share(row.messagesProcessed ?? 0, maxProcessed())"
                        ></span
                      ></span>
                      {{ format(row.messagesProcessed) }}
                    </span>
                  </td>
                  <td class="num" [class.bad]="(row.messagesInError ?? 0) > 0">
                    {{ format(row.messagesInError) }}
                  </td>
                  <td class="num">{{ format(row.errorStoreMessageCount ?? 0) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    }
  `,
  styles: `
    .kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
      gap: 12px;
      margin-bottom: 12px;
    }
    .chart-panel {
      margin-bottom: 12px;
    }
    .table-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 8px;
    }
    .table-head h2 {
      margin: 0;
    }
    .segmented {
      display: inline-flex;
      padding: 2px;
      border: 1px solid var(--color-border);
      border-radius: var(--radius);
      background: var(--color-surface-subtle);
    }
    .segmented button {
      min-height: 28px;
      padding: 4px 10px;
      border: 0;
      border-radius: var(--radius-sm);
      background: none;
      color: var(--color-muted);
      font: 600 0.75rem var(--font-heading);
    }
    .segmented button[aria-pressed='true'] {
      background: var(--color-surface);
      color: var(--color-ink);
      box-shadow: 0 1px 2px rgb(23 25 29 / 10%);
    }
    .sort {
      min-height: 28px;
      padding: 2px 4px;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
    }
    th.num .sort {
      margin-left: auto;
    }
    .sub {
      display: block;
      color: var(--color-muted);
      font-size: 0.75rem;
      font-weight: 500;
    }
    .mini {
      display: inline-flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
    }
    .mini__track {
      display: inline-block;
      width: 64px;
      height: 8px;
    }
    .mini__bar {
      display: block;
      height: 100%;
      min-width: 0;
      border-radius: 0 4px 4px 0;
      background: var(--chart-1);
    }
    .bad {
      color: var(--color-danger-text);
      font-weight: 700;
    }
    @media (max-width: 760px) {
      .segmented button,
      .sort {
        min-height: 44px;
      }
      .mini__track {
        width: 36px;
      }
    }
    @media (forced-colors: active) {
      .mini__bar {
        forced-color-adjust: none;
        background: CanvasText;
      }
    }
  `,
})
export class StatisticsOverview implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly api = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  readonly rows = signal<AdapterRow[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly sort = signal<{ key: SortKey; descending: boolean }>({
    key: 'inError',
    descending: true,
  });
  readonly presets = Object.entries(PRESETS).map(([id, preset]) => ({ id, ...preset }));
  readonly columns: Array<{ key: SortKey; label: string }> = [
    { key: 'name', label: 'Adapter' },
    { key: 'processed', label: 'Verwerkt' },
    { key: 'inError', label: 'In fout' },
    { key: 'errorStore', label: 'Foutopslag' },
  ];
  readonly canOpen = computed(() => this.api.permissions().has('getAdapterStatistics'));
  readonly sorted = computed(() => sortRows(this.rows(), this.sort().key, this.sort().descending));
  readonly maxProcessed = computed(() =>
    Math.max(0, ...this.rows().map((row) => row.messagesProcessed ?? 0)),
  );
  readonly errorBars = computed<BarDatum[]>(() =>
    sortRows(this.rows(), 'inError', true)
      .filter((row) => (row.messagesInError ?? 0) > 0)
      .slice(0, 10)
      .map((row) => ({
        label: row.name,
        value: row.messagesInError ?? 0,
        detail: `${row.configuration} · ${formatValue(row.messagesProcessed)} verwerkt`,
      })),
  );
  readonly compact = compact;
  readonly format = (value?: number) => formatValue(value ?? 0);
  readonly share = share;

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      const preset = PRESETS[params.get('sort') ?? ''];
      if (preset) this.sort.set({ key: preset.key, descending: preset.descending });
    });
    this.load();
  }

  sum(field: 'messagesProcessed' | 'messagesInError' | 'errorStoreMessageCount'): number {
    return this.rows().reduce((total, row) => total + (row[field] ?? 0), 0);
  }

  toggle(key: SortKey): void {
    const current = this.sort();
    this.choose(key, current.key === key ? !current.descending : key !== 'name');
  }

  choose(key: SortKey, descending: boolean): void {
    this.sort.set({ key, descending });
    const preset = Object.entries(PRESETS).find(
      ([, value]) => value.key === key && value.descending === descending,
    )?.[0];
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { sort: preset ?? null },
      replaceUrl: true,
    });
  }

  load(): void {
    this.loading.set(true);
    this.http
      .get<Record<string, AdapterRow>>(this.api.apiRoot + 'adapters', {
        params: { expanded: 'all' },
      })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (adapters) => {
          // Alleen tellingen en namen overnemen; berichten en eigenschappen blijven buiten beeld.
          this.rows.set(
            Object.values(adapters).map((adapter) => ({
              configuration: adapter.configuration,
              name: adapter.name,
              state: adapter.state,
              messagesProcessed: adapter.messagesProcessed,
              messagesInError: adapter.messagesInError,
              errorStoreMessageCount: adapter.errorStoreMessageCount,
            })),
          );
          this.loading.set(false);
          this.error.set('');
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.error.set(
            `Statistieken konden niet worden geladen (${error.status || 'netwerkfout'}).`,
          );
        },
      });
  }
}
