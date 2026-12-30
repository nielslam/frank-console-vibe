import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  UrlSerializer,
  provideRouter,
  withInMemoryScrolling,
  withHashLocation,
} from '@angular/router';
import { routes } from './app.routes';
import { MemberUrlSerializer, memberInterceptor } from './cluster';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Clusterselectie: elke schermcall gaat naar het gekozen member, ook als een andere tab wisselde.
    provideHttpClient(withInterceptors([memberInterceptor])),
    // Clusterselectie (A7): elke router-URL draagt ?member= van de gekozen instantie.
    { provide: UrlSerializer, useClass: MemberUrlSerializer },
    provideRouter(
      routes,
      withHashLocation(),
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled', anchorScrolling: 'enabled' }),
    ),
  ],
};
