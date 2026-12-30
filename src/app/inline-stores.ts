import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { InlineOverview, PROCESS_STATES, inlineLink } from './advanced';
import { AdvancedApi } from './advanced-api';
import { FrankApi } from './frank-api';
import { failureText } from './message-store-api';
import { storeTitle } from './message-store';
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
 * `/inlinestores/overview` (InlineStore Overview): receivers met berichten in een inline store,
 * per status. De link naar de lijst verschijnt met `browseMessages`; de lijst toetst zelf
 * `browseMessage`, ook bij een directe URL.
 */
@Component({
  selector: 'app-inline-stores',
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
      heading="Inline Stores"
      context="Receivers with messages in an inline store, per status. Counts only."
    >
      <button primary ff-button variant="secondary" (click)="load()" [disabled]="loading()">
        <wf-icon name="refresh" [size]="16" />Refresh
      </button>
    </wf-page-header>
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />To Advanced</a>
    </p>
    @if (error()) {
      <ff-page-banner status="error" [title]="error()" />
    }
    @if (loading() && !data()) {
      <div class="loading" role="status" aria-label="Loading inline stores" aria-busy="true">
        <ff-skeleton shape="block" />
      </div>
    }
    @if (data()) {
      @for (state of states(); track state.state) {
        <section
          ff-panel
          padding="lg"
          class="result-card"
          [attr.aria-labelledby]="'inline-' + state.state"
        >
          <div class="result-card__head">
            <h2 [id]="'inline-' + state.state">{{ state.label }}</h2>
            <span class="hint">{{ state.total }} messages</span>
          </div>
          @if (state.items.length) {
            <ff-table-container>
              <table ff-table>
                <caption class="visually-hidden">
                  Receivers with status
                  {{
                    state.label
                  }}
                </caption>
                <thead>
                  <tr ff-header-row>
                    <th ff-header-cell scope="col">Configuration</th>
                    <th ff-header-cell scope="col">Adapter</th>
                    <th ff-header-cell scope="col">Receiver</th>
                    <th ff-header-cell scope="col" class="num">Messages</th>
                  </tr>
                </thead>
                <tbody>
                  @for (
                    item of state.items;
                    track item.configurationName + item.adapterName + item.receiverName
                  ) {
                    <tr ff-row>
                      <td ff-cell>{{ item.configurationName }}</td>
                      <td ff-cell>{{ item.adapterName }}</td>
                      <th scope="row">{{ item.receiverName }}</th>
                      <td ff-cell class="num">
                        @if (canBrowse()) {
                          <a [routerLink]="link(state.state, item)"
                            >{{ item.messageCount
                            }}<span class="visually-hidden"> open messages</span></a
                          >
                        } @else {
                          {{ item.messageCount }}
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </ff-table-container>
          } @else {
            <p class="hint">No receivers with this status.</p>
          }
        </section>
      }
    }
  `,
  styleUrl: './advanced.css',
})
export class InlineStores implements OnInit {
  private readonly api = inject(AdvancedApi);
  private readonly frank = inject(FrankApi);
  private readonly destroy = inject(DestroyRef);

  readonly data = signal<InlineOverview | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly link = inlineLink;
  readonly canBrowse = computed(() => this.frank.permissions().has('browseMessages'));
  readonly states = computed(() => {
    const data = this.data() ?? {};
    const known: readonly string[] = PROCESS_STATES;
    const names = [...known, ...Object.keys(data).filter((key) => !known.includes(key))];
    return names
      .filter((state) => state in data)
      .map((state) => ({
        state,
        label: `${storeTitle({ source: 'receivers', processState: state })} (${state})`,
        items: data[state].items ?? [],
        total: data[state].totalMessageCount ?? 0,
      }));
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.api
      .inlineStores()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => {
          this.loading.set(false);
          this.data.set(data);
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.error.set(failureText(error, 'Fetching inline stores'));
        },
      });
  }
}
