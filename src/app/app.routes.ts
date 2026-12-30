import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink, Routes } from '@angular/router';
import { FfButton, FfEmptyState } from '@frankframework/ui-angular';
import { PageHeader } from './wearefrank/page-header';
import { SettingsService } from './settings/settings.service';

@Component({
  imports: [FfButton, FfEmptyState, PageHeader, RouterLink],
  template: `
    <wf-page-header [heading]="route.snapshot.data['title']" />
    <ff-empty-state
      [level]="2"
      [title]="route.snapshot.data['subtitle']"
      [description]="route.snapshot.data['description']"
    >
      @if (route.snapshot.data['state'] === 'error') {
        <a ff-button variant="secondary" routerLink="/status">Back to Adapter Status</a>
      }
    </ff-empty-state>
  `,
})
export class ConsolePage {
  protected readonly route = inject(ActivatedRoute);
}

@Component({ template: '' })
export class SessionRoute {}

export const routes: Routes = [
  // Startpagina uit Console Settings; een ongeldige waarde valt in het register al terug op /status.
  {
    path: '',
    pathMatch: 'full',
    redirectTo: () => inject(SettingsService).value('navigation.startPage')(),
  },
  {
    path: 'settings',
    loadComponent: () => import('./settings/settings-page').then((m) => m.SettingsPage),
  },
  {
    path: 'status',
    loadComponent: () => import('./adapter-status').then((m) => m.AdapterStatus),
    data: { title: 'Adapter Status' },
  },
  {
    path: 'instances',
    loadComponent: () => import('./instances').then((m) => m.Instances),
    data: { title: 'Instances' },
  },
  {
    path: 'statistics',
    loadComponent: () => import('./statistics-overview').then((m) => m.StatisticsOverview),
    data: { title: 'Statistics' },
  },
  {
    path: ':configuration/adapter/:name/statistics',
    loadComponent: () => import('./adapter-status').then((m) => m.AdapterStatus),
  },
  // Berichtopslag met de hashpaden van de bestaande console (Message Log, Message Store, Error Store).
  {
    path: ':configuration/adapters/:adapter/:storageSource/:storageSourceName',
    loadComponent: () => import('./message-store-list').then((m) => m.MessageStoreList),
    data: { title: 'Message storage' },
  },
  {
    path: ':configuration/adapters/:adapter/:storageSource/:storageSourceName/stores/:processState',
    loadComponent: () => import('./message-store-list').then((m) => m.MessageStoreList),
    data: { title: 'Message storage' },
  },
  {
    path: ':configuration/adapters/:adapter/:storageSource/:storageSourceName/stores/:processState/messages/:messageId',
    loadComponent: () => import('./message-detail').then((m) => m.MessageDetail),
    data: { title: 'Message' },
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
    data: { title: 'Log Settings' },
  },
  {
    path: 'logging/settings/add',
    loadComponent: () => import('./log-add').then((m) => m.LogAdd),
    data: { title: 'Add Logger' },
  },
  {
    path: 'environment-variables',
    loadComponent: () => import('./environment-variables').then((m) => m.EnvironmentVariables),
    data: { title: 'Environment Variables' },
  },
  {
    path: 'connections',
    loadComponent: () => import('./connections').then((m) => m.Connections),
    data: { title: 'Connection Overview' },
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
    data: { title: 'Add Job' },
  },
  {
    path: 'scheduler/edit/:group/:name',
    loadComponent: () => import('./job-form').then((m) => m.JobFormPage),
    data: { title: 'Edit Job' },
  },
  {
    path: 'monitors',
    loadComponent: () => import('./monitors').then((m) => m.Monitors),
    data: { title: 'Monitors' },
  },
  {
    path: 'monitors/new',
    loadComponent: () => import('./monitor-new').then((m) => m.MonitorNew),
    data: { title: 'Add Monitor' },
  },
  {
    path: 'monitors/:monitor/triggers/new',
    loadComponent: () => import('./trigger-form').then((m) => m.TriggerFormPage),
    data: { title: 'Add Trigger' },
  },
  {
    path: 'monitors/:monitor/triggers/:trigger',
    loadComponent: () => import('./trigger-form').then((m) => m.TriggerFormPage),
    data: { title: 'Edit Trigger' },
  },
  // Testing-sectie (#11) met de hashpaden van de bestaande console.
  {
    path: 'testing',
    loadComponent: () => import('./testing-hub').then((m) => m.TestingHub),
    data: { title: 'Testing' },
  },
  {
    path: 'test-pipeline',
    loadComponent: () => import('./test-pipeline').then((m) => m.TestPipeline),
    data: { title: 'Test a PipeLine' },
  },
  {
    path: 'test-service-listener',
    loadComponent: () => import('./test-service-listener').then((m) => m.TestServiceListener),
    data: { title: 'Test Service Listener' },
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
    data: { title: 'Advanced' },
  },
  {
    path: 'jdbc/execute-query',
    loadComponent: () => import('./jdbc-query').then((m) => m.JdbcQuery),
    data: { title: 'Execute Query' },
  },
  {
    path: 'jdbc/browse-tables',
    loadComponent: () => import('./jdbc-browse').then((m) => m.JdbcBrowse),
    data: { title: 'Browse Tables' },
  },
  {
    path: 'ibisstore-summary',
    loadComponent: () => import('./ibisstore-summary').then((m) => m.IbisstoreSummary),
    data: { title: 'Ibisstore Summary' },
  },
  {
    path: 'liquibase',
    loadComponent: () => import('./liquibase').then((m) => m.Liquibase),
    data: { title: 'Liquibase' },
  },
  {
    path: 'jms/browse-queue',
    loadComponent: () => import('./jms').then((m) => m.Jms),
    data: { title: 'Browse Queue', mode: 'browse' },
  },
  {
    path: 'jms/send-message',
    loadComponent: () => import('./jms').then((m) => m.Jms),
    data: { title: 'Send Message', mode: 'send' },
  },
  {
    path: 'inlinestores/overview',
    loadComponent: () => import('./inline-stores').then((m) => m.InlineStores),
    data: { title: 'Inline Stores' },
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
    data: { title: 'WebSocket Test' },
  },
  {
    path: 'iaf-update',
    loadComponent: () => import('./version-info').then((m) => m.VersionInfo),
    data: { title: 'Version Information' },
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
    data: { title: 'Show Configuration' },
  },
  {
    path: 'configurations/manage',
    loadComponent: () => import('./configurations-manage').then((m) => m.ConfigurationsManage),
    data: { title: 'Manage Configurations' },
  },
  {
    path: 'configurations/manage/:name',
    loadComponent: () => import('./configuration-versions').then((m) => m.ConfigurationVersions),
    data: { title: 'Configuration Versions' },
  },
  {
    path: 'configurations/upload',
    loadComponent: () => import('./configuration-upload').then((m) => m.ConfigurationUpload),
    data: { title: 'Upload Configuration' },
  },
  {
    path: 'logging/:directory',
    loadComponent: () => import('./log-browser').then((m) => m.LogBrowser),
    data: { title: 'Logging' },
  },
  {
    path: 'logging/:directory/:file',
    loadComponent: () => import('./log-file').then((m) => m.LogFile),
    data: { title: 'Log File' },
  },
  { path: 'login', component: SessionRoute },
  { path: 'logout', component: SessionRoute },
  {
    path: 'error',
    component: ConsolePage,
    data: {
      title: 'Error',
      subtitle: 'The page could not be loaded',
      state: 'error',
      description: 'Go back to the Adapter Status page.',
    },
  },
  {
    path: '**',
    component: ConsolePage,
    data: {
      title: 'Page Not Found',
      subtitle: 'Unknown destination',
      state: 'error',
      description: 'Check the address or go to Adapter Status.',
    },
  },
];
