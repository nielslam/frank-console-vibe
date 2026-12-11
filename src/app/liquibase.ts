import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AdvancedApi } from './advanced-api';
import { FrankApi } from './frank-api';
import { failureText } from './message-store-api';
import { Icon } from './wearefrank/icon';

/**
 * `/liquibase` (Liquibase Script). Download bundelt de changelogs van de configuraties met een
 * jdbcMigrator; genereren evalueert een geüploade changelog en geeft de SQL terug zonder die uit te
 * voeren. In 10.3.0 bewaakt `generateSQL` (iedere consolerol) beide acties.
 */
@Component({
  selector: 'app-liquibase',
  imports: [Icon, RouterLink],
  template: `
    <header class="page-header">
      <div>
        <p class="eyebrow">Advanced · Database</p>
        <h1>Liquibase</h1>
        <p>
          Download the changelogs or generate the SQL for a changelog, without running it.
        </p>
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
    <section class="card" aria-labelledby="liquibase-download">
      <h2 id="liquibase-download" class="section-title">Download changelogs</h2>
      <p class="hint">
        A ZIP with the changelogs of all configurations with a jdbcMigrator, or of the chosen
            configuration.
      </p>
      <div class="inline-actions">
        <a class="btn" [href]="downloadUrl('')" download
          ><wf-icon name="download" [size]="16" />All changelogs</a
        >
        @if (configuration()) {
          <a class="btn btn--ghost" [href]="downloadUrl(configuration())" download
            ><wf-icon name="download" [size]="16" />Only {{ configuration() }}</a
          >
        }
      </div>
    </section>

    <form class="card" novalidate (submit)="$event.preventDefault(); generate(fileInput)">
      <fieldset class="form-section">
        <legend>Generate SQL</legend>
        <div class="settings-grid">
          <div class="field">
            <label for="liquibase-configuration">Configuration</label>
            <select
              id="liquibase-configuration"
              [attr.aria-describedby]="configurations().length ? null : 'liquibase-none'"
              (change)="choose($any($event.target).value)"
            >
              @for (name of configurations(); track name) {
                <option [value]="name" [selected]="name === configuration()">{{ name }}</option>
              }
            </select>
            @if (!loading() && !configurations().length) {
              <p class="hint" id="liquibase-none">No configuration with a jdbcMigrator.</p>
            }
          </div>
          <div class="field">
            <label for="liquibase-file">Changelog</label>
            <input
              #fileInput
              id="liquibase-file"
              type="file"
              accept=".xml,.yaml,.yml,.json,.sql"
              [attr.aria-invalid]="submitted() && !file()"
              [attr.aria-describedby]="
                submitted() && !file() ? 'liquibase-file-error' : 'liquibase-file-hint'
              "
              (change)="file.set(fileInput.files?.[0] ?? null)"
            />
            @if (submitted() && !file()) {
              <p class="field-error" id="liquibase-file-error">Choose a changelog file.</p>
            } @else {
              <p class="hint" id="liquibase-file-hint">
                The file name must match the changelog of the configuration, for example
            DatabaseChangelog.xml. Frank runs nothing.
              </p>
            }
          </div>
        </div>
      </fieldset>
      <div class="form-actions">
        <button
          type="submit"
          class="btn btn--primary"
          [disabled]="running() || !canGenerate() || !configuration()"
        >
          <wf-icon name="code" [size]="16" />{{ running() ? 'Running…' : 'Generate SQL' }}
        </button>
      </div>
    </form>
    <p class="visually-hidden" aria-live="polite">
      {{ running() ? 'Generating SQL' : result() !== null ? 'SQL generated' : '' }}
    </p>
    @if (error()) {
      <div class="banner banner--danger" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span><span>{{ error() }}</span>
      </div>
    }
    @if (result() !== null) {
      <section class="card result-card" aria-labelledby="liquibase-result">
        <div class="result-card__head">
          <h2 id="liquibase-result" tabindex="-1">Generated SQL</h2>
        </div>
        <pre class="result-output" tabindex="0" aria-label="Generated SQL">{{
          result() || '(no SQL needed)'
        }}</pre>
      </section>
    }
  `,
  styleUrls: ['./logging.css', './scheduling.css', './testing.css', './advanced.css'],
})
export class Liquibase implements OnInit {
  private readonly api = inject(AdvancedApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  readonly configurations = signal<string[]>([]);
  readonly configuration = signal(this.route.snapshot.queryParamMap.get('configuration') ?? '');
  readonly file = signal<File | null>(null);
  readonly loading = signal(true);
  readonly submitted = signal(false);
  readonly running = signal(false);
  readonly loadError = signal('');
  readonly error = signal('');
  readonly result = signal<string | null>(null);
  readonly canGenerate = computed(() => this.frank.permissions().has('generateSQL'));

  ngOnInit(): void {
    this.api
      .migratorConfigurations()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (names) => {
          this.loading.set(false);
          this.configurations.set(names);
          if (!names.includes(this.configuration())) this.configuration.set(names[0] ?? '');
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.loadError.set(failureText(error, 'Fetching configurations'));
        },
      });
  }

  downloadUrl(configuration: string): string {
    return this.api.liquibaseDownloadUrl(configuration || undefined);
  }

  choose(configuration: string): void {
    this.configuration.set(configuration);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { configuration },
      replaceUrl: true,
    });
  }

  generate(input: HTMLInputElement): void {
    this.submitted.set(true);
    const file = this.file();
    if (!file) {
      input.focus();
      return;
    }
    this.running.set(true);
    this.error.set('');
    this.result.set(null);
    this.api
      .generateSql(this.configuration(), file)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (sql) => {
          this.running.set(false);
          this.result.set(sql);
          queueMicrotask(() => document.querySelector<HTMLElement>('#liquibase-result')?.focus());
        },
        error: (error: HttpErrorResponse) => {
          this.running.set(false);
          this.error.set(failureText(error, 'Generating SQL'));
        },
      });
  }
}
