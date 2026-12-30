import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  afterEveryRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AdvancedApi } from './advanced-api';
import { FrankApi } from './frank-api';
import { failureText } from './message-store-api';
import {
  FfButton,
  FfCodeBlock,
  FfFileDropArea,
  FfFormField,
  FfPageBanner,
  FfPanel,
  FfSelect,
} from '@frankframework/ui-angular';
import { nameFileInput } from './jms';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';

/**
 * `/liquibase` (Liquibase Script). Download bundelt de changelogs van de configuraties met een
 * jdbcMigrator; genereren evalueert een geüploade changelog en geeft de SQL terug zonder die uit te
 * voeren. In 10.3.0 bewaakt `generateSQL` (iedere consolerol) beide acties.
 */
@Component({
  selector: 'app-liquibase',
  imports: [
    FfButton,
    FfCodeBlock,
    FfFileDropArea,
    FfFormField,
    FfPageBanner,
    FfPanel,
    FfSelect,
    Icon,
    PageHeader,
    RouterLink,
  ],
  template: `
    <wf-page-header
      heading="Liquibase"
      context="Download the changelogs or generate the SQL for a changelog, without running it."
    />
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />To Advanced</a>
    </p>
    @if (loadError()) {
      <ff-page-banner status="error" [title]="loadError()" />
    }
    <section ff-panel padding="lg" class="tool-form" aria-labelledby="liquibase-download">
      <h2 id="liquibase-download" class="section-title">Download changelogs</h2>
      <p class="hint">
        A ZIP with the changelogs of all configurations with a jdbcMigrator, or of the chosen
        configuration.
      </p>
      <div class="inline-actions">
        <a ff-button variant="secondary" [href]="downloadUrl('')" download
          ><wf-icon name="download" [size]="16" />All changelogs</a
        >
        @if (configuration()) {
          <a ff-button variant="ghost" [href]="downloadUrl(configuration())" download
            ><wf-icon name="download" [size]="16" />Only {{ configuration() }}</a
          >
        }
      </div>
    </section>

    <form
      ff-panel
      padding="lg"
      class="tool-form"
      novalidate
      (submit)="$event.preventDefault(); generate()"
    >
      <fieldset class="form-section">
        <legend>Generate SQL</legend>
        <div class="form-grid">
          <ff-form-field
            label="Configuration"
            [help]="
              !loading() && !configurations().length ? 'No configuration with a jdbcMigrator.' : ''
            "
          >
            <ff-select
              placeholder="No configuration"
              [options]="configurationOptions()"
              [value]="configuration() || null"
              (valueChange)="choose($event ?? '')"
            />
          </ff-form-field>
          <div class="file-field">
            <span class="file-field__label" id="liquibase-file-label">Changelog</span>
            <ff-file-drop-area
              size="compact"
              role="group"
              aria-labelledby="liquibase-file-label"
              accept=".xml,.yaml,.yml,.json,.sql"
              hint=".xml, .yaml, .json or .sql"
              [attr.aria-describedby]="
                submitted() && !file() ? 'liquibase-file-error' : 'liquibase-file-hint'
              "
              (files)="file.set($event[0] ?? null)"
            />
            @if (file(); as chosen) {
              <p class="hint">
                Chosen: <span class="mono">{{ chosen.name }}</span>
              </p>
            }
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
          ff-button
          type="submit"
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
      <ff-page-banner status="error" [title]="error()" />
    }
    @if (result() !== null) {
      <section ff-panel padding="lg" class="result-card" aria-labelledby="liquibase-result">
        <div class="result-card__head">
          <h2 id="liquibase-result" tabindex="-1">Generated SQL</h2>
        </div>
        <ff-code-block
          class="result-output"
          aria-label="SQL statements"
          wrap
          [code]="result() || '(no SQL needed)'"
        />
      </section>
    }
  `,
  styleUrl: './advanced.css',
})
export class Liquibase implements OnInit {
  private readonly api = inject(AdvancedApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly configurations = signal<string[]>([]);
  readonly configurationOptions = computed(() =>
    this.configurations().map((name) => ({ value: name, label: name })),
  );
  readonly configuration = signal(this.route.snapshot.queryParamMap.get('configuration') ?? '');
  readonly file = signal<File | null>(null);
  readonly loading = signal(true);
  readonly submitted = signal(false);
  readonly running = signal(false);
  readonly loadError = signal('');
  readonly error = signal('');
  readonly result = signal<string | null>(null);
  readonly canGenerate = computed(() => this.frank.permissions().has('generateSQL'));

  constructor() {
    // ff-file-drop-area heeft een verborgen <input type=file> zonder naam (knelpunt 28); geef hem die.
    afterEveryRender(() => nameFileInput(this.host.nativeElement, 'Changelog'));
  }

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

  generate(): void {
    this.submitted.set(true);
    const file = this.file();
    if (!file) {
      // De bestandsinput is verborgen; focus op de knop "browse files" van de drop area.
      this.host.nativeElement.querySelector<HTMLElement>('ff-file-drop-area button')?.focus();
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
          queueMicrotask(() =>
            this.host.nativeElement.querySelector<HTMLElement>('#liquibase-result')?.focus(),
          );
        },
        error: (error: HttpErrorResponse) => {
          this.running.set(false);
          this.error.set(failureText(error, 'Generating SQL'));
        },
      });
  }
}
