import { Component, computed, input } from '@angular/core';

/** Lijnicoontjes (24×24, stroke 1.75) in de stijl van de ZWART-rail. Altijd decoratief. */
const PATHS: Record<string, string> = {
  status: 'M3 12h4l3-8 4 16 3-8h4',
  logging: 'M5 4h10l4 4v12H5zM15 4v4h4M8 12h8M8 16h6',
  configurations: 'M12 3 4 7.5v9L12 21l8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  logout: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
  back: 'M19 12H5M11 6l-6 6 6 6',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  refresh: 'M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4',
  chevron: 'M9 6l6 6-6 6',
  chevronDown: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M18 6 6 18',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01',
  warn: 'M12 4 2.5 20h19zM12 10v4M12 17h.01',
  stats: 'M5 20V10M12 20V4M19 20v-7',
  empty: 'M4 13h4l2 3h4l2-3h4M6 5h12l2 8v6H4v-6z',
};

@Component({
  selector: 'wf-icon',
  template: `<svg
    [attr.width]="size()"
    [attr.height]="size()"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path [attr.d]="path()" />
  </svg>`,
  styles: [':host { display: inline-flex; flex: none; }'],
})
export class Icon {
  readonly name = input.required<string>();
  readonly size = input(20);
  protected readonly path = computed(() => PATHS[this.name()] ?? PATHS['grid']);
}
