import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FfIconButton } from '@frankframework/ui-angular';
import { Icon } from './icon';

let nextId = 0;
const DRAWER = '(max-width: 1099px)';

/**
 * Detailpaneel rechts (Penpot-lijst met detail). Vanaf 1100px staat het naast de lijst; smaller
 * schuift het als lade over de pagina (dialoog), op 390px schermvullend. Escape en Sluiten
 * geven de focus terug aan `returnFocus` (meestal de knop van de gekozen rij).
 *
 * <wf-detail-panel [open]="!!selected()" [heading]="selected()?.name ?? ''" (closed)="clear()">
 *   …details en acties van de rij…
 * </wf-detail-panel>
 */
@Component({
  selector: 'wf-detail-panel',
  imports: [FfIconButton, Icon],
  host: {
    '[class.wf-detail-panel--open]': 'open()',
    '[class.wf-detail-panel--drawer]': 'drawer()',
  },
  template: `
    @if (open()) {
      @if (drawer()) {
        <div class="wf-detail-panel__backdrop" aria-hidden="true" (click)="close()"></div>
      }
      <aside
        class="wf-detail-panel__body"
        tabindex="-1"
        [id]="panelId()"
        [attr.role]="drawer() ? 'dialog' : 'region'"
        [attr.aria-modal]="drawer() ? 'true' : null"
        [attr.aria-labelledby]="panelId() + '-title'"
        (keydown.escape)="$event.stopPropagation(); close()"
        (keydown.tab)="trap($event)"
        (keydown.shift.tab)="trap($event)"
      >
        <div class="wf-detail-panel__head">
          <h2 [id]="panelId() + '-title'">{{ heading() }}</h2>
          <button
            ff-icon-button
            class="wf-detail-panel__close"
            [label]="'Close details of ' + heading()"
            (click)="close()"
          >
            <wf-icon name="close" [size]="16" />
          </button>
        </div>
        <div class="wf-detail-panel__content"><ng-content /></div>
      </aside>
    }
  `,
  styles: `
    :host {
      display: none;
      min-width: 0;
    }
    :host(.wf-detail-panel--open) {
      display: block;
    }
    .wf-detail-panel__body {
      position: sticky;
      top: 16px;
      max-height: calc(100vh - 32px);
      overflow: auto;
      padding: 16px 20px;
      border: 1px solid var(--color-border);
      border-radius: var(--radius-lg);
      background: var(--color-surface);
    }
    .wf-detail-panel__body:focus {
      outline: none;
    }
    .wf-detail-panel__body:focus-visible {
      outline: 3px solid var(--color-focus);
    }
    .wf-detail-panel__head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 12px;
    }
    .wf-detail-panel__head h2 {
      margin: 0;
      font-size: 1rem;
      overflow-wrap: anywhere;
    }
    .wf-detail-panel__close {
      min-width: 32px;
      padding: 4px;
    }
    :host(.wf-detail-panel--drawer) .wf-detail-panel__backdrop {
      position: fixed;
      inset: 0;
      z-index: 30;
      background: var(--scrim);
    }
    :host(.wf-detail-panel--drawer) .wf-detail-panel__body {
      position: fixed;
      top: 0;
      right: 0;
      bottom: 0;
      z-index: 31;
      width: min(28rem, 100vw);
      max-height: none;
      border-radius: 0;
      box-shadow: var(--shadow-modal);
    }
    @media (max-width: 760px) {
      :host(.wf-detail-panel--drawer) .wf-detail-panel__body {
        width: 100vw;
        padding: 16px;
      }
    }
  `,
})
export class DetailPanel {
  readonly open = input(false);
  readonly heading = input('');
  /** Element dat na sluiten de focus krijgt; standaard het element dat focus had bij openen. */
  readonly returnFocus = input<HTMLElement | null>(null);
  readonly closed = output<void>();
  readonly panelId = input('wf-detail-' + nextId++);
  readonly drawer = signal(false);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private opener: HTMLElement | null = null;

  constructor() {
    const query = typeof matchMedia === 'function' ? matchMedia(DRAWER) : null;
    if (query) {
      this.drawer.set(query.matches);
      const listen = (event: MediaQueryListEvent) => this.drawer.set(event.matches);
      query.addEventListener?.('change', listen);
      inject(DestroyRef).onDestroy(() => query.removeEventListener?.('change', listen));
    }
    // Bij openen (of een andere rij): focus naar het paneel, zodat lezers de details direct horen.
    effect(() => {
      if (!this.open()) return;
      this.heading();
      const active = document.activeElement as HTMLElement | null;
      if (active && !this.host.nativeElement.contains(active)) this.opener = active;
      if (this.drawer())
        afterNextRender(
          () =>
            this.host.nativeElement.querySelector<HTMLElement>('.wf-detail-panel__body')?.focus(),
          { injector: this.injector },
        );
    });
  }

  /** In de lade (modale dialoog) blijft Tab/Shift+Tab binnen het paneel. */
  trap(event: Event): void {
    if (!this.drawer()) return;
    const body = this.host.nativeElement.querySelector<HTMLElement>('.wf-detail-panel__body');
    if (!body) return;
    const focusable = Array.from(
      body.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (!focusable.length) {
      event.preventDefault();
      body.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    const back = (event as KeyboardEvent).shiftKey;
    if (back && (active === first || active === body)) {
      event.preventDefault();
      last.focus();
    } else if (!back && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  close(): void {
    this.closed.emit();
    (this.returnFocus() ?? this.opener)?.focus();
  }
}
