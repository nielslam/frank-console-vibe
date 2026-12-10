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
        <p class="eyebrow">Geavanceerd · Database</p>
        <h1>Query uitvoeren</h1>
        <p>Voer een SQL-query uit op een datasource van deze instantie.</p>
      </div>
    </header>
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />Naar Geavanceerd</a>
    </p>
    <div class="banner banner--warn" role="note">
      <span class="banner__icon" aria-hidden="true">▲</span>
      <span
        >Een query kan gegevens wijzigen of verwijderen, afhankelijk van de query en de
        databaserechten van de datasource. Alles behalve een leesquery vraagt eerst
        bevestiging.</span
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
            <option value="" [selected]="!input().datasource">Kies een datasource</option>
            @for (name of datasources(); track name) {
              <option [value]="name" [selected]="name === input().datasource">{{ name }}</option>
            }
          </select>
          @if (shown().datasource; as message) {
            <p class="field-error" id="query-datasource-error">{{ message }}</p>
          }
        </div>
        <div class="field">
          <label for="query-type">Soort query</label>
          <select id="query-type" (change)="patch({ queryType: $any($event.target).value })">
            @for (type of queryTypes(); track type) {
              <option [value]="type" [selected]="type === input().queryType">{{ type }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="query-result">Resultaatformaat</label>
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
              Meerdere opdrachten scheiden met een puntkomma. Ctrl/Cmd+Enter voert uit.
            </p>
          }
        </div>
        <label class="check">
          <input
            type="checkbox"
            [checked]="input().avoidLocking"
            (change)="patch({ avoidLocking: $any($event.target).checked })"
          />
          <span>Locking vermijden</span>
        </label>
        <label class="check">
          <input
            type="checkbox"
            [checked]="input().trimSpaces"
            (change)="patch({ trimSpaces: $any($event.target).checked })"
          />
          <span>Spaties inkorten</span>
        </label>
      </div>
      <div class="form-actions">
        <button type="submit" class="btn btn--primary" [disabled]="running() || !allowed()">
          <wf-icon name="play" [size]="16" />{{
            running() ? 'Bezig…' : readOnly() ? 'Uitvoeren' : 'Uitvoeren…'
          }}
        </button>
      </div>
    </form>

    <p class="visually-hidden" aria-live="polite">
      {{ running() ? 'Query wordt uitgevoerd' : result() !== null ? 'Resultaat ontvangen' : '' }}
    </p>
    @if (error()) {
      <div class="banner banner--danger" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span><span>{{ error() }}</span>
      </div>
    }
    @if (result() !== null) {
      <section class="card result-card" aria-labelledby="query-result-title">
        <div class="result-card__head">
          <h2 id="query-result-title" tabindex="-1">Resultaat</h2>
        </div>
        @if (table(); as rows) {
          <div class="table-scroll" tabindex="0" aria-label="Resultaattabel">
            <table class="table result-table">
              <caption class="visually-hidden">
                Resultaat van de query,
                {{
                  rows.rows.length
                }}
                rijen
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
                    <td [attr.colspan]="rows.columns.length || 1">Geen rijen.</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <pre class="result-output" tabindex="0" aria-label="Uitvoer van de query">{{
            result() || '(lege uitvoer)'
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
          this.loadError.set(failureText(error, 'Datasources ophalen')),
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
      title: 'Query uitvoeren',
      consequence:
        'Frank voert deze query direct uit op de datasource. Wijzigingen worden vastgelegd en zijn niet via de console terug te draaien.',
      target: [
        ...(this.environment() ? [{ label: 'Omgeving', value: this.environment() }] : []),
        { label: 'Datasource', value: input.datasource },
        { label: 'Soort', value: input.queryType },
        { label: 'Query', value: query.length > 200 ? query.slice(0, 199) + '…' : query },
      ],
      warning: /(ACC|PRD)$/.test(this.environment())
        ? 'Dit is een acceptatie- of productieomgeving.'
        : undefined,
      confirmLabel: 'Query uitvoeren',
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
          this.error.set(failureText(parseText(error), 'Query uitvoeren'));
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
