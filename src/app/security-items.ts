import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, forkJoin, of } from 'rxjs';
import { EndpointLink, SecurityData, filterEndpoints } from './advanced';
import { AdvancedApi } from './advanced-api';
import { failureText } from './message-store-api';
import { Icon } from './wearefrank/icon';
import { StatusChip } from './wearefrank/status-chip';

/**
 * `/security-items` (Security Items): rollen, verlopende certificaten, resources, JMS-realms,
 * TLS-opties, XML-componenten en endpoints met rollen, zoals de server ze teruggeeft. Wachtwoorden
 * van authenticatie-aliassen toont de console nooit; alleen alias en gebruikersnaam.
 */
@Component({
  selector: 'app-security-items',
  imports: [Icon, RouterLink, StatusChip],
  template: `
    <header class="page-header">
      <div>
        <p class="eyebrow">Geavanceerd · Beveiliging</p>
        <h1>Security Items</h1>
        <p>Rollen, certificaten, resources en endpointrechten van deze instantie. Alleen lezen.</p>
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
      @if (current.expiringCertificates?.length) {
        <div class="banner banner--warn" role="status" id="certificates">
          <span class="banner__icon" aria-hidden="true">▲</span>
          <span>
            <strong class="banner__title">Certificaten verlopen binnenkort</strong>
            @for (item of current.expiringCertificates; track item.name) {
              <span class="mono">{{ item.name }}: {{ (item.certificates ?? []).join(', ') }}</span>
            }
          </span>
        </div>
      } @else {
        <p class="hint" id="certificates">Geen certificaten die binnenkort verlopen.</p>
      }

      <section class="card result-card" aria-labelledby="sec-roles">
        <div class="result-card__head"><h2 id="sec-roles">Rollen</h2></div>
        <ul class="chip-list" role="list">
          @for (role of current.securityRoles ?? []; track role.name) {
            <li>
              <wf-status-chip [tone]="role.allowed ? 'good' : 'neutral'"
                >{{ role.name }} ·
                {{ role.allowed ? 'jouw rol' : 'niet toegekend' }}</wf-status-chip
              >
            </li>
          }
        </ul>
      </section>

      <section class="card result-card" aria-labelledby="sec-resources">
        <div class="result-card__head"><h2 id="sec-resources">Resources</h2></div>
        @for (factory of current.resourceFactories ?? []; track factory.name) {
          <h3 class="section-title">{{ factory.name }}</h3>
          <div class="table-scroll">
            <table class="table">
              <caption class="visually-hidden">
                {{
                  factory.name
                }}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Naam</th>
                  <th scope="col">Info</th>
                  <th scope="col">Poolinstellingen</th>
                </tr>
              </thead>
              <tbody>
                @for (resource of factory.resources ?? []; track resource.name) {
                  <tr>
                    <th scope="row" class="mono">{{ resource.name }}</th>
                    <td class="mono">{{ resource.info }}</td>
                    <td class="mono">{{ resource.connectionPoolProperties ?? '–' }}</td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="3">Geen resources.</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @empty {
          <p class="hint">Geen resources.</p>
        }
      </section>

      <section class="card result-card" aria-labelledby="sec-auth">
        <div class="result-card__head"><h2 id="sec-auth">Authenticatie-aliassen</h2></div>
        @if (current.authEntries?.length) {
          <div class="table-scroll">
            <table class="table">
              <caption class="visually-hidden">
                Authenticatie-aliassen, zonder wachtwoorden
              </caption>
              <thead>
                <tr>
                  <th scope="col">Alias</th>
                  <th scope="col">Gebruikersnaam</th>
                </tr>
              </thead>
              <tbody>
                @for (entry of current.authEntries; track entry.alias) {
                  <tr>
                    <th scope="row" class="mono">{{ entry.alias }}</th>
                    <td class="mono">{{ entry.username }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <p class="hint">Wachtwoorden worden in de console nooit getoond.</p>
        } @else {
          <p class="hint">Geen authenticatie-aliassen.</p>
        }
      </section>

      <section class="card result-card" aria-labelledby="sec-jms">
        <div class="result-card__head"><h2 id="sec-jms">JMS-realms en SAP-systemen</h2></div>
        @if (realms().length || current.sapSystems?.length) {
          <dl class="facts">
            @for (realm of realms(); track realm[0]) {
              <div>
                <dt>JMS-realm {{ realm[0] }}</dt>
                <dd class="mono">{{ realm[1] }}</dd>
              </div>
            }
            @for (sap of current.sapSystems ?? []; track sap.name) {
              <div>
                <dt>SAP {{ sap.name }}</dt>
                <dd class="mono">{{ sap.info }}</dd>
              </div>
            }
          </dl>
        } @else {
          <p class="hint">Geen JMS-realms of SAP-systemen.</p>
        }
      </section>

      <section class="card result-card" aria-labelledby="sec-tls">
        <div class="result-card__head"><h2 id="sec-tls">TLS en XML</h2></div>
        <details>
          <summary>
            Protocollen ({{ current.supportedConnectionOptions?.protocols?.length ?? 0 }})
          </summary>
          <p class="mono">{{ (current.supportedConnectionOptions?.protocols ?? []).join(', ') }}</p>
        </details>
        <details>
          <summary>
            Cipher suites ({{ current.supportedConnectionOptions?.cyphers?.length ?? 0 }})
          </summary>
          <p class="mono">{{ (current.supportedConnectionOptions?.cyphers ?? []).join(', ') }}</p>
        </details>
        <details>
          <summary>XML-componenten ({{ xml().length }})</summary>
          <dl class="facts">
            @for (item of xml(); track item[0]) {
              <div>
                <dt>{{ item[0] }}</dt>
                <dd class="mono">{{ item[1] }}</dd>
              </div>
            }
          </dl>
        </details>
      </section>
    } @else if (!error()) {
      <div
        class="skeleton"
        role="status"
        aria-label="Security Items laden"
        style="height: 8rem"
      ></div>
    }

    <section class="card result-card" aria-labelledby="sec-endpoints">
      <div class="result-card__head">
        <h2 id="sec-endpoints">Endpoints en rollen</h2>
        <span class="hint">{{ endpoints().length }} van {{ links().length }}</span>
      </div>
      <div class="field">
        <label for="sec-filter">Filter op naam, methode, pad of rol</label>
        <input
          id="sec-filter"
          type="search"
          autocomplete="off"
          [value]="filter()"
          (input)="setFilter($any($event.target).value)"
        />
      </div>
      <div class="table-scroll">
        <table class="table">
          <caption class="visually-hidden">
            Endpoints van de console-API met toegestane rollen
          </caption>
          <thead>
            <tr>
              <th scope="col">Naam</th>
              <th scope="col">Methode</th>
              <th scope="col">Pad</th>
              <th scope="col">Rollen</th>
            </tr>
          </thead>
          <tbody>
            @for (link of endpoints(); track link.name + link.type + link.href) {
              <tr>
                <th scope="row">{{ link.name }}</th>
                <td>{{ link.type }}</td>
                <td class="mono">{{ link.href }}</td>
                <td>{{ link.roles?.join(', ') ?? 'Geen rolcontrole' }}</td>
              </tr>
            } @empty {
              <tr>
                <td colspan="4">Geen endpoints gevonden.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </section>
  `,
  styleUrls: ['./logging.css', './scheduling.css', './testing.css', './advanced.css'],
})
export class SecurityItemsPage implements OnInit {
  private readonly api = inject(AdvancedApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  readonly data = signal<SecurityData | null>(null);
  readonly links = signal<EndpointLink[]>([]);
  readonly filter = signal(this.route.snapshot.queryParamMap.get('filter') ?? '');
  readonly error = signal('');
  readonly endpoints = computed(() => filterEndpoints(this.links(), this.filter()));
  readonly realms = computed(() => Object.entries(this.data()?.jmsRealms ?? {}));
  readonly xml = computed(() => Object.entries(this.data()?.xmlComponents ?? {}));

  ngOnInit(): void {
    forkJoin({
      items: this.api.securityItems(),
      links: this.api.endpoints().pipe(catchError(() => of([] as EndpointLink[]))),
    })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: ({ items, links }) => {
          this.data.set(items);
          this.links.set(links);
        },
        error: (error: HttpErrorResponse) =>
          this.error.set(failureText(error, 'Security Items ophalen')),
      });
  }

  setFilter(value: string): void {
    this.filter.set(value);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { filter: value || null },
      replaceUrl: true,
    });
  }
}
