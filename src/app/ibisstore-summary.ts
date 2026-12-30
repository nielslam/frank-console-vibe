import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { STORE_TYPES, SummaryRow, SummarySlot, summaryLink } from './advanced';
import { AdvancedApi } from './advanced-api';
import { FrankApi } from './frank-api';
import { failureText } from './message-store-api';
import { BarChart, BarDatum } from './wearefrank/chart';
import {
  FfButton,
  FfFormField,
  FfPageBanner,
  FfPanel,
  FfSelect,
  FfTable,
  FfTableCell,
  FfTableContainer,
  FfTableHeaderCell,
  FfTableHeaderRow,
  FfTableRow,
} from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';

/**
 * `/ibisstore-summary` (Ibisstore Summary): aantallen per type, slot en datum. Een directe link met
 * `?datasource=` vraagt de samenvatting meteen op, zoals de bestaande console. Links naar de
 * berichtopslag verschijnen alleen met `browseMessages`; de bestemming toetst zelf verder.
 */
@Component({
  selector: 'app-ibisstore-summary',
  imports: [
    BarChart,
    FfButton,
    FfFormField,
    FfPageBanner,
    FfPanel,
    FfSelect,
    FfTable,
    FfTableCell,
    FfTableContainer,
    FfTableHeaderCell,
    FfTableHeaderRow,
    FfTableRow,
    Icon,
    PageHeader,
    RouterLink,
  ],
  template: `
    <wf-page-header
      heading="Ibisstore Summary"
      context="Message counts in the IBISSTORE per type, slot and date. Read-only."
    />
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />To Advanced</a>
    </p>
    @if (loadError()) {
      <ff-page-banner status="error" [title]="loadError()" />
    }
    <form
      ff-panel
      padding="lg"
      class="tool-form"
      novalidate
      (submit)="$event.preventDefault(); show(datasource())"
    >
      <div class="form-grid">
        <ff-form-field label="Datasource">
          <ff-select
            placeholder="No datasource available"
            [options]="datasourceOptions()"
            [value]="datasource() || null"
            (valueChange)="datasource.set($event ?? '')"
          />
        </ff-form-field>
      </div>
      <div class="form-actions">
        <button ff-button type="submit" [disabled]="loading() || !datasource()">
          <wf-icon name="stats" [size]="16" />{{ loading() ? 'Running…' : 'Show summary' }}
        </button>
      </div>
    </form>
    <p class="visually-hidden" aria-live="polite">
      {{ loading() ? 'Fetching summary' : rows() ? 'Summary loaded' : '' }}
    </p>
    @if (error()) {
      <ff-page-banner status="error" [title]="error()" />
    }
    @if (rows(); as list) {
      <section ff-panel padding="lg" class="result-card" aria-labelledby="summary-title">
        <div class="result-card__head">
          <h2 id="summary-title" tabindex="-1">Summary · {{ shownFor() }}</h2>
        </div>
        <div class="summary-chart">
          <wf-bar-chart
            caption="Messages per slot"
            [note]="
              slotBars().length > 12
                ? 'The 12 largest slots; the table below shows everything.'
                : 'Per type and slot'
            "
            labelHeader="Slot"
            valueHeader="Messages"
            [data]="slotBars().slice(0, 12)"
            empty="No messages in the IBISSTORE."
          />
        </div>
        <ff-table-container>
          <table ff-table>
            <caption class="visually-hidden">
              Messages per type and slot
            </caption>
            <thead>
              <tr ff-header-row>
                <th ff-header-cell scope="col">Type</th>
                <th ff-header-cell scope="col">Slot</th>
                <th ff-header-cell scope="col">Adapter</th>
                <th ff-header-cell scope="col" class="num">Messages</th>
                <th ff-header-cell scope="col">Per date</th>
                <th ff-header-cell scope="col"><span class="visually-hidden">Open</span></th>
              </tr>
            </thead>
            <tbody>
              @for (row of list; track row.type + row.name) {
                @for (slot of row.slots ?? []; track slot.id) {
                  <tr ff-row>
                    <td ff-cell>
                      <strong>{{ row.type }}</strong> · {{ types[row.type] ?? row.name }}
                    </td>
                    <th scope="row" class="mono">{{ slot.id }}</th>
                    <td ff-cell>
                      @if (slot.adapter) {
                        {{ slot.configuration }} / {{ slot.adapter }}
                        @if (slot.receiver || slot.pipe) {
                          <span class="hint">
                            ·
                            {{
                              slot.receiver ? 'receiver ' + slot.receiver : 'pipe ' + slot.pipe
                            }}</span
                          >
                        }
                      } @else {
                        <span class="hint">Not linked</span>
                      }
                    </td>
                    <td ff-cell class="num">{{ slot.msgcount }}</td>
                    <td ff-cell>
                      <ul class="summary-dates">
                        @for (date of slot.dates ?? []; track date.id) {
                          <li>{{ date.id }}: {{ date.count }}</li>
                        }
                      </ul>
                    </td>
                    <td ff-cell>
                      @if (link(row.type, slot); as target) {
                        <a [routerLink]="target"
                          >Messages<span class="visually-hidden"> of {{ slot.id }}</span></a
                        >
                      }
                    </td>
                  </tr>
                }
              } @empty {
                <tr ff-row>
                  <td ff-cell kind="muted" colspan="6">The IBISSTORE is empty.</td>
                </tr>
              }
            </tbody>
          </table>
        </ff-table-container>
      </section>
    }
  `,
  styleUrl: './advanced.css',
})
export class IbisstoreSummary implements OnInit {
  private readonly api = inject(AdvancedApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  readonly types = STORE_TYPES;
  /** Grootste slots eerst; label met type en adapter, zodat de staaf zonder tabel leesbaar is. */
  readonly slotBars = computed<BarDatum[]>(() =>
    (this.rows() ?? [])
      .flatMap((row) =>
        (row.slots ?? []).map((slot) => ({
          label: `${row.type} · ${slot.adapter ?? slot.id}`,
          value: slot.msgcount,
          detail: `${this.types[row.type] ?? row.name} · slot ${slot.id}`,
        })),
      )
      .sort((a, b) => b.value - a.value),
  );
  readonly datasources = signal<string[]>([]);
  readonly datasourceOptions = computed(() =>
    this.datasources().map((name) => ({ value: name, label: name })),
  );
  readonly datasource = signal(this.route.snapshot.queryParamMap.get('datasource') ?? '');
  readonly shownFor = signal('');
  readonly rows = signal<SummaryRow[] | null>(null);
  readonly loading = signal(false);
  readonly loadError = signal('');
  readonly error = signal('');

  ngOnInit(): void {
    const direct = this.route.snapshot.queryParamMap.get('datasource');
    if (direct) this.show(direct);
    forkJoin({ jdbc: this.api.jdbc(), constants: this.api.constants() })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: ({ jdbc, constants }) => {
          this.datasources.set(jdbc.datasources);
          if (!this.datasource()) {
            const preferred = constants?.['jdbc.datasource.default'] ?? '';
            this.datasource.set(
              jdbc.datasources.includes(preferred) ? preferred : (jdbc.datasources[0] ?? ''),
            );
          }
        },
        error: (error: HttpErrorResponse) =>
          this.loadError.set(failureText(error, 'Fetching datasources')),
      });
  }

  link(type: string, slot: SummarySlot): string | null {
    return this.frank.permissions().has('browseMessages') ? summaryLink(type, slot) : null;
  }

  show(datasource: string): void {
    if (!datasource) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { datasource },
      replaceUrl: true,
    });
    this.loading.set(true);
    this.error.set('');
    this.api
      .summary(datasource)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (rows) => {
          this.loading.set(false);
          this.shownFor.set(datasource);
          this.rows.set(rows);
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.rows.set(null);
          this.error.set(failureText(error, 'Fetching the summary'));
        },
      });
  }
}
