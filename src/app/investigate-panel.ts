import { NgTemplateOutlet } from '@angular/common';
import { Component, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { InvestigateLink } from './investigate';
import { FfPanel } from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';

/**
 * Investigate-blok: logs rond het moment, Ladybug, opnieuw testen, statistiek en status.
 * `panel` is één rustig secundair blok (berichtdetail); `compact` is een uitklapper (Needs attention).
 * De links komen al gefilterd op rechten binnen (`investigateLinks`).
 */
@Component({
  selector: 'app-investigate',
  imports: [FfPanel, Icon, NgTemplateOutlet, RouterLink],
  template: `
    @if (links().length) {
      @if (variant() === 'compact') {
        <details class="investigate investigate--compact">
          <summary [attr.aria-label]="'Investigate ' + subject()">
            <wf-icon name="search" [size]="14" />Investigate
          </summary>
          <ng-container *ngTemplateOutlet="list" />
        </details>
      } @else {
        <section ff-panel class="investigate" aria-labelledby="investigate-title">
          <h2 id="investigate-title">Investigate</h2>
          <ng-container *ngTemplateOutlet="list" />
        </section>
      }
    }
    <ng-template #list>
      <ul class="investigate__list">
        @for (link of links(); track link.kind) {
          <li>
            @if (link.copy || link.message != null) {
              <button
                type="button"
                class="investigate__item"
                [attr.data-investigate]="link.kind"
                (click)="open(link)"
              >
                <wf-icon [name]="link.icon" [size]="16" /><span
                  ><strong>{{ link.label }}</strong
                  ><small>{{ link.hint }}</small></span
                >
              </button>
            } @else {
              <a
                class="investigate__item"
                [attr.data-investigate]="link.kind"
                [routerLink]="link.path"
                [queryParams]="link.query"
                ><wf-icon [name]="link.icon" [size]="16" /><span
                  ><strong>{{ link.label }}</strong
                  ><small>{{ link.hint }}</small></span
                ></a
              >
            }
          </li>
        }
      </ul>
    </ng-template>
    @if (toast(); as text) {
      <p class="investigate__toast" role="status">{{ text }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .investigate h2 {
      font-size: 1rem;
      margin: 0 0 0.5rem;
    }
    .investigate__list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr));
      gap: 0.25rem 0.75rem;
    }
    .investigate__item {
      display: flex;
      gap: 0.5rem;
      align-items: flex-start;
      width: 100%;
      padding: 0.4rem 0.5rem;
      border: 0;
      background: none;
      font: inherit;
      text-align: left;
      color: inherit;
      text-decoration: none;
      cursor: pointer;
      border-radius: var(--ff-radius-sm);
    }
    .investigate__item:focus-visible {
      outline: 2px solid var(--ff-color-focus-ring);
      outline-offset: 1px;
    }
    .investigate__item:hover,
    .investigate__item:focus-visible {
      background: var(--ff-color-bg-hover);
    }
    .investigate__item span {
      display: flex;
      flex-direction: column;
    }
    .investigate__item small {
      color: var(--ff-color-text-secondary);
    }
    .investigate--compact summary {
      cursor: pointer;
      display: inline-flex;
      gap: 0.35rem;
      align-items: center;
      min-height: 24px;
      font-size: 0.875rem;
      font-weight: 600;
      color: var(--ff-color-text-primary);
    }
    .investigate--compact[open] .investigate__list {
      margin-top: 0.35rem;
    }
    .investigate__toast {
      position: fixed;
      bottom: 1.5rem;
      left: 50%;
      transform: translateX(-50%);
      background: var(--ff-color-text-primary);
      color: var(--ff-color-text-inverse);
      border-radius: var(--ff-radius-md);
      box-shadow: var(--ff-shadow-overlay);
      padding: 0.6rem 1rem;
      z-index: 50;
      margin: 0;
      max-width: min(36rem, 90vw);
    }
  `,
})
export class InvestigatePanel {
  private readonly router = inject(Router);
  readonly links = input.required<InvestigateLink[]>();
  readonly variant = input<'panel' | 'compact'>('panel');
  readonly subject = input('');
  readonly toast = signal('');

  async open(link: InvestigateLink): Promise<void> {
    let notice = '';
    if (link.copy) {
      let copied = false;
      try {
        await navigator.clipboard.writeText(link.copy.value);
        copied = true;
      } catch {
        copied = false;
      }
      // Ladybug kent geen filter via de URL; het id staat op het klembord om in Ladybug te zoeken.
      // De melding gaat mee naar de Ladybug-pagina (routerstatus), zodat hij zichtbaar blijft.
      notice = copied
        ? `${link.copy.label} ${link.copy.value} copied. Paste it in Ladybug's search.`
        : `Copying failed. Search Ladybug for ${link.copy.label.toLowerCase()} ${link.copy.value}.`;
      this.show(notice);
    }
    const path = Array.isArray(link.path) ? link.path : [link.path];
    await this.router.navigate(path, {
      queryParams: link.query,
      ...(link.message != null
        ? { state: { message: link.message, preloaded: true } }
        : notice
          ? { state: { notice } }
          : {}),
    });
  }

  private show(text: string): void {
    this.toast.set(text);
    setTimeout(() => this.toast() === text && this.toast.set(''), 6000);
  }
}
