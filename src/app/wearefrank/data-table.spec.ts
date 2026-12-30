import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SettingsService } from '../settings/settings.service';
import { MemorySettingsStore, SETTINGS_STORE } from '../settings/store';
import { CellTemplate, DataTable, DetailTemplate, TableColumn } from './data-table';
import { PageHeader } from './page-header';
import { AdvancedOnly } from './view-only';

interface Row {
  id: string;
  name: string;
  state: string;
}

@Component({
  imports: [DataTable, CellTemplate, DetailTemplate, PageHeader, AdvancedOnly],
  template: `
    <wf-page-header
      heading="Adapters"
      context="2 adapters"
      [actions]="[
        { id: 'reload', label: 'Reload' },
        { id: 'raw', label: 'Raw JSON', advancedOnly: true },
      ]"
      (action)="chosen.set($event)"
    >
      <button primary type="button" class="btn btn--primary">Start all</button>
    </wf-page-header>
    <p *wfAdvancedOnly class="adv">Technical</p>
    <wf-data-table
      caption="Adapters"
      [rows]="rows"
      [columns]="columns"
      [rowKey]="key"
      [detailHeading]="name"
      [(selected)]="selected"
    >
      <ng-template wfCell="state" let-row
        ><b class="state">{{ row.state }}</b></ng-template
      >
      <ng-template wfDetail let-row
        ><p class="detail">Detail {{ row.id }}</p></ng-template
      >
    </wf-data-table>
  `,
})
class Host {
  readonly rows: Row[] = [
    { id: 'a1', name: 'Alpha', state: 'Started' },
    { id: 'b2', name: 'Beta', state: 'Stopped' },
  ];
  readonly columns: TableColumn<Row>[] = [
    { key: 'name', label: 'Adapter' },
    { key: 'state', label: 'State' },
    { key: 'id', label: 'ID', advancedOnly: true, mono: true },
  ];
  readonly key = (row: Row) => row.id;
  readonly name = (row: Row) => row.name;
  readonly selected = signal<string | null>(null);
  readonly chosen = signal('');
}

describe('shared calm components', () => {
  function render() {
    TestBed.configureTestingModule({
      providers: [{ provide: SETTINGS_STORE, useValue: new MemorySettingsStore() }],
    });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('hides advanced columns and content in Simple and shows them in Advanced', async () => {
    const { fixture, el } = render();
    const headers = () => [...el.querySelectorAll('th')].map((th) => th.textContent?.trim());
    expect(headers()).toEqual(['Adapter', 'State']);
    expect(el.querySelector('.adv')).toBeNull();
    expect(el.querySelector('.state')?.textContent).toBe('Started');
    TestBed.inject(SettingsService).set('appearance.view', 'advanced');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(headers()).toEqual(['Adapter', 'State', 'ID']);
    expect(el.querySelector('.adv')).not.toBeNull();
  });

  it('selects a row with its button and opens the detail panel', async () => {
    const { fixture, el } = render();
    const button = el.querySelector<HTMLButtonElement>('.wf-data-table__select')!;
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.selected()).toBe('a1');
    expect(el.querySelector('.detail')?.textContent).toBe('Detail a1');
    expect(el.querySelector('wf-detail-panel h2')?.textContent).toBe('Alpha');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    el.querySelector<HTMLButtonElement>('.wf-detail-panel__close')!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.selected()).toBeNull();
    expect(el.querySelector('.detail')).toBeNull();
  });

  it('renders the page header with one primary action and an Actions menu', () => {
    const { fixture, el } = render();
    expect(el.querySelector('h1')?.textContent).toBe('Adapters');
    expect(el.querySelector('.wf-page-header__context')?.textContent?.trim()).toBe('2 adapters');
    expect(el.querySelectorAll('.btn--primary').length).toBe(1);
    // Het menu (ff-menu, CDK-overlay) staat pas in de DOM als het open is.
    expect(document.querySelectorAll('[role="menuitem"]').length).toBe(0);
    el.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!.click();
    fixture.detectChanges();
    const menu = [...document.querySelectorAll('[role="menuitem"]')].map((i) =>
      i.textContent?.trim(),
    );
    expect(menu).toEqual(['Reload']);
  });
});
