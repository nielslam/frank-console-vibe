import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { WebservicesData, WsdlKind, openApiUrl, wsdlUrl } from './advanced';
import { AdvancedApi } from './advanced-api';
import { failureText } from './message-store-api';
import { Icon } from './wearefrank/icon';

/**
 * `/webservices`: REST-services, API-listeners en WSDL's met dezelfde downloadlinks als de
 * bestaande console. De service-URL's zelf vallen onder de rechten van het doelsysteem.
 */
@Component({
  selector: 'app-webservices',
  imports: [Icon, RouterLink],
  template: `
    <header class="page-header">
      <div>
        <p class="eyebrow">Geavanceerd · Integraties</p>
        <h1>Webservices</h1>
        <p>Servicecontracten van deze instantie: REST-services, API-listeners en WSDL’s.</p>
      </div>
      <div class="header-actions">
        <a class="btn" [href]="openApi()" target="_blank" rel="noopener"
          ><wf-icon name="download" [size]="16" />OpenAPI (alle API-listeners)<span
            class="visually-hidden"
          >
            (opent een nieuw tabblad)</span
          ></a
        >
      </div>
    </header>
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />Naar Geavanceerd</a>
    </p>
    @if (error()) {
      <div class="banner banner--danger" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span><span>{{ error() }}</span>
      </div>
    }
    @if (data(); as current) {
      <section class="card result-card" aria-labelledby="ws-api">
        <div class="result-card__head"><h2 id="ws-api">API-listeners</h2></div>
        @if (current.apiListeners?.length) {
          <div class="table-scroll">
            <table class="table">
              <caption class="visually-hidden">
                API-listeners
              </caption>
              <thead>
                <tr>
                  <th scope="col">URI-patroon</th>
                  <th scope="col">Methoden</th>
                  <th scope="col">Adapter</th>
                  <th scope="col">Contract</th>
                </tr>
              </thead>
              <tbody>
                @for (listener of current.apiListeners; track listener.uriPattern) {
                  <tr>
                    <th scope="row" class="mono">{{ listener.uriPattern }}</th>
                    <td>{{ (listener.methods ?? []).join(', ') }}</td>
                    <td>
                      @if (listener.adapter) {
                        {{ listener.adapter }}<span class="hint"> · {{ listener.receiver }}</span>
                      }
                    </td>
                    <td>
                      @if (listener.error) {
                        <span class="field-error">{{ listener.error }}</span>
                      } @else {
                        <a [href]="openApi(listener.uriPattern)" target="_blank" rel="noopener"
                          >OpenAPI<span class="visually-hidden">
                            voor {{ listener.uriPattern }} (opent een nieuw tabblad)</span
                          ></a
                        >
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="hint">Geen API-listeners.</p>
        }
      </section>

      <section class="card result-card" aria-labelledby="ws-wsdl">
        <div class="result-card__head"><h2 id="ws-wsdl">WSDL’s</h2></div>
        @if (current.wsdls?.length) {
          <div class="table-scroll">
            <table class="table">
              <caption class="visually-hidden">
                WSDL's per adapter
              </caption>
              <thead>
                <tr>
                  <th scope="col">Configuratie</th>
                  <th scope="col">Adapter</th>
                  <th scope="col">Downloads</th>
                </tr>
              </thead>
              <tbody>
                @for (item of current.wsdls; track item.configuration + item.adapter) {
                  <tr>
                    <td>{{ item.configuration }}</td>
                    <th scope="row">{{ item.adapter }}</th>
                    <td>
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
                              }}<span class="visually-hidden"> van {{ item.adapter }}</span></a
                            >
                          }
                        </span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="hint">Geen WSDL’s.</p>
        }
      </section>

      <section class="card result-card" aria-labelledby="ws-rest">
        <div class="result-card__head"><h2 id="ws-rest">REST-services</h2></div>
        @if (current.services?.length) {
          <ul class="chip-list" role="list">
            @for (service of current.services; track service.name) {
              <li>
                <a [href]="rest(service.uriPattern ?? service.name)" target="_blank" rel="noopener"
                  >{{ service.name
                  }}<span class="visually-hidden"> (opent een nieuw tabblad)</span></a
                >
                @if (service.method) {
                  <span class="hint"> {{ service.method }}</span>
                }
              </li>
            }
          </ul>
        } @else {
          <p class="hint">Geen REST-services.</p>
        }
      </section>
    } @else if (!error()) {
      <div class="skeleton" role="status" aria-label="Webservices laden" style="height: 8rem"></div>
    }
  `,
  styleUrls: ['./logging.css', './scheduling.css', './testing.css', './advanced.css'],
})
export class Webservices implements OnInit {
  private readonly api = inject(AdvancedApi);
  private readonly destroy = inject(DestroyRef);

  readonly data = signal<WebservicesData | null>(null);
  readonly error = signal('');
  readonly kinds: Array<{ kind: WsdlKind; label: string }> = [
    { kind: 'wsdl', label: 'WSDL' },
    { kind: 'includes', label: 'WSDL met includes' },
    { kind: 'zip', label: 'ZIP met afhankelijkheden' },
  ];

  ngOnInit(): void {
    this.api
      .webservices()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => this.data.set(data),
        error: (error: HttpErrorResponse) =>
          this.error.set(failureText(error, 'Webservices ophalen')),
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
