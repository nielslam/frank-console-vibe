import { DatePipe } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { ClusterService, REACH_TEXT, memberHost } from './cluster';
import { Icon } from './wearefrank/icon';

/**
 * 'All instances' op een scherm dat per instantie werkt (logging, testen, configuraties, beheer):
 * de console kiest niet stil een member, de gebruiker kiest er expliciet één. Daarna gaan
 * acties en tests naar die instantie en noemen bevestigingen haar.
 */
@Component({
  selector: 'app-instance-picker',
  imports: [DatePipe, Icon],
  template: `
    <header class="page-header">
      <h1>{{ page() }}</h1>
      <p class="page-lead">
        {{ page() }} works on one Frank!Framework instance at a time. Choose the instance; actions
        and tests on this page then go to that instance only.
      </p>
    </header>
    <section class="panel picker" aria-labelledby="picker-title" data-testid="instance-picker">
      <h2 id="picker-title">Choose an instance</h2>
      <ul>
        @for (member of members(); track member.key) {
          <li>
            <button
              type="button"
              class="btn"
              [attr.aria-label]="'Open ' + page() + ' on ' + member.label"
              (click)="open(member.key)"
            >
              {{ member.label }}<wf-icon name="chevron" [size]="16" />
            </button>
            <span class="muted"
              >{{ member.host }} · {{ member.address }} · {{ member.reach }}
              @if (member.at) {
                · fetched {{ member.at | date: 'HH:mm:ss' }}
              }
            </span>
          </li>
        }
      </ul>
    </section>
  `,
  styles: `
    .picker ul {
      display: grid;
      gap: 12px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .picker li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
    }
    .picker .muted {
      font-size: 0.8125rem;
      overflow-wrap: anywhere;
    }
  `,
})
export class InstancePicker {
  readonly page = input.required<string>();
  private readonly cluster = inject(ClusterService);
  private readonly router = inject(Router);

  /** Zelfde scherm, nu op het gekozen member. */
  open(key: string): void {
    void this.router.navigate([], { queryParams: { member: key }, queryParamsHandling: 'merge' });
  }

  readonly members = computed(() =>
    this.cluster.members().map((member) => {
      const reach = this.cluster.reach()[member.id];
      return {
        key: this.cluster.key(member),
        label: this.cluster.label(member),
        host: member.attributes?.name ?? memberHost(member),
        address: member.address,
        reach: REACH_TEXT[reach?.reach ?? ''] ?? 'Not fetched yet',
        at: reach?.at,
      };
    }),
  );
}
