import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { InlineOverview, PROCESS_STATES, inlineLink } from './advanced';
import { AdvancedApi } from './advanced-api';
import { FrankApi } from './frank-api';
import { failureText } from './message-store-api';
import { storeTitle } from './message-store';
import { Icon } from './wearefrank/icon';

/**
 * `/inlinestores/overview` (InlineStore Overview): receivers met berichten in een inline store,
 * per status. De link naar de lijst verschijnt met `browseMessages`; de lijst toetst zelf
 * `browseMessage`, ook bij een directe URL.
 */
@Component({
  selector: 'app-inline-stores',
  imports: [Icon, RouterLink],
  template: `
    <header class="page-header">
      <div>
        <p class="eyebrow">Geavanceerd · Berichtenverkeer</p>
        <h1>Inline stores</h1>
        <p>Receivers met berichten in een inline store, per status. Alleen aantallen.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn" (click)="load()" [disabled]="loading()">
          <wf-icon name="refresh" [size]="16" />Vernieuwen
        </button>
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
    @if (loading() && !data()) {
      <div
        class="skeleton"
        role="status"
        aria-label="Inline stores laden"
        style="height: 8rem"
      ></div>
    }
    @if (data()) {
      @for (state of states(); track state.state) {
        <section class="card result-card" [attr.aria-labelledby]="'inline-' + state.state">
          <div class="result-card__head">
            <h2 [id]="'inline-' + state.state">{{ state.label }}</h2>
            <span class="hint">{{ state.total }} berichten</span>
          </div>
          @if (state.items.length) {
            <div class="table-scroll">
              <table class="table">
                <caption class="visually-hidden">
                  Receivers met status
                  {{
                    state.label
                  }}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Configuratie</th>
                    <th scope="col">Adapter</th>
                    <th scope="col">Receiver</th>
                    <th scope="col" class="num">Berichten</th>
                  </tr>
                </thead>
                <tbody>
                  @for (
                    item of state.items;
                    track item.configurationName + item.adapterName + item.receiverName
                  ) {
                    <tr>
                      <td>{{ item.configurationName }}</td>
                      <td>{{ item.adapterName }}</td>
                      <th scope="row">{{ item.receiverName }}</th>
                      <td class="num">
                        @if (canBrowse()) {
                          <a [routerLink]="link(state.state, item)"
                            >{{ item.messageCount
                            }}<span class="visually-hidden"> berichten openen</span></a
                          >
                        } @else {
                          {{ item.messageCount }}
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="hint">Geen receivers met deze status.</p>
          }
        </section>
      }
    }
  `,
  styleUrls: ['./logging.css', './scheduling.css', './testing.css', './advanced.css'],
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
          this.error.set(failureText(error, 'Inline stores ophalen'));
        },
      });
  }
}
