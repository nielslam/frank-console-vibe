import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BrowseInput, ResultTable, browseErrors, browseTable, unescapeHtml } from './advanced';
import { AdvancedApi } from './advanced-api';
import { failureText } from './message-store-api';
import { Icon } from './wearefrank/icon';

type Field = 'datasource' | 'table' | 'minRow' | 'maxRow';

/**
 * `/jdbc/browse-tables` (Browse JDBC Tables): leest rijen uit één tabel. Datasource, tabel,
 * filter, sortering en rijbereik staan in de URL zodat een weergave deelbaar is; celwaarden niet.
 * Frank toetst `browseJdbcTable` (DataAdmin, Admin, Tester).
 */
@Component({
  selector: 'app-jdbc-browse',
  imports: [Icon, RouterLink],
  template: `
    <header class="page-header">
      <div>
        <p class="eyebrow">Advanced · Database</p>
        <h1>Browse Tables</h1>
        <p>Browse the rows of a table. Read-only.</p>
      </div>
    </header>
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />To Advanced</a>
    </p>
    @if (loadError()) {
      <div class="banner banner--danger" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span><span>{{ loadError() }}</span>
      </div>
    }
    <form class="card" novalidate (submit)="$event.preventDefault(); submit()">
      <div class="settings-grid">
        <div class="field">
          <label for="browse-datasource">Datasource</label>
          <select
            id="browse-datasource"
            [attr.aria-invalid]="!!shown().datasource"
            [attr.aria-describedby]="shown().datasource ? 'browse-datasource-error' : null"
            (change)="patch({ datasource: $any($event.target).value })"
          >
            <option value="" [selected]="!input().datasource">Choose a datasource</option>
            @for (name of datasources(); track name) {
              <option [value]="name" [selected]="name === input().datasource">{{ name }}</option>
            }
          </select>
          @if (shown().datasource; as message) {
            <p class="field-error" id="browse-datasource-error">{{ message }}</p>
          }
        </div>
        <div class="field">
          <label for="browse-table">Table</label>
          <input
            id="browse-table"
            type="text"
            autocomplete="off"
            spellcheck="false"
            placeholder="IBISSTORE"
            [attr.aria-invalid]="!!shown().table"
            [attr.aria-describedby]="shown().table ? 'browse-table-error' : null"
            [value]="input().table"
            (input)="patch({ table: $any($event.target).value })"
          />
          @if (shown().table; as message) {
            <p class="field-error" id="browse-table-error">{{ message }}</p>
          }
        </div>
        <div class="field">
          <label for="browse-where">Filter (WHERE)</label>
          <input
            id="browse-where"
            type="text"
            autocomplete="off"
            spellcheck="false"
            [value]="input().where"
            (input)="patch({ where: $any($event.target).value })"
          />
        </div>
        <div class="field">
          <label for="browse-order">Sort order (ORDER BY)</label>
          <input
            id="browse-order"
            type="text"
            autocomplete="off"
            spellcheck="false"
            [value]="input().order"
            (input)="patch({ order: $any($event.target).value })"
          />
        </div>
        @for (field of rangeFields; track field.key) {
          <div class="field">
            <label [for]="'browse-' + field.key">{{ field.label }}</label>
            <input
              type="number"
              min="1"
              inputmode="numeric"
              [id]="'browse-' + field.key"
              [attr.aria-invalid]="!!shown()[field.key]"
              [attr.aria-describedby]="shown()[field.key] ? 'browse-' + field.key + '-error' : null"
              [value]="input()[field.key]"
              (input)="setRange(field.key, $any($event.target).value)"
            />
            @if (shown()[field.key]; as message) {
              <p class="field-error" [id]="'browse-' + field.key + '-error'">{{ message }}</p>
            }
          </div>
        }
        <label class="check">
          <input
            type="checkbox"
            [checked]="input().numberOfRowsOnly"
            (change)="patch({ numberOfRowsOnly: $any($event.target).checked })"
          />
          <span>Only the number of rows</span>
        </label>
      </div>
      <div class="form-actions">
        <button type="submit" class="btn btn--primary" [disabled]="loading()">
          <wf-icon name="search" [size]="16" />{{ loading() ? 'Running…' : 'Browse' }}
        </button>
      </div>
    </form>

    <p class="visually-hidden" aria-live="polite">
      {{ loading() ? 'Reading table' : result() ? result()!.rows.length + ' rows loaded' : '' }}
    </p>
    @if (error()) {
      <div class="banner banner--danger" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span><span>{{ error() }}</span>
      </div>
    }
    @if (result(); as rows) {
      <section class="card result-card" aria-labelledby="browse-result-title">
        <div class="result-card__head">
          <h2 id="browse-result-title" tabindex="-1">
            @if (rows.rows.length === 1) {
              1 row
            } @else {
              {{ rows.rows.length }} rows
            }
          </h2>
        </div>
        @if (query()) {
          <p class="hint mono">{{ query() }}</p>
        }
        <div class="table-scroll" tabindex="0" aria-label="Table rows">
          <table class="table result-table">
            <caption class="visually-hidden">
              Rows of
              {{
                input().table
              }}
            </caption>
            <thead>
              <tr>
                @for (column of rows.columns; track $index) {
                  <th scope="col">{{ column }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (row of rows.rows; track $index) {
                <tr>
                  @for (cell of row; track $index) {
                    <td class="mono" [title]="cell">{{ cell }}</td>
                  }
                </tr>
              } @empty {
                <tr>
                  <td [attr.colspan]="rows.columns.length || 1">No rows in this range.</td>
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
export class JdbcBrowse implements OnInit {
  private readonly api = inject(AdvancedApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  readonly rangeFields: Array<{ key: 'minRow' | 'maxRow'; label: string }> = [
    { key: 'minRow', label: 'First row' },
    { key: 'maxRow', label: 'Last row' },
  ];
  readonly datasources = signal<string[]>([]);
  readonly input = signal<BrowseInput>(fromParams(this.route.snapshot.queryParamMap));
  readonly submitted = signal(false);
  readonly loading = signal(false);
  readonly loadError = signal('');
  readonly error = signal('');
  readonly result = signal<ResultTable | null>(null);
  readonly query = signal('');
  readonly errors = computed(() => browseErrors(this.input()));
  readonly shown = computed<Partial<Record<Field, string>>>(() =>
    this.submitted() ? this.errors() : {},
  );

  ngOnInit(): void {
    this.api
      .jdbc()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (jdbc) => {
          this.datasources.set(jdbc.datasources);
          if (!this.input().datasource) this.patch({ datasource: jdbc.datasources[0] ?? '' });
          // Een gedeelde link met tabel toont meteen het resultaat.
          if (this.route.snapshot.queryParamMap.get('table')) this.submit();
        },
        error: (error: HttpErrorResponse) =>
          this.loadError.set(failureText(error, 'Fetching datasources')),
      });
  }

  patch(values: Partial<BrowseInput>): void {
    this.input.update((current) => ({ ...current, ...values }));
  }

  setRange(key: 'minRow' | 'maxRow', value: string): void {
    this.patch(key === 'minRow' ? { minRow: Number(value) } : { maxRow: Number(value) });
  }

  submit(): void {
    this.submitted.set(true);
    const errors = this.errors();
    const first = (['datasource', 'table', 'minRow', 'maxRow'] as const).find((key) => errors[key]);
    if (first) {
      document.querySelector<HTMLElement>('#browse-' + first)?.focus();
      return;
    }
    const input = this.input();
    void this.router.navigate([], {
      relativeTo: this.route,
      replaceUrl: true,
      queryParams: {
        datasource: input.datasource,
        table: input.table.trim(),
        where: input.where || null,
        order: input.order || null,
        minRow: input.minRow,
        maxRow: input.maxRow,
        count: input.numberOfRowsOnly ? 'true' : null,
      },
    });
    this.loading.set(true);
    this.error.set('');
    this.api
      .browse(input)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => {
          this.loading.set(false);
          this.query.set(unescapeHtml(data.query ?? ''));
          this.result.set(browseTable(data));
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.result.set(null);
          this.error.set(failureText(error, 'Reading the table'));
        },
      });
  }
}

function fromParams(params: { get(name: string): string | null }): BrowseInput {
  const number = (name: string, fallback: number) => {
    const value = Number(params.get(name));
    return Number.isInteger(value) && value > 0 ? value : fallback;
  };
  return {
    datasource: params.get('datasource') ?? '',
    table: params.get('table') ?? '',
    where: params.get('where') ?? '',
    order: params.get('order') ?? '',
    numberOfRowsOnly: params.get('count') === 'true',
    minRow: number('minRow', 1),
    maxRow: number('maxRow', 100),
  };
}
