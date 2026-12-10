import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink, Routes } from '@angular/router';
import { AdapterStatus } from './adapter-status';
import { ConfigurationUpload } from './configuration-upload';
import { ConfigurationVersions } from './configuration-versions';
import { ConfigurationXml } from './configuration-xml';
import { ConfigurationsManage } from './configurations-manage';
import { MessageDetail } from './message-detail';
import { MessageStoreList } from './message-store-list';
import { Icon } from './wearefrank/icon';

@Component({
  imports: [Icon, RouterLink],
  template: `
    <header class="page-header">
      <h1>{{ route.snapshot.data['title'] }}</h1>
    </header>
    <section class="empty-state">
      <span class="empty-state__icon" aria-hidden="true">
        <wf-icon [name]="route.snapshot.data['state'] === 'error' ? 'warn' : 'empty'" />
      </span>
      <h2>{{ route.snapshot.data['subtitle'] }}</h2>
      <p>{{ route.snapshot.data['description'] }}</p>
      @if (route.snapshot.data['state'] === 'error') {
        <div class="actions">
          <a class="btn" routerLink="/status">Terug naar status</a>
        </div>
      }
    </section>
  `,
})
export class ConsolePage {
  protected readonly route = inject(ActivatedRoute);
}

@Component({ template: '' })
export class SessionRoute {}

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'status' },
  {
    path: 'status',
    component: AdapterStatus,
    data: { title: 'Status' },
  },
  { path: ':configuration/adapter/:name/statistics', component: AdapterStatus },
  // Berichtopslag met de hashpaden van de bestaande console (Message Log, Message Store, Error Store).
  {
    path: ':configuration/adapters/:adapter/:storageSource/:storageSourceName',
    component: MessageStoreList,
    data: { title: 'Berichtopslag' },
  },
  {
    path: ':configuration/adapters/:adapter/:storageSource/:storageSourceName/stores/:processState',
    component: MessageStoreList,
    data: { title: 'Berichtopslag' },
  },
  {
    path: ':configuration/adapters/:adapter/:storageSource/:storageSourceName/stores/:processState/messages/:messageId',
    component: MessageDetail,
    data: { title: 'Bericht' },
  },
  {
    path: 'logging',
    component: ConsolePage,
    data: {
      title: 'Logging',
      subtitle: 'Logbestemming',
      description: 'Deze appshell bereidt de logbestemming voor.',
    },
  },
  // Configuratiebeheer met de hashpaden van de bestaande console (Show/Manage/Upload Configurations).
  { path: 'configurations', component: ConfigurationXml, data: { title: 'Configuratie-XML' } },
  {
    path: 'configurations/manage',
    component: ConfigurationsManage,
    data: { title: 'Configuraties' },
  },
  {
    path: 'configurations/manage/:name',
    component: ConfigurationVersions,
    data: { title: 'Configuratieversies' },
  },
  {
    path: 'configurations/upload',
    component: ConfigurationUpload,
    data: { title: 'Configuratie uploaden' },
  },
  {
    path: 'logging/:directory',
    component: ConsolePage,
    data: {
      title: 'Logging',
      subtitle: 'Logmap',
      description: 'Deze appshell bewaart de bestaande directe link naar een logmap.',
    },
  },
  {
    path: 'logging/:directory/:file',
    component: ConsolePage,
    data: {
      title: 'Logging',
      subtitle: 'Logbestand',
      description: 'Deze appshell bewaart de bestaande directe link naar een logbestand.',
    },
  },
  { path: 'login', component: SessionRoute },
  { path: 'logout', component: SessionRoute },
  {
    path: 'error',
    component: ConsolePage,
    data: {
      title: 'Foutpagina',
      subtitle: 'De pagina kon niet worden geladen',
      state: 'error',
      description: 'Ga terug naar de statuspagina.',
    },
  },
  {
    path: '**',
    component: ConsolePage,
    data: {
      title: 'Pagina niet gevonden',
      subtitle: 'Onbekende bestemming',
      state: 'error',
      description: 'Controleer het adres of ga naar Status.',
    },
  },
];
