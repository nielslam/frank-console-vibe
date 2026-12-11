import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink, Routes } from '@angular/router';
import { AdapterStatus } from './adapter-status';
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
  {
    path: 'statistics',
    loadComponent: () => import('./statistics-overview').then((m) => m.StatisticsOverview),
    data: { title: 'Statistieken' },
  },
  {
    path: ':configuration/adapter/:name/statistics',
    component: AdapterStatus,
  },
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
  // Logging en runtime-informatie met de hashpaden van de bestaande console; lui geladen.
  {
    path: 'logging',
    loadComponent: () => import('./log-browser').then((m) => m.LogBrowser),
    data: { title: 'Logging' },
  },
  {
    path: 'logging/settings',
    loadComponent: () => import('./log-settings').then((m) => m.LogSettingsPage),
    data: { title: 'Loginstellingen' },
  },
  {
    path: 'logging/settings/add',
    loadComponent: () => import('./log-add').then((m) => m.LogAdd),
    data: { title: 'Logger toevoegen' },
  },
  {
    path: 'environment-variables',
    loadComponent: () => import('./environment-variables').then((m) => m.EnvironmentVariables),
    data: { title: 'Omgevingsvariabelen' },
  },
  {
    path: 'connections',
    loadComponent: () => import('./connections').then((m) => m.Connections),
    data: { title: 'Verbindingen' },
  },
  // Scheduler en monitors met de hashpaden van de bestaande console; lui geladen.
  {
    path: 'scheduler',
    loadComponent: () => import('./scheduler').then((m) => m.Scheduler),
    data: { title: 'Scheduler' },
  },
  {
    path: 'scheduler/new',
    loadComponent: () => import('./job-form').then((m) => m.JobFormPage),
    data: { title: 'Job toevoegen' },
  },
  {
    path: 'scheduler/edit/:group/:name',
    loadComponent: () => import('./job-form').then((m) => m.JobFormPage),
    data: { title: 'Job wijzigen' },
  },
  {
    path: 'monitors',
    loadComponent: () => import('./monitors').then((m) => m.Monitors),
    data: { title: 'Monitors' },
  },
  {
    path: 'monitors/new',
    loadComponent: () => import('./monitor-new').then((m) => m.MonitorNew),
    data: { title: 'Monitor toevoegen' },
  },
  {
    path: 'monitors/:monitor/triggers/new',
    loadComponent: () => import('./trigger-form').then((m) => m.TriggerFormPage),
    data: { title: 'Trigger toevoegen' },
  },
  {
    path: 'monitors/:monitor/triggers/:trigger',
    loadComponent: () => import('./trigger-form').then((m) => m.TriggerFormPage),
    data: { title: 'Trigger wijzigen' },
  },
  // Testing-sectie (#11) met de hashpaden van de bestaande console.
  {
    path: 'testing',
    loadComponent: () => import('./testing-hub').then((m) => m.TestingHub),
    data: { title: 'Testen' },
  },
  {
    path: 'test-pipeline',
    loadComponent: () => import('./test-pipeline').then((m) => m.TestPipeline),
    data: { title: 'Pipeline testen' },
  },
  {
    path: 'test-service-listener',
    loadComponent: () => import('./test-service-listener').then((m) => m.TestServiceListener),
    data: { title: 'ServiceListener testen' },
  },
  {
    path: 'testing/larva',
    loadComponent: () => import('./testing-embed').then((m) => m.TestingEmbed),
    data: { title: 'Larva', tool: 'larva' },
  },
  {
    path: 'testing/ladybug',
    loadComponent: () => import('./testing-embed').then((m) => m.TestingEmbed),
    data: { title: 'Ladybug', tool: 'ladybug' },
  },
  {
    path: 'testing/ladybug-legacy',
    loadComponent: () => import('./testing-embed').then((m) => m.TestingEmbed),
    data: { title: 'Ladybug (legacy)', tool: 'ladybug-legacy' },
  },
  // Geavanceerd (#12) met de hashpaden van de bestaande console; lui geladen.
  {
    path: 'advanced',
    loadComponent: () => import('./advanced-hub').then((m) => m.AdvancedHub),
    data: { title: 'Geavanceerd' },
  },
  {
    path: 'jdbc/execute-query',
    loadComponent: () => import('./jdbc-query').then((m) => m.JdbcQuery),
    data: { title: 'Query uitvoeren' },
  },
  {
    path: 'jdbc/browse-tables',
    loadComponent: () => import('./jdbc-browse').then((m) => m.JdbcBrowse),
    data: { title: 'Tabellen bekijken' },
  },
  {
    path: 'ibisstore-summary',
    loadComponent: () => import('./ibisstore-summary').then((m) => m.IbisstoreSummary),
    data: { title: 'Ibisstore-overzicht' },
  },
  {
    path: 'liquibase',
    loadComponent: () => import('./liquibase').then((m) => m.Liquibase),
    data: { title: 'Liquibase' },
  },
  {
    path: 'jms/browse-queue',
    loadComponent: () => import('./jms').then((m) => m.Jms),
    data: { title: 'JMS-queue bekijken', mode: 'browse' },
  },
  {
    path: 'jms/send-message',
    loadComponent: () => import('./jms').then((m) => m.Jms),
    data: { title: 'JMS-bericht versturen', mode: 'send' },
  },
  {
    path: 'inlinestores/overview',
    loadComponent: () => import('./inline-stores').then((m) => m.InlineStores),
    data: { title: 'Inline stores' },
  },
  {
    path: 'webservices',
    loadComponent: () => import('./webservices').then((m) => m.Webservices),
    data: { title: 'Webservices' },
  },
  {
    path: 'security-items',
    loadComponent: () => import('./security-items').then((m) => m.SecurityItemsPage),
    data: { title: 'Security Items' },
  },
  {
    path: 'websocket-test',
    loadComponent: () => import('./websocket-test').then((m) => m.WebsocketTest),
    data: { title: 'WebSocket-test' },
  },
  {
    path: 'iaf-update',
    loadComponent: () => import('./version-info').then((m) => m.VersionInfo),
    data: { title: 'Versie-informatie' },
  },
  {
    path: 'customView/:name',
    loadComponent: () => import('./custom-view').then((m) => m.CustomViewPage),
    data: { title: 'Custom view' },
  },
  // Configuratiebeheer met de hashpaden van de bestaande console (Show/Manage/Upload Configurations).
  {
    path: 'configurations',
    loadComponent: () => import('./configuration-xml').then((m) => m.ConfigurationXml),
    data: { title: 'Configuratie-XML' },
  },
  {
    path: 'configurations/manage',
    component: ConfigurationsManage,
    data: { title: 'Configuraties' },
  },
  {
    path: 'configurations/manage/:name',
    loadComponent: () => import('./configuration-versions').then((m) => m.ConfigurationVersions),
    data: { title: 'Configuratieversies' },
  },
  {
    path: 'configurations/upload',
    loadComponent: () => import('./configuration-upload').then((m) => m.ConfigurationUpload),
    data: { title: 'Configuratie uploaden' },
  },
  {
    path: 'logging/:directory',
    loadComponent: () => import('./log-browser').then((m) => m.LogBrowser),
    data: { title: 'Logging' },
  },
  {
    path: 'logging/:directory/:file',
    loadComponent: () => import('./log-file').then((m) => m.LogFile),
    data: { title: 'Logbestand' },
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
