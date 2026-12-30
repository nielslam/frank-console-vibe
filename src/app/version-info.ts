import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { AdvancedApi } from './advanced-api';
import { ServerInfo } from './frank-api';
import { failureText } from './message-store-api';
import { Icon } from './wearefrank/icon';

const RELEASES = 'https://github.com/frankframework/frankframework/releases';

/**
 * `/iaf-update` (FF! update). De bestaande console vraagt bij het opstarten een externe releasefeed
 * op met een instantie-UID. De nieuwe console doet geen uitgaand verkeer zonder dat iemand erom
 * vraagt: dit scherm toont de versiegegevens en verwijst naar de releasepagina.
 */
@Component({
  selector: 'app-version-info',
  imports: [Icon, RouterLink],
  template: `
    <header class="page-header">
      <div>
        <p class="eyebrow">Advanced · Version</p>
        <h1>Version Information</h1>
        <p>Framework version and environment of this instance.</p>
      </div>
    </header>
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />To Advanced</a>
    </p>
    @if (error()) {
      <div class="banner banner--danger" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span><span>{{ error() }}</span>
      </div>
    }
    @if (info(); as current) {
      <section class="card" aria-labelledby="version-facts">
        <h2 id="version-facts" class="section-title">This instance</h2>
        <dl class="facts">
          <div>
            <dt>Framework</dt>
            <dd>{{ current.framework.name }} {{ current.framework.version }}</dd>
          </div>
          <div>
            <dt>Instance</dt>
            <dd>{{ current.instance.name }} {{ current.instance.version }}</dd>
          </div>
          <div>
            <dt>Environment</dt>
            <dd>{{ current['dtap.stage'] }}</dd>
          </div>
          @for (fact of facts(); track fact.label) {
            <div>
              <dt>{{ fact.label }}</dt>
              <dd>{{ fact.value }}</dd>
            </div>
          }
        </dl>
      </section>
    }
    <section class="card" aria-labelledby="version-updates">
      <h2 id="version-updates" class="section-title">New versions</h2>
      <p>
        The console does not check for updates automatically and sends no instance data outside.
          Compare the version above with the releases page.
      </p>
      <a class="btn" [href]="releases" target="_blank" rel="noopener noreferrer"
        ><wf-icon name="external" [size]="16" />Frank!Framework releases<span
          class="visually-hidden"
        >
          (opens a new tab)</span
        ></a
      >
    </section>
  `,
  styleUrls: ['./logging.css', './scheduling.css', './testing.css', './advanced.css'],
})
export class VersionInfo implements OnInit {
  private readonly api = inject(AdvancedApi);
  private readonly destroy = inject(DestroyRef);

  readonly releases = RELEASES;
  readonly info = signal<(ServerInfo & Record<string, unknown>) | null>(null);
  readonly facts = signal<Array<{ label: string; value: string }>>([]);
  readonly error = signal('');

  ngOnInit(): void {
    this.api
      .info()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (info) => {
          this.info.set(info);
          const text = (key: string) =>
            typeof info[key] === 'string' ? (info[key] as string) : '';
          this.facts.set(
            [
              { label: 'Application server', value: text('applicationServer') },
              { label: 'Java', value: text('javaVersion') },
              { label: 'Server time zone', value: text('serverTimezone') },
            ].filter((fact) => fact.value),
          );
        },
        error: (error: HttpErrorResponse) =>
          this.error.set(failureText(error, 'Fetching version information')),
      });
  }
}
