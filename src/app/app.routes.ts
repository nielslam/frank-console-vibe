import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink, Routes } from '@angular/router';

@Component({
  imports: [RouterLink],
  template: `
    <h1>{{ route.snapshot.data['title'] }}</h1>
    <section class="panel">
      <h2>{{ route.snapshot.data['subtitle'] }}</h2>
      @if (route.snapshot.data['state'] === 'status') {
        <dl>
          <dt>Configuratie</dt>
          <dd>{{ route.snapshot.queryParamMap.get('configuration') || 'Alle configuraties' }}</dd>
          <dt>Adapter</dt>
          <dd>{{ route.snapshot.queryParamMap.get('adapter') || 'Alle adapters' }}</dd>
        </dl>
      } @else {
        <p>{{ route.snapshot.data['description'] }}</p>
        @if (route.snapshot.data['state'] === 'error') {
          <a routerLink="/status">Terug naar status</a>
        }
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
    component: ConsolePage,
    data: { title: 'Status', subtitle: 'Omgevingscontext', state: 'status' },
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
  {
    path: 'configurations',
    component: ConsolePage,
    data: {
      title: 'Configuraties',
      subtitle: 'Configuratiebestemming',
      description: 'Deze appshell bereidt de configuratiebestemming voor.',
    },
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
  {
    path: 'configurations/manage/:name',
    component: ConsolePage,
    data: {
      title: 'Configuraties',
      subtitle: 'Configuratiebeheer',
      description: 'Deze appshell bewaart de bestaande directe link naar een configuratie.',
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
