import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { WebservicesData, WsdlKind, openApiUrl, wsdlUrl } from './advanced';
import { AdvancedApi } from './advanced-api';
import { failureText } from './message-store-api';
import {
  FfButton,
  FfPageBanner,
  FfPanel,
  FfSkeleton,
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
 * `/webservices`: REST-services, API-listeners en WSDL's met dezelfde downloadlinks als de
 * bestaande console. De service-URL's zelf vallen onder de rechten van het doelsysteem.
 */
@Component({
  selector: 'app-webservices',
  imports: [
    FfButton,
    FfPageBanner,
    FfPanel,
    FfSkeleton,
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
      heading="Webservices"
      context="Service contracts of this instance: REST services, API listeners and WSDLs."
    >
      <a primary ff-button variant="secondary" [href]="openApi()" target="_blank" rel="noopener"
        ><wf-icon name="download" [size]="16" />OpenAPI (all API listeners)<span
          class="visually-hidden"
        >
          (opens a new tab)</span
        ></a
      >
    </wf-page-header>
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />To Advanced</a>
    </p>
    @if (error()) {
      <ff-page-banner status="error" [title]="error()" />
    }
    @if (data(); as current) {
      <section ff-panel padding="lg" class="result-card" aria-labelledby="ws-api">
        <div class="result-card__head"><h2 id="ws-api">API listeners</h2></div>
        @if (current.apiListeners?.length) {
          <ff-table-container>
            <table ff-table>
              <caption class="visually-hidden">
                API listeners
              </caption>
              <thead>
                <tr ff-header-row>
                  <th ff-header-cell scope="col">URI pattern</th>
                  <th ff-header-cell scope="col">Methods</th>
                  <th ff-header-cell scope="col">Adapter</th>
                  <th ff-header-cell scope="col">Contract</th>
                </tr>
              </thead>
              <tbody>
                @for (listener of current.apiListeners; track listener.uriPattern) {
                  <tr ff-row>
                    <th scope="row" class="mono">{{ listener.uriPattern }}</th>
                    <td ff-cell>{{ (listener.methods ?? []).join(', ') }}</td>
                    <td ff-cell>
                      @if (listener.adapter) {
                        {{ listener.adapter }}<span class="hint"> · {{ listener.receiver }}</span>
                      }
                    </td>
                    <td ff-cell>
                      @if (listener.error) {
                        <span class="field-error">{{ listener.error }}</span>
                      } @else {
                        <a [href]="openApi(listener.uriPattern)" target="_blank" rel="noopener"
                          >OpenAPI<span class="visually-hidden">
                            for {{ listener.uriPattern }} (opens a new tab)</span
                          ></a
                        >
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </ff-table-container>
        } @else {
          <p class="hint">No API listeners.</p>
        }
      </section>

      <section ff-panel padding="lg" class="result-card" aria-labelledby="ws-wsdl">
        <div class="result-card__head"><h2 id="ws-wsdl">WSDLs</h2></div>
        @if (current.wsdls?.length) {
          <ff-table-container>
            <table ff-table>
              <caption class="visually-hidden">
                WSDLs per adapter
              </caption>
              <thead>
                <tr ff-header-row>
                  <th ff-header-cell scope="col">Configuration</th>
                  <th ff-header-cell scope="col">Adapter</th>
                  <th ff-header-cell scope="col">Downloads</th>
                </tr>
              </thead>
              <tbody>
                @for (item of current.wsdls; track item.configuration + item.adapter) {
                  <tr ff-row>
                    <td ff-cell>{{ item.configuration }}</td>
                    <th scope="row">{{ item.adapter }}</th>
                    <td ff-cell>
                      @if (item.error) {
                        <span class="field-error">{{ item.error }}</span>
                      } @else {
                        <span class="inline-actions">
                          @for (kind of kinds; track kind.kind) {
                            <a
                              [href]="wsdl(item.configuration, item.adapter, kind.kind)"
                              target="_blank"
                              rel="noopener"
                              >{{ kind.label
                              }}<span class="visually-hidden"> of {{ item.adapter }}</span></a
                            >
                          }
                        </span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </ff-table-container>
        } @else {
          <p class="hint">No WSDLs.</p>
        }
      </section>

      <section ff-panel padding="lg" class="result-card" aria-labelledby="ws-rest">
        <div class="result-card__head"><h2 id="ws-rest">REST services</h2></div>
        @if (current.services?.length) {
          <ul class="chip-list" role="list">
            @for (service of current.services; track service.name) {
              <li>
                <a [href]="rest(service.uriPattern ?? service.name)" target="_blank" rel="noopener"
                  >{{ service.name }}<span class="visually-hidden"> (opens a new tab)</span></a
                >
                @if (service.method) {
                  <span class="hint"> {{ service.method }}</span>
                }
              </li>
            }
          </ul>
        } @else {
          <p class="hint">No REST services.</p>
        }
      </section>
    } @else if (!error()) {
      <div class="loading" role="status" aria-label="Loading webservices" aria-busy="true">
        <ff-skeleton shape="block" />
      </div>
    }
  `,
  styleUrl: './advanced.css',
})
export class Webservices implements OnInit {
  private readonly api = inject(AdvancedApi);
  private readonly destroy = inject(DestroyRef);

  readonly data = signal<WebservicesData | null>(null);
  readonly error = signal('');
  readonly kinds: Array<{ kind: WsdlKind; label: string }> = [
    { kind: 'wsdl', label: 'WSDL' },
    { kind: 'includes', label: 'WSDL with includes' },
    { kind: 'zip', label: 'ZIP with dependencies' },
  ];

  ngOnInit(): void {
    this.api
      .webservices()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => this.data.set(data),
        error: (error: HttpErrorResponse) =>
          this.error.set(failureText(error, 'Fetching webservices')),
      });
  }

  openApi(uriPattern?: string): string {
    return openApiUrl(this.api.apiRoot, uriPattern);
  }

  wsdl(configuration: string, adapter: string, kind: WsdlKind): string {
    return wsdlUrl(this.api.apiRoot, configuration, adapter, kind);
  }

  rest(uriPattern: string): string {
    return (
      this.api.consoleBase.replace(/iaf\/gui\/$/, '') + 'rest/' + uriPattern.replace(/^\//, '')
    );
  }
}
