import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import { FrankApi, ServerInfo } from './frank-api';
import { RunResult } from './testing';

export interface AdapterChoice {
  configuration: string;
  name: string;
  description: string;
}

/** Contracten van Frank 10.3.0: `TestPipeline`, `TestServiceListener` en de servlet-HEAD van de iframes. */
@Injectable({ providedIn: 'root' })
export class TestingApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(FrankApi);

  get consoleBase(): string {
    return this.api.consoleBase;
  }

  info(): Observable<ServerInfo> {
    return this.http.get<ServerInfo>(this.api.apiRoot + 'server/info');
  }

  /** Alleen naam, configuratie en omschrijving; geen tellers of berichten. */
  adapters(): Observable<AdapterChoice[]> {
    return this.http
      .get<Record<string, { configuration?: string; name?: string; description?: string | null }>>(
        this.api.apiRoot + 'adapters',
      )
      .pipe(
        map((adapters) =>
          Object.entries(adapters ?? {})
            .map(([key, adapter]) => ({
              configuration: adapter.configuration ?? '',
              name: adapter.name ?? key,
              description: adapter.description ?? '',
            }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        ),
      );
  }

  serviceListeners(): Observable<string[]> {
    return this.http
      .get<{ services?: string[] }>(this.api.apiRoot + 'test-servicelistener')
      .pipe(map((data) => [...(data.services ?? [])].sort((a, b) => a.localeCompare(b))));
  }

  runPipeline(form: FormData): Observable<RunResult> {
    return this.http.post<RunResult>(this.api.apiRoot + 'test-pipeline', form);
  }

  runServiceListener(form: FormData): Observable<RunResult> {
    return this.http.post<RunResult>(this.api.apiRoot + 'test-servicelistener', form);
  }

  /**
   * Globale application constants voor de flags `larva.enabled` en `testtool.echo2.enabled`,
   * zoals de bestaande console ze bij het opstarten leest. `null` als het ophalen niet lukt.
   */
  constants(): Observable<Record<string, string> | null> {
    return this.http
      .get<{
        'Application Constants'?: Record<string, Record<string, string>>;
      }>(this.api.apiRoot + 'environmentvariables')
      .pipe(
        map((data) => {
          const groups = data['Application Constants'] ?? {};
          return groups['Global'] ?? groups['All'] ?? null;
        }),
        catchError(() => of(null)),
      );
  }

  /** HEAD op de servlet, zoals de bestaande console vóór het iframe; geeft de HTTP-status. */
  probe(url: string): Observable<number> {
    return this.http.head(url, { observe: 'response' }).pipe(
      map((response) => response.status),
      catchError((error: HttpErrorResponse) => of(error.status)),
    );
  }
}
