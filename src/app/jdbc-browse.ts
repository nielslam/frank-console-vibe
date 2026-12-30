import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BrowseInput, ResultTable, browseErrors, browseTable, unescapeHtml } from './advanced';
import { AdvancedApi } from './advanced-api';
import { failureText } from './message-store-api';
import {
  FfButton,
  FfCheckbox,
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
  FfTextInput,
} from '@frankframework/ui-angular';
import { focusField } from './jdbc-query';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';

type Field = 'datasource' | 'table' | 'minRow' | 'maxRow';

/**
 * `/jdbc/browse-tables` (Browse JDBC Tables): leest rijen uit één tabel. Datasource, tabel,
 * filter, sortering en rijbereik staan in de URL zodat een weergave deelbaar is; celwaarden niet.
 * Frank toetst `browseJdbcTable` (DataAdmin, Admin, Tester).
 */
@Component({
  selector: 'app-jdbc-browse',
  imports: [
    FfButton,
    FfCheckbox,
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
    FfTextInput,
    Icon,
    PageHeader,
    RouterLink,
  ],
  template: `
    <wf-page-header heading="Browse Tables" context="Browse the rows of a table. Read-only." />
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
      (submit)="$event.preventDefault(); submit()"
    >
      <div class="form-grid">
        <ff-form-field label="Datasource" data-field="datasource" [error]="shown().datasource">
          <ff-select
            placeholder="Choose a datasource"
            [options]="datasourceOptions()"
            [value]="input().datasource || null"
            (valueChange)="patch({ datasource: $event ?? '' })"
          />
        </ff-form-field>
        <ff-form-field label="Table" data-field="table" [error]="shown().table">
          <input
            ff-input
            type="text"
            autocomplete="off"
            spellcheck="false"
            placeholder="IBISSTORE"
            [value]="input().table"
            (input)="patch({ table: $any($event.target).value })"
          />
        </ff-form-field>
        <ff-form-field label="Filter (WHERE)">
          <input
            ff-input
            type="text"
            autocomplete="off"
            spellcheck="false"
            [value]="input().where"
            (input)="patch({ where: $any($event.target).value })"
          />
        </ff-form-field>
        <ff-form-field label="Sort order (ORDER BY)">
          <input
            ff-input
            type="text"
            autocomplete="off"
            spellcheck="false"
            [value]="input().order"
            (input)="patch({ order: $any($event.target).value })"
          />
        </ff-form-field>
        @for (field of rangeFields; track field.key) {
          <ff-form-field
            [label]="field.label"
            [attr.data-field]="field.key"
            [error]="shown()[field.key]"
          >
            <input
              ff-input
              type="number"
              min="1"
              inputmode="numeric"
              [value]="input()[field.key]"
              (input)="setRange(field.key, $any($event.target).value)"
            />
          </ff-form-field>
        }
        <ff-checkbox
          [checked]="input().numberOfRowsOnly"
          (checkedChange)="patch({ numberOfRowsOnly: $event })"
          >Only the number of rows</ff-checkbox
        >
      </div>
      <div class="form-actions">
        <button ff-button type="submit" [disabled]="loading()">
          <wf-icon name="search" [size]="16" />{{ loading() ? 'Running…' : 'Browse' }}
        </button>
      </div>
    </form>

    <p class="visually-hidden" aria-live="polite">
      {{ loading() ? 'Reading table' : result() ? result()!.rows.length + ' rows loaded' : '' }}
    </p>
    @if (error()) {
      <ff-page-banner status="error" [title]="error()" />
    }
    @if (result(); as rows) {
      <section ff-panel padding="lg" class="result-card" aria-labelledby="browse-result-title">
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
        <ff-table-container tabindex="0" role="region" aria-label="Table rows">
          <table ff-table class="result-table">
            <caption class="visually-hidden">
              Rows of
              {{
                input().table
              }}
            </caption>
            <thead>
              <tr ff-header-row>
                @for (column of rows.columns; track $index) {
                  <th ff-header-cell scope="col">{{ column }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (row of rows.rows; track $index) {
                <tr ff-row>
                  @for (cell of row; track $index) {
                    <td ff-cell kind="mono" [title]="cell">{{ cell }}</td>
                  }
                </tr>
              } @empty {
                <tr ff-row>
                  <td ff-cell kind="muted" [attr.colspan]="rows.columns.length || 1">
                    No rows in this range.
                  </td>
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
export class JdbcBrowse implements OnInit {
  private readonly api = inject(AdvancedApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly rangeFields: Array<{ key: 'minRow' | 'maxRow'; label: string }> = [
    { key: 'minRow', label: 'First row' },
    { key: 'maxRow', label: 'Last row' },
  ];
  readonly datasources = signal<string[]>([]);
  readonly datasourceOptions = computed(() =>
    this.datasources().map((name) => ({ value: name, label: name })),
  );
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
      focusField(this.host.nativeElement, first);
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
