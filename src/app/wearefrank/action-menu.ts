import {
  Component,
  ElementRef,
  DestroyRef,
  HostListener,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { Icon } from './icon';
import { ViewMode } from '../settings/view-mode';

export interface MenuItem {
  id: string;
  label: string;
  icon?: string;
  danger?: boolean;
  /** Reden waarom het item niet kan; het item blijft zichtbaar zodat de functie vindbaar blijft. */
  disabledReason?: string;
  /** Alleen in de weergave Advanced; in Simple blijft de functie via de pagina of zoeken bereikbaar. */
  advancedOnly?: boolean;
}

let nextId = 0;

/**
 * Actiemenu (Penpot “Actions ▾”): menuknop met pijltjestoetsen, Home/End en Escape.
 * Items zonder recht blijven zichtbaar met reden, zodat functies vindbaar blijven.
 */
@Component({
  selector: 'wf-action-menu',
  imports: [Icon],
  template: `
    <button
      #trigger
      type="button"
      class="btn action-menu__trigger"
      aria-haspopup="menu"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="menuId"
      [attr.aria-label]="ariaLabel() || null"
      (click)="toggle()"
      (keydown.arrowDown)="$event.preventDefault(); show(0)"
      (keydown.arrowUp)="$event.preventDefault(); show(-1)"
    >
      {{ label() }}<wf-icon name="chevronDown" [size]="14" />
    </button>
    <ul
      class="action-menu__list"
      role="menu"
      [id]="menuId"
      [attr.aria-label]="ariaLabel() || label()"
      [hidden]="!open()"
      [style.top.px]="place().top"
      [style.left.px]="place().left"
      (keydown)="onKey($event)"
    >
      @for (item of shown(); track item.id) {
        <li role="none">
          <button
            type="button"
            role="menuitem"
            tabindex="-1"
            class="action-menu__item"
            [class.action-menu__item--danger]="item.danger"
            [attr.aria-disabled]="item.disabledReason ? true : null"
            [attr.title]="item.disabledReason ?? null"
            (click)="choose(item)"
          >
            <wf-icon [name]="item.icon ?? 'chevron'" [size]="16" />
            <span>
              {{ item.label }}
              @if (item.disabledReason) {
                <small>{{ item.disabledReason }}</small>
              }
            </span>
          </button>
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      position: relative;
      display: inline-block;
    }
    .action-menu__trigger {
      gap: 6px;
    }
    .action-menu__list {
      /* Vast gepositioneerd, zodat een scrollende tabel het menu niet afsnijdt. */
      position: fixed;
      z-index: 20;
      width: min(15rem, calc(100vw - 32px));
      margin: 4px 0 0;
      padding: 4px;
      list-style: none;
      border: 1px solid var(--color-border);
      border-radius: var(--radius-lg);
      background: var(--color-surface);
      box-shadow: var(--shadow-modal);
    }
    .action-menu__item {
      display: flex;
      align-items: flex-start;
      justify-content: flex-start;
      gap: 10px;
      width: 100%;
      padding: 8px 10px;
      border: 0;
      border-radius: var(--radius);
      background: none;
      color: var(--color-ink);
      font: inherit;
      font-size: 0.8125rem;
      text-align: left;
      cursor: pointer;
    }
    .action-menu__item:hover,
    .action-menu__item:focus-visible {
      background: var(--color-surface-subtle);
      outline: 2px solid var(--color-focus, #1e1e1e);
      outline-offset: -2px;
    }
    .action-menu__item--danger {
      color: var(--color-danger-text);
    }
    .action-menu__item[aria-disabled='true'] {
      color: var(--color-muted);
      cursor: not-allowed;
    }
    .action-menu__item small {
      display: block;
      color: var(--color-muted);
      font-size: 0.75rem;
    }
    .action-menu__item wf-icon {
      margin-top: 1px;
    }
  `,
})
export class ActionMenu {
  readonly label = input('Actions');
  readonly ariaLabel = input('');
  readonly items = input.required<MenuItem[]>();
  readonly selected = output<string>();
  private readonly view = inject(ViewMode);
  /** Items voor de huidige weergave (Simple laat `advancedOnly` weg). */
  readonly shown = computed(() =>
    this.view.advanced() ? this.items() : this.items().filter((item) => !item.advancedOnly),
  );
  readonly open = signal(false);
  readonly place = signal({ top: 0, left: 0 });
  readonly menuId = 'action-menu-' + nextId++;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  constructor() {
    // Capture-fase: ook scrollen in een tabelcontainer (niet alleen het venster) sluit het vaste menu.
    const onScroll = (event: Event) => {
      if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.close(false);
    };
    document.addEventListener('scroll', onScroll, true);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('scroll', onScroll, true));
  }

  toggle(): void {
    if (this.open()) this.close(false);
    else this.show(0);
  }

  show(index: number): void {
    const trigger = this.host.nativeElement.querySelector<HTMLElement>('.action-menu__trigger');
    const rect = trigger?.getBoundingClientRect();
    if (rect) {
      // Rechts uitlijnen op de knop; boven de knop openen als er onder te weinig ruimte is.
      const width = Math.min(240, window.innerWidth - 32);
      const height = 48 * this.shown().length + 8;
      const below = rect.bottom + 4;
      this.place.set({
        top:
          below + height > window.innerHeight && rect.top > height ? rect.top - height - 4 : below,
        left: Math.max(16, Math.min(rect.right - width, window.innerWidth - width - 16)),
      });
    }
    this.open.set(true);
    afterNextRender(() => this.focus(index), { injector: this.injector });
  }

  choose(item: MenuItem): void {
    if (item.disabledReason) return;
    this.close(true);
    this.selected.emit(item.id);
  }

  onKey(event: KeyboardEvent): void {
    const buttons = this.buttons();
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const moves: Record<string, number> = {
      ArrowDown: current + 1,
      ArrowUp: current - 1,
      Home: 0,
      End: -1,
    };
    if (event.key in moves) {
      event.preventDefault();
      this.focus(moves[event.key]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    } else if (event.key === 'Tab') {
      this.close(false);
    }
  }

  @HostListener('window:resize')
  dismiss(): void {
    if (this.open()) this.close(false);
  }

  @HostListener('document:click', ['$event'])
  outside(event: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.close(false);
  }

  private close(refocus: boolean): void {
    this.open.set(false);
    if (refocus)
      this.host.nativeElement.querySelector<HTMLButtonElement>('.action-menu__trigger')?.focus();
  }

  private buttons(): HTMLButtonElement[] {
    return [...this.host.nativeElement.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
  }

  private focus(index: number): void {
    const buttons = this.buttons();
    if (!buttons.length) return;
    buttons[(index + buttons.length) % buttons.length].focus();
  }
}
