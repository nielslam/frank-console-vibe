import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../icon';

export type StatTone = 'neutral' | 'ok' | 'warn' | 'error';

/**
 * Kengetal-tegel: label, waarde en een korte toelichting. Een statuskleur verschijnt alleen
 * samen met een icoon en de tekst in `hint`, nooit als enige drager van betekenis.
 */
@Component({
  selector: 'wf-stat',
  imports: [Icon, RouterLink],
  template: `
    @if (link(); as target) {
      <a class="stat" [attr.data-tone]="tone()" [routerLink]="target" [queryParams]="query()">
        <span class="stat__label">{{ label() }}</span>
        <span class="stat__value">{{ value() }}</span>
        @if (hint()) {
          <span class="stat__hint">
            @if (icon(); as name) {
              <wf-icon [name]="name" [size]="14" />
            }
            {{ hint() }}
          </span>
        }
      </a>
    } @else {
      <div class="stat" [attr.data-tone]="tone()">
        <span class="stat__label">{{ label() }}</span>
        <span class="stat__value">{{ value() }}</span>
        @if (hint()) {
          <span class="stat__hint">
            @if (icon(); as name) {
              <wf-icon [name]="name" [size]="14" />
            }
            {{ hint() }}
          </span>
        }
      </div>
    }
  `,
  styleUrl: './stat.css',
})
export class Stat {
  readonly label = input.required<string>();
  readonly value = input.required<string | number>();
  readonly hint = input('');
  readonly tone = input<StatTone>('neutral');
  readonly link = input<string | null>(null);
  readonly query = input<Record<string, string> | null>(null);
  readonly icon = computed(
    () =>
      (
        ({ ok: 'check', warn: 'warn', error: 'warn', neutral: null }) as Record<
          StatTone,
          string | null
        >
      )[this.tone()],
  );
}
