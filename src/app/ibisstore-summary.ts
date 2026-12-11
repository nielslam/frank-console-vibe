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
import { Icon } from './wearefrank/icon';

/**
 * `/ibisstore-summary` (Ibisstore Summary): aantallen per type, slot en datum. Een directe link met
 * `?datasource=` vraagt de samenvatting meteen op, zoals de bestaande console. Links naar de
 * berichtopslag verschijnen alleen met `browseMessages`; de bestemming toetst zelf verder.
 */
@Component({
  selector: 'app-ibisstore-summary',
  imports: [BarChart, Icon, RouterLink],
  template: `
    <header class="page-header">
      <div>
        <p class="eyebrow">Geavanceerd · Database</p>
        <h1>Ibisstore-overzicht</h1>
        <p>Aantallen berichten in de IBISSTORE per type, slot en datum. Alleen lezen.</p>
      </div>
    </header>
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />Naar Geavanceerd</a>
    </p>
    @if (loadError()) {
      <div class="banner banner--danger" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span><span>{{ loadError() }}</span>
      </div>
    }
    <form class="card" novalidate (submit)="$event.preventDefault(); show(datasource())">
      <div class="settings-grid">
        <div class="field">
          <label for="summary-datasource">Datasource</label>
          <select id="summary-datasource" (change)="datasource.set($any($event.target).value)">
            @for (name of datasources(); track name) {
              <option [value]="name" [selected]="name === datasource()">{{ name }}</option>
            }
          </select>
        </div>
      </div>
      <div class="form-actions">
        <button type="submit" class="btn btn--primary" [disabled]="loading() || !datasource()">
          <wf-icon name="stats" [size]="16" />{{ loading() ? 'Bezig…' : 'Samenvatting tonen' }}
        </button>
      </div>
    </form>
    <p class="visually-hidden" aria-live="polite">
      {{ loading() ? 'Samenvatting wordt opgehaald' : rows() ? 'Samenvatting geladen' : '' }}
    </p>
    @if (error()) {
      <div class="banner banner--danger" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span><span>{{ error() }}</span>
      </div>
    }
    @if (rows(); as list) {
      <section class="card result-card" aria-labelledby="summary-title">
        <div class="result-card__head">
          <h2 id="summary-title" tabindex="-1">Samenvatting · {{ shownFor() }}</h2>
        </div>
        <div class="summary-chart">
          <wf-bar-chart
            caption="Berichten per slot"
            [note]="
              slotBars().length > 12
                ? 'De 12 grootste slots; de tabel hieronder toont alles.'
                : 'Per type en slot'
            "
            labelHeader="Slot"
            valueHeader="Berichten"
            [data]="slotBars().slice(0, 12)"
            empty="Geen berichten in de IBISSTORE."
          />
        </div>
        <div class="table-scroll">
          <table class="table">
            <caption class="visually-hidden">
              Berichten per type en slot
            </caption>
            <thead>
              <tr>
                <th scope="col">Type</th>
                <th scope="col">Slot</th>
                <th scope="col">Adapter</th>
                <th scope="col" class="num">Berichten</th>
                <th scope="col">Per datum</th>
                <th scope="col"><span class="visually-hidden">Openen</span></th>
              </tr>
            </thead>
            <tbody>
              @for (row of list; track row.type + row.name) {
                @for (slot of row.slots ?? []; track slot.id) {
                  <tr>
                    <td>
                      <strong>{{ row.type }}</strong> · {{ types[row.type] ?? row.name }}
                    </td>
                    <th scope="row" class="mono">{{ slot.id }}</th>
                    <td>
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
                        <span class="hint">Niet gekoppeld</span>
                      }
                    </td>
                    <td class="num">{{ slot.msgcount }}</td>
                    <td>
                      <ul class="summary-dates">
                        @for (date of slot.dates ?? []; track date.id) {
                          <li>{{ date.id }}: {{ date.count }}</li>
                        }
                      </ul>
                    </td>
                    <td>
                      @if (link(row.type, slot); as target) {
                        <a [routerLink]="target"
                          >Berichten<span class="visually-hidden"> van {{ slot.id }}</span></a
                        >
                      }
                    </td>
                  </tr>
                }
              } @empty {
                <tr>
                  <td colspan="6">De IBISSTORE is leeg.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    }
  `,
  styleUrls: ['./logging.css', './scheduling.css', './testing.css', './advanced.css'],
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
          this.loadError.set(failureText(error, 'Datasources ophalen')),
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
          this.error.set(failureText(error, 'Samenvatting ophalen'));
        },
      });
  }
}
