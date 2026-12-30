import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, forkJoin, of } from 'rxjs';
import { EndpointLink, SecurityData, filterEndpoints } from './advanced';
import { AdvancedApi } from './advanced-api';
import { failureText } from './message-store-api';
import {
  FfFormField,
  FfKeyValue,
  FfKeyValueList,
  FfPageBanner,
  FfPanel,
  FfSearch,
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
import { StatusChip } from './wearefrank/status-chip';

/**
 * `/security-items` (Security Items): rollen, verlopende certificaten, resources, JMS-realms,
 * TLS-opties, XML-componenten en endpoints met rollen, zoals de server ze teruggeeft. Wachtwoorden
 * van authenticatie-aliassen toont de console nooit; alleen alias en gebruikersnaam.
 */
@Component({
  selector: 'app-security-items',
  imports: [
    FfFormField,
    FfKeyValue,
    FfKeyValueList,
    FfPageBanner,
    FfPanel,
    FfSearch,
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
    StatusChip,
  ],
  template: `
    <wf-page-header
      heading="Security Items"
      context="Roles, certificates, resources and endpoint permissions of this instance. Read-only."
    />
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />To Advanced</a>
    </p>
    @if (error()) {
      <ff-page-banner status="error" [title]="error()" />
    }
    @if (data(); as current) {
      @if (current.expiringCertificates?.length) {
        <ff-page-banner status="warning" title="Certificates expiring soon" id="certificates">
          @for (item of current.expiringCertificates; track item.name) {
            <span class="mono">{{ item.name }}: {{ (item.certificates ?? []).join(', ') }} </span>
          }
        </ff-page-banner>
      } @else {
        <p class="hint" id="certificates">No certificates expiring soon.</p>
      }

      <section ff-panel padding="lg" class="result-card" aria-labelledby="sec-roles">
        <div class="result-card__head"><h2 id="sec-roles">Roles</h2></div>
        <ul class="chip-list" role="list">
          @for (role of current.securityRoles ?? []; track role.name) {
            <li>
              <wf-status-chip [tone]="role.allowed ? 'good' : 'neutral'"
                >{{ role.name }} · {{ role.allowed ? 'your role' : 'not granted' }}</wf-status-chip
              >
            </li>
          }
        </ul>
      </section>

      <section ff-panel padding="lg" class="result-card" aria-labelledby="sec-resources">
        <div class="result-card__head"><h2 id="sec-resources">Resources</h2></div>
        @for (factory of current.resourceFactories ?? []; track factory.name) {
          <h3 class="section-title">{{ factory.name }}</h3>
          <ff-table-container>
            <table ff-table>
              <caption class="visually-hidden">
                {{
                  factory.name
                }}
              </caption>
              <thead>
                <tr ff-header-row>
                  <th ff-header-cell scope="col">Name</th>
                  <th ff-header-cell scope="col">Info</th>
                  <th ff-header-cell scope="col">Pool settings</th>
                </tr>
              </thead>
              <tbody>
                @for (resource of factory.resources ?? []; track resource.name) {
                  <tr ff-row>
                    <th scope="row" class="mono">{{ resource.name }}</th>
                    <td ff-cell kind="mono">{{ resource.info }}</td>
                    <td ff-cell kind="mono">{{ resource.connectionPoolProperties ?? '–' }}</td>
                  </tr>
                } @empty {
                  <tr ff-row>
                    <td ff-cell kind="muted" colspan="3">No resources.</td>
                  </tr>
                }
              </tbody>
            </table>
          </ff-table-container>
        } @empty {
          <p class="hint">No resources.</p>
        }
      </section>

      <section ff-panel padding="lg" class="result-card" aria-labelledby="sec-auth">
        <div class="result-card__head"><h2 id="sec-auth">Authentication aliases</h2></div>
        @if (current.authEntries?.length) {
          <ff-table-container>
            <table ff-table>
              <caption class="visually-hidden">
                Authentication aliases, without passwords
              </caption>
              <thead>
                <tr ff-header-row>
                  <th ff-header-cell scope="col">Alias</th>
                  <th ff-header-cell scope="col">Username</th>
                </tr>
              </thead>
              <tbody>
                @for (entry of current.authEntries; track entry.alias) {
                  <tr ff-row>
                    <th scope="row" class="mono">{{ entry.alias }}</th>
                    <td ff-cell kind="mono">{{ entry.username }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </ff-table-container>
          <p class="hint">Passwords are never shown in the console.</p>
        } @else {
          <p class="hint">No authentication aliases.</p>
        }
      </section>

      <section ff-panel padding="lg" class="result-card" aria-labelledby="sec-jms">
        <div class="result-card__head"><h2 id="sec-jms">JMS realms and SAP systems</h2></div>
        @if (realms().length || current.sapSystems?.length) {
          <dl ff-key-value-list>
            @for (realm of realms(); track realm[0]) {
              <div ff-key-value mono [label]="'JMS realm ' + realm[0]">{{ realm[1] }}</div>
            }
            @for (sap of current.sapSystems ?? []; track sap.name) {
              <div ff-key-value mono [label]="'SAP ' + sap.name">{{ sap.info }}</div>
            }
          </dl>
        } @else {
          <p class="hint">No JMS realms or SAP systems.</p>
        }
      </section>

      <section ff-panel padding="lg" class="result-card" aria-labelledby="sec-tls">
        <div class="result-card__head"><h2 id="sec-tls">TLS and XML</h2></div>
        <details>
          <summary>
            Protocols ({{ current.supportedConnectionOptions?.protocols?.length ?? 0 }})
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
          <summary>XML components ({{ xml().length }})</summary>
          <dl ff-key-value-list>
            @for (item of xml(); track item[0]) {
              <div ff-key-value mono [label]="item[0]">{{ item[1] }}</div>
            }
          </dl>
        </details>
      </section>
    } @else if (!error()) {
      <div class="loading" role="status" aria-label="Loading Security Items" aria-busy="true">
        <ff-skeleton shape="block" />
      </div>
    }

    <section ff-panel padding="lg" class="result-card" aria-labelledby="sec-endpoints">
      <div class="result-card__head">
        <h2 id="sec-endpoints">Endpoints and roles</h2>
        <span class="hint">{{ endpoints().length }} of {{ links().length }}</span>
      </div>
      <ff-form-field class="filter" label="Filter by name, method, path or role">
        <ff-search [value]="filter()" (valueChange)="setFilter($event ?? '')" />
      </ff-form-field>
      <ff-table-container>
        <table ff-table>
          <caption class="visually-hidden">
            Endpoints of the console API with allowed roles
          </caption>
          <thead>
            <tr ff-header-row>
              <th ff-header-cell scope="col">Name</th>
              <th ff-header-cell scope="col">Method</th>
              <th ff-header-cell scope="col">Path</th>
              <th ff-header-cell scope="col">Roles</th>
            </tr>
          </thead>
          <tbody>
            @for (link of endpoints(); track link.name + link.type + link.href) {
              <tr ff-row>
                <th scope="row">{{ link.name }}</th>
                <td ff-cell>{{ link.type }}</td>
                <td ff-cell kind="mono">{{ link.href }}</td>
                <td ff-cell>{{ link.roles?.join(', ') ?? 'No role check' }}</td>
              </tr>
            } @empty {
              <tr ff-row>
                <td ff-cell kind="muted" colspan="4">No endpoints found.</td>
              </tr>
            }
          </tbody>
        </table>
      </ff-table-container>
    </section>
  `,
  styleUrl: './advanced.css',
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
          this.error.set(failureText(error, 'Fetching Security Items')),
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
