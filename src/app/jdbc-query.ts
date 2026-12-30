import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { QueryInput, queryErrors, queryTable, readOnlyQuery } from './advanced';
import { AdvancedApi } from './advanced-api';
import { Confirmation, ConfirmDialog } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { failureText } from './message-store-api';
import { Icon } from './wearefrank/icon';

/**
 * `/jdbc/execute-query` (Execute JDBC Query). Alleen de datasource staat in de URL; de query niet,
 * want die kan gegevens bevatten. Een query die geen leesquery is vraagt eerst bevestiging.
 * Frank toetst IbisTester (`executeJdbcQuery`).
 */
@Component({
  selector: 'app-jdbc-query',
  imports: [ConfirmDialog, Icon, RouterLink],
  template: `
    <header class="page-header">
      <div>
        <p class="eyebrow">Advanced · Database</p>
        <h1>Execute Query</h1>
        <p>Run an SQL query on a datasource of this instance.</p>
      </div>
    </header>
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />To Advanced</a>
    </p>
    <div class="banner banner--warn" role="note">
      <span class="banner__icon" aria-hidden="true">▲</span>
      <span
        >A query can change or delete data, depending on the query and the database
            permissions of the datasource. Anything other than a read query asks for
            confirmation first.</span
      >
    </div>
    @if (loadError()) {
      <div class="banner banner--danger" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span><span>{{ loadError() }}</span>
      </div>
    }

    <form class="card" novalidate (submit)="$event.preventDefault(); ask()">
      <div class="settings-grid">
        <div class="field">
          <label for="query-datasource">Datasource</label>
          <select
            id="query-datasource"
            [attr.aria-invalid]="!!shown().datasource"
            [attr.aria-describedby]="shown().datasource ? 'query-datasource-error' : null"
            (change)="chooseDatasource($any($event.target).value)"
          >
            <option value="" [selected]="!input().datasource">Choose a datasource</option>
            @for (name of datasources(); track name) {
              <option [value]="name" [selected]="name === input().datasource">{{ name }}</option>
            }
          </select>
          @if (shown().datasource; as message) {
            <p class="field-error" id="query-datasource-error">{{ message }}</p>
          }
        </div>
        <div class="field">
          <label for="query-type">Query type</label>
          <select id="query-type" (change)="patch({ queryType: $any($event.target).value })">
            @for (type of queryTypes(); track type) {
              <option [value]="type" [selected]="type === input().queryType">{{ type }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="query-result">Result format</label>
          <select id="query-result" (change)="patch({ resultType: $any($event.target).value })">
            @for (type of resultTypes(); track type) {
              <option [value]="type" [selected]="type === input().resultType">{{ type }}</option>
            }
          </select>
        </div>
        <div class="field field--wide">
          <label for="query-text">Query</label>
          <textarea
            id="query-text"
            class="query-input"
            rows="6"
            spellcheck="false"
            [attr.aria-invalid]="!!shown().query"
            [attr.aria-describedby]="shown().query ? 'query-text-error' : 'query-text-hint'"
            [value]="input().query"
            (input)="patch({ query: $any($event.target).value })"
            (keydown.control.enter)="ask()"
            (keydown.meta.enter)="ask()"
          ></textarea>
          @if (shown().query; as message) {
            <p class="field-error" id="query-text-error">{{ message }}</p>
          } @else {
            <p class="hint" id="query-text-hint">
              Separate multiple statements with a semicolon. Ctrl/Cmd+Enter runs.
            </p>
          }
        </div>
        <label class="check">
          <input
            type="checkbox"
            [checked]="input().avoidLocking"
            (change)="patch({ avoidLocking: $any($event.target).checked })"
          />
          <span>Avoid locking</span>
        </label>
        <label class="check">
          <input
            type="checkbox"
            [checked]="input().trimSpaces"
            (change)="patch({ trimSpaces: $any($event.target).checked })"
          />
          <span>Trim spaces</span>
        </label>
      </div>
      <div class="form-actions">
        <button type="submit" class="btn btn--primary" [disabled]="running() || !allowed()">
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
      <div class="banner banner--danger" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span><span>{{ error() }}</span>
      </div>
    }
    @if (result() !== null) {
      <section class="card result-card" aria-labelledby="query-result-title">
        <div class="result-card__head">
          <h2 id="query-result-title" tabindex="-1">Result</h2>
        </div>
        @if (table(); as rows) {
          <div class="table-scroll" tabindex="0" aria-label="Result table">
            <table class="table result-table">
              <caption class="visually-hidden">
                Result of the query,
                {{
                  rows.rows.length
                }}
                rows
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
                    <td [attr.colspan]="rows.columns.length || 1">No rows.</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <pre class="result-output" tabindex="0" aria-label="Query output">{{
            result() || '(empty output)'
          }}</pre>
        }
      </section>
    }

    <app-confirm-dialog
      [confirmation]="confirmation()"
      (confirmed)="confirm()"
      (cancelled)="confirmation.set(null)"
    />
  `,
  styleUrls: ['./logging.css', './scheduling.css', './testing.css', './advanced.css'],
})
export class JdbcQuery implements OnInit {
  private readonly api = inject(AdvancedApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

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
      document
        .querySelector<HTMLElement>(errors.datasource ? '#query-datasource' : '#query-text')
        ?.focus();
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
          queueMicrotask(() => document.querySelector<HTMLElement>('#query-result-title')?.focus());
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
