import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { QueryInput, queryErrors, queryTable, readOnlyQuery } from './advanced';
import { AdvancedApi } from './advanced-api';
import { Confirmation, ConfirmDialog } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { failureText } from './message-store-api';
import {
  FfButton,
  FfCheckbox,
  FfCodeBlock,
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
  FfTextarea,
} from '@frankframework/ui-angular';
import type { SelectOption } from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';

/**
 * `/jdbc/execute-query` (Execute JDBC Query). Alleen de datasource staat in de URL; de query niet,
 * want die kan gegevens bevatten. Een query die geen leesquery is vraagt eerst bevestiging.
 * Frank toetst IbisTester (`executeJdbcQuery`).
 */
@Component({
  selector: 'app-jdbc-query',
  imports: [
    ConfirmDialog,
    FfButton,
    FfCheckbox,
    FfCodeBlock,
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
    FfTextarea,
    Icon,
    PageHeader,
    RouterLink,
  ],
  template: `
    <wf-page-header
      heading="Execute Query"
      context="Run an SQL query on a datasource of this instance."
    />
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />To Advanced</a>
    </p>
    <ff-page-banner status="warning" title="A query can change or delete data.">
      It depends on the query and the database permissions of the datasource. Anything other than a
      read query asks for confirmation first.
    </ff-page-banner>
    @if (loadError()) {
      <ff-page-banner status="error" [title]="loadError()" />
    }

    <form
      ff-panel
      padding="lg"
      class="tool-form"
      novalidate
      (submit)="$event.preventDefault(); ask()"
    >
      <div class="form-grid">
        <ff-form-field label="Datasource" data-field="datasource" [error]="shown().datasource">
          <ff-select
            placeholder="Choose a datasource"
            [options]="datasourceOptions()"
            [value]="input().datasource || null"
            (valueChange)="chooseDatasource($event ?? '')"
          />
        </ff-form-field>
        <ff-form-field label="Query type">
          <ff-select
            [options]="options(queryTypes())"
            [value]="input().queryType"
            (valueChange)="patch({ queryType: $event ?? input().queryType })"
          />
        </ff-form-field>
        <ff-form-field label="Result format">
          <ff-select
            [options]="options(resultTypes())"
            [value]="input().resultType"
            (valueChange)="patch({ resultType: $event ?? input().resultType })"
          />
        </ff-form-field>
        <ff-form-field
          class="field--wide"
          label="Query"
          data-field="query"
          help="Separate multiple statements with a semicolon. Ctrl/Cmd+Enter runs."
          [error]="shown().query"
        >
          <textarea
            ff-textarea
            class="query-input"
            rows="6"
            spellcheck="false"
            [value]="input().query"
            (input)="patch({ query: $any($event.target).value })"
            (keydown.control.enter)="ask()"
            (keydown.meta.enter)="ask()"
          ></textarea>
        </ff-form-field>
        <ff-checkbox
          [checked]="input().avoidLocking"
          (checkedChange)="patch({ avoidLocking: $event })"
          >Avoid locking</ff-checkbox
        >
        <ff-checkbox [checked]="input().trimSpaces" (checkedChange)="patch({ trimSpaces: $event })"
          >Trim spaces</ff-checkbox
        >
      </div>
      <div class="form-actions">
        <button ff-button type="submit" [disabled]="running() || !allowed()">
          <wf-icon name="play" [size]="16" />{{
            running() ? 'Running…' : readOnly() ? 'Run' : 'Run…'
          }}
        </button>
      </div>
    </form>

    <p class="visually-hidden" aria-live="polite">
      {{ running() ? 'Query is running' : result() !== null ? 'Result received' : '' }}
    </p>
    @if (error()) {
      <ff-page-banner status="error" [title]="error()" />
    }
    @if (result() !== null) {
      <section ff-panel padding="lg" class="result-card" aria-labelledby="query-result-title">
        <div class="result-card__head">
          <h2 id="query-result-title" tabindex="-1">Result</h2>
        </div>
        @if (table(); as rows) {
          <ff-table-container tabindex="0" role="region" aria-label="Result table">
            <table ff-table class="result-table">
              <caption class="visually-hidden">
                Result of the query,
                {{
                  rows.rows.length
                }}
                rows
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
                    <td ff-cell kind="muted" [attr.colspan]="rows.columns.length || 1">No rows.</td>
                  </tr>
                }
              </tbody>
            </table>
          </ff-table-container>
        } @else {
          <ff-code-block
            class="result-output"
            aria-label="Query output"
            wrap
            [code]="result() || '(empty output)'"
          />
        }
      </section>
    }

    <app-confirm-dialog
      [confirmation]="confirmation()"
      (confirmed)="confirm()"
      (cancelled)="confirmation.set(null)"
    />
  `,
  styleUrl: './advanced.css',
})
export class JdbcQuery implements OnInit {
  private readonly api = inject(AdvancedApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly datasources = signal<string[]>([]);
  readonly queryTypes = signal<string[]>(['AUTO', 'SELECT', 'OTHER']);
  readonly resultTypes = signal<string[]>(['csv', 'xml', 'json']);
  readonly environment = signal('');
  readonly input = signal<QueryInput>({
    datasource: this.route.snapshot.queryParamMap.get('datasource') ?? '',
    queryType: 'AUTO',
    resultType: 'csv',
    query: '',
    avoidLocking: false,
    trimSpaces: false,
  });
  readonly submitted = signal(false);
  readonly running = signal(false);
  readonly loadError = signal('');
  readonly error = signal('');
  readonly result = signal<string | null>(null);
  readonly confirmation = signal<Confirmation | null>(null);
  readonly allowed = computed(() => this.frank.permissions().has('executeJdbcQuery'));
  readonly readOnly = computed(() => readOnlyQuery(this.input()));
  readonly errors = computed(() => queryErrors(this.input()));
  readonly shown = computed(() => (this.submitted() ? this.errors() : {}));
  readonly table = computed(() => {
    const text = this.result();
    return text && this.lastType === 'json' ? queryTable(text) : null;
  });
  private lastType = 'csv';
  readonly datasourceOptions = computed(() => this.options(this.datasources()));

  options(values: readonly string[]): SelectOption[] {
    return values.map((value) => ({ value, label: value }));
  }

  ngOnInit(): void {
    forkJoin({ jdbc: this.api.jdbc(), info: this.api.info(), constants: this.api.constants() })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: ({ jdbc, info, constants }) => {
          this.datasources.set(jdbc.datasources);
          this.queryTypes.set(jdbc.queryTypes);
          this.resultTypes.set(jdbc.resultTypes);
          this.environment.set(`${info.instance.name} · ${info['dtap.stage']}`);
          if (!this.input().datasource) {
            const preferred = constants?.['jdbc.datasource.default'];
            this.patch({
              datasource: jdbc.datasources.includes(preferred ?? '')
                ? preferred!
                : (jdbc.datasources[0] ?? ''),
            });
          }
        },
        error: (error: HttpErrorResponse) =>
          this.loadError.set(failureText(error, 'Fetching datasources')),
      });
  }

  patch(values: Partial<QueryInput>): void {
    this.input.update((current) => ({ ...current, ...values }));
  }

  chooseDatasource(datasource: string): void {
    this.patch({ datasource });
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { datasource: datasource || null },
      replaceUrl: true,
    });
  }

  ask(): void {
    if (!this.allowed() || this.running()) return;
    this.submitted.set(true);
    const errors = this.errors();
    if (errors.datasource || errors.query) {
      focusField(this.host.nativeElement, errors.datasource ? 'datasource' : 'query');
      return;
    }
    if (this.readOnly()) return this.confirm();
    const input = this.input();
    const query = input.query.trim();
    this.confirmation.set({
      title: 'Execute Query',
      consequence:
        'Frank runs this query directly on the datasource. Changes are committed and cannot be undone via the console.',
      target: [
        ...(this.environment() ? [{ label: 'Environment', value: this.environment() }] : []),
        { label: 'Datasource', value: input.datasource },
        { label: 'Type', value: input.queryType },
        { label: 'Query', value: query.length > 200 ? query.slice(0, 199) + '…' : query },
      ],
      warning: /(ACC|PRD)$/.test(this.environment())
        ? 'This is an acceptance or production environment.'
        : undefined,
      confirmLabel: 'Execute Query',
      danger: true,
    });
  }

  confirm(): void {
    this.confirmation.set(null);
    if (!this.allowed()) return;
    const input = this.input();
    this.running.set(true);
    this.error.set('');
    this.result.set(null);
    this.api
      .query(input)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (text) => {
          this.running.set(false);
          this.lastType = input.resultType;
          this.result.set(text);
          queueMicrotask(() =>
            this.host.nativeElement.querySelector<HTMLElement>('#query-result-title')?.focus(),
          );
        },
        error: (error: HttpErrorResponse) => {
          this.running.set(false);
          this.error.set(failureText(parseText(error), 'Executing the query'));
        },
      });
  }
}

/** Bij `responseType: 'text'` is de foutbody een string; maak er JSON van voor `failureText`. */
export function parseText(error: HttpErrorResponse): HttpErrorResponse {
  if (typeof error.error !== 'string') return error;
  try {
    return new HttpErrorResponse({
      error: JSON.parse(error.error),
      status: error.status,
      statusText: error.statusText,
    });
  } catch {
    return error;
  }
}

/**
 * Focus op de control in `ff-form-field[data-field=…]`. De form-field geeft de control zijn eigen
 * id, dus een vaste id kan niet meer; `ff-select` is een combobox, geen `<select>`.
 */
export function focusField(host: HTMLElement, name: string): void {
  host
    .querySelector<HTMLElement>(
      `[data-field="${name}"] :is(input, textarea, [role=combobox], button)`,
    )
    ?.focus();
}
