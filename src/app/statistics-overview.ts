import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DatePipe } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { adapterTotals, errorRate, groupReplicas } from './aggregate';
import { Aggregator } from './aggregator';
import { ClusterService, REACH_TEXT } from './cluster';
import { FrankApi } from './frank-api';
import { BarChart, BarDatum, Stat, compact, formatValue, share } from './wearefrank/chart';
import { PageHeader } from './wearefrank/page-header';
import { AdvancedOnly } from './wearefrank/view-only';
import { ViewMode } from './settings/view-mode';
import { Icon } from './wearefrank/icon';

interface AdapterRow {
  configuration: string;
  name: string;
  state: string;
  messagesProcessed?: number;
  messagesInError?: number;
  errorStoreMessageCount?: number;
  /** All instances: op hoeveel instanties deze adapter staat, met tellingen per instantie. */
  instances?: string;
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
  errors: { key: 'inError', descending: true, label: 'Most errors' },
  processed: { key: 'processed', descending: true, label: 'Most processed' },
};

/**
 * `/statistics`: alle adapters naast elkaar, uit één `GET /adapters?expanded=all` (geen
 * verzoek per adapter). Sorteerbaar; een klik opent de statistieken van één adapter.
 */
@Component({
  selector: 'app-statistics-overview',
  imports: [AdvancedOnly, BarChart, DatePipe, Icon, PageHeader, RouterLink, Stat],
  template: `
    <wf-page-header
      heading="Statistics"
      [context]="
        'Messages and errors per adapter since each adapter started.' +
        (aggregated() ? ' Summed over all instances.' : '')
      "
    >
      <button primary type="button" class="btn" (click)="load()" [disabled]="loading()">
        <wf-icon name="refresh" [size]="16" />Refresh
      </button>
    </wf-page-header>

    @if (error()) {
      <div class="banner banner--warn" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span>
        <strong class="banner__title">{{ error() }}</strong>
      </div>
    }
    @if (aggregated() && !loading()) {
      <p class="muted" data-testid="answered">
        Based on {{ answered().length }} of {{ breakdown().length }} instances:
        {{ answered().join(', ') || 'none' }}.
      </p>
      @if (missing()) {
        <div class="banner banner--warn" role="status">
          <span class="banner__icon" aria-hidden="true">▲</span>
          <strong class="banner__title">Partial data</strong>
          <span>{{ missing() }} did not answer and is not included in the totals.</span>
        </div>
      }
    }
    @if (loading() && !rows().length) {
      <p role="status">Loading statistics…</p>
    }

    @if (rows().length) {
      <div class="kpis">
        <wf-stat label="Adapters" [value]="rows().length" hint="with message counts" />
        <wf-stat
          label="Messages processed"
          [value]="compact(sum('messagesProcessed'))"
          hint="since start"
        />
        <wf-stat
          label="Messages in error"
          [value]="compact(sum('messagesInError'))"
          [hint]="sum('messagesInError') ? 'since start' : 'no errors since start'"
          [tone]="sum('messagesInError') ? 'error' : 'ok'"
        />
        <wf-stat
          label="In error store"
          [value]="compact(sum('errorStoreMessageCount'))"
          [hint]="sum('errorStoreMessageCount') ? 'awaiting handling' : 'error store empty'"
          [tone]="sum('errorStoreMessageCount') ? 'warn' : 'ok'"
        />
      </div>

      <div *wfAdvancedOnly class="panel chart-panel">
        <wf-bar-chart
          caption="Most errors per adapter"
          note="Top 10, messages in error since start"
          labelHeader="Adapter"
          valueHeader="In error"
          [data]="errorBars()"
          empty="No messages in error. Everything was processed without errors."
        />
      </div>

      @if (aggregated() && view.advanced()) {
        <section class="panel chart-panel" aria-labelledby="per-instance-title">
          <h2 id="per-instance-title">Per instance</h2>
          <p class="muted">
            One row per instance on the same scale. The error rate is errors divided by messages
            processed on that instance; the total row divides the summed counts.
          </p>
          <div class="table-scroll">
            <table class="table" data-testid="statistics-per-instance">
              <thead>
                <tr>
                  <th scope="col">Instance</th>
                  <th scope="col">Data</th>
                  <th scope="col" class="num">Processed</th>
                  <th scope="col" class="num">In error</th>
                  <th scope="col" class="num">Error rate</th>
                  <th scope="col" class="num">Error store</th>
                </tr>
              </thead>
              <tbody>
                @for (row of breakdown(); track row.key) {
                  <tr>
                    <th scope="row">{{ row.label }}</th>
                    <td>
                      {{ reachText(row.reach) }}
                      @if (row.fetchedAt) {
                        <span class="sub">{{ row.fetchedAt | date: 'HH:mm:ss' }}</span>
                      }
                    </td>
                    @if (row.totals; as t) {
                      <td class="num">
                        <span class="mini">
                          <span class="mini__track" aria-hidden="true"
                            ><span
                              class="mini__bar"
                              [style.width.%]="share(t.processed, maxInstanceProcessed())"
                            ></span
                          ></span>
                          {{ format(t.processed) }}
                        </span>
                      </td>
                      <td class="num" [class.bad]="t.inError > 0">{{ format(t.inError) }}</td>
                      <td class="num">{{ rate(t.processed, t.inError) }}</td>
                      <td class="num">{{ format(t.errorStore) }}</td>
                    } @else {
                      <td class="num">–</td>
                      <td class="num">–</td>
                      <td class="num">–</td>
                      <td class="num">–</td>
                    }
                  </tr>
                }
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">All instances that answered</th>
                  <td></td>
                  <td class="num">{{ format(sum('messagesProcessed')) }}</td>
                  <td class="num">{{ format(sum('messagesInError')) }}</td>
                  <td class="num" data-testid="total-rate">
                    {{ rate(sum('messagesProcessed'), sum('messagesInError')) }}
                  </td>
                  <td class="num">{{ format(sum('errorStoreMessageCount')) }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      }

      <section class="panel" aria-labelledby="stats-table-title">
        <div class="table-head">
          <h2 id="stats-table-title">All adapters</h2>
          <div class="segmented" role="group" aria-label="Quick sort">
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
                    @if (row.instances) {
                      <span class="sub">{{ row.instances }}</span>
                    }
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
  protected readonly view = inject(ViewMode);
  private readonly api = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly cluster = inject(ClusterService);
  private readonly aggregator = inject(Aggregator);
  readonly aggregated = this.cluster.aggregated;
  readonly breakdown = computed(() =>
    this.aggregator.snapshots().map((snapshot) => ({
      key: this.cluster.key(snapshot.member),
      label: this.cluster.label(snapshot.member),
      reach: snapshot.reach,
      fetchedAt: snapshot.fetchedAt,
      totals: snapshot.reach === 'ok' ? adapterTotals(snapshot.adapters) : null,
    })),
  );
  readonly answered = computed(() =>
    this.breakdown()
      .filter((row) => row.totals)
      .map((row) => row.label),
  );
  readonly missing = computed(() =>
    this.aggregator
      .missing()
      .map((s) => this.cluster.label(s.member))
      .join(', '),
  );
  readonly maxInstanceProcessed = computed(() =>
    Math.max(0, ...this.breakdown().map((row) => row.totals?.processed ?? 0)),
  );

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
    { key: 'processed', label: 'Processed' },
    { key: 'inError', label: 'In error' },
    { key: 'errorStore', label: 'Error store' },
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
        detail: `${row.configuration} · ${formatValue(row.messagesProcessed)} processed`,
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

  reachText(reach: string): string {
    return REACH_TEXT[reach] ?? reach;
  }

  /** Gewogen: som fouten / som verwerkt. */
  rate(processed: number, inError: number): string {
    const value = errorRate(processed, inError);
    return value == null
      ? '–'
      : value.toLocaleString('en-GB', { style: 'percent', maximumFractionDigits: 2 });
  }

  /** All instances: replica's van dezelfde adapter als één rij, met de tellingen per instantie. */
  private async loadAggregated(): Promise<void> {
    this.loading.set(true);
    await this.aggregator.refresh(this.rows().length ? 0 : 15_000);
    const groups = groupReplicas(this.aggregator.adapters(), this.aggregator.responding());
    this.rows.set(
      groups.map((group) => ({
        configuration: group.configuration,
        name: group.name,
        state: group.state,
        messagesProcessed: group.processed,
        messagesInError: group.inError,
        errorStoreMessageCount: group.errorStore,
        instances: group.rows
          .map((row) => `${row.instance?.memberLabel}: ${formatValue(row.messagesProcessed ?? 0)}`)
          .join(' · '),
      })),
    );
    this.loading.set(false);
    this.error.set(
      this.aggregator.responding().length
        ? ''
        : 'No instance answered. Statistics could not be loaded.',
    );
  }

  load(): void {
    if (this.aggregated()) {
      void this.loadAggregated();
      return;
    }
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
          this.error.set(`Statistics could not be loaded (${error.status || 'network error'}).`);
        },
      });
  }
}
