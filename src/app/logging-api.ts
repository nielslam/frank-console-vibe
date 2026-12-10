import { HttpClient, HttpEvent, HttpEventType } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, filter, map } from 'rxjs';
import { FrankApi } from './frank-api';
import { Connection, EnvironmentData, LogDefinitions, LogDirectory, LogSettings } from './logging';

export type FileChunk =
  | { kind: 'progress'; text: string; loaded: number; total?: number }
  | { kind: 'done'; text: string; lastModified: string | null };

/** Contracten van Frank 10.3.0: `Logging`, `FileViewer`, `EnvironmentVariables`, `ConnectionOverview`. */
@Injectable({ providedIn: 'root' })
export class LoggingApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(FrankApi);

  directory(directory: string, wildcard: string): Observable<LogDirectory> {
    const params: Record<string, string> = {};
    if (directory) params['directory'] = directory;
    if (wildcard) params['wildcard'] = wildcard;
    return this.http.get<LogDirectory>(this.api.apiRoot + 'logging', { params });
  }

  /**
   * Adres van de bestandsviewer. `accept` volgt de bestaande console: `text/plain` voor
   * pop-out (inline) en `application/octet-stream` voor downloaden (attachment).
   * Zelf coderen: Angular laat `+` ongecodeerd, wat de server als spatie leest.
   */
  fileUrl(path: string, accept: 'text/plain' | 'application/octet-stream'): string {
    return `${this.api.apiRoot}file-viewer?file=${encodeURIComponent(path)}&accept=${encodeURIComponent(accept)}`;
  }

  /** Streamt de inhoud als tekst; tussentijdse delen maken een groot bestand eerder leesbaar. */
  fileText(path: string): Observable<FileChunk> {
    return this.http
      .get(`${this.api.apiRoot}file-viewer?file=${encodeURIComponent(path)}`, {
        headers: { Accept: 'text/plain' },
        responseType: 'text',
        observe: 'events',
        reportProgress: true,
      })
      .pipe(
        filter(
          (event: HttpEvent<string>) =>
            event.type === HttpEventType.DownloadProgress || event.type === HttpEventType.Response,
        ),
        map((event): FileChunk => {
          if (event.type === HttpEventType.DownloadProgress)
            return {
              kind: 'progress',
              text: (event as { partialText?: string }).partialText ?? '',
              loaded: event.loaded,
              total: event.total,
            };
          const response = event as {
            body: string | null;
            headers: { get(name: string): string | null };
          };
          return {
            kind: 'done',
            text: response.body ?? '',
            lastModified: response.headers.get('last-modified'),
          };
        }),
      );
  }

  settings(): Observable<LogSettings> {
    return this.http.get<LogSettings>(this.api.apiRoot + 'server/logging');
  }

  updateSettings(settings: Partial<LogSettings>): Observable<unknown> {
    const { loglevel, logIntermediaryResults, enableDebugger, maxMessageLength } = settings;
    return this.http.put(this.api.apiRoot + 'server/logging', {
      loglevel,
      logIntermediaryResults,
      enableDebugger,
      maxMessageLength,
    });
  }

  definitions(filterPrefix = ''): Observable<LogDefinitions> {
    return this.http.get<LogDefinitions>(this.api.apiRoot + 'server/logging/settings', {
      params: filterPrefix ? { filter: filterPrefix } : {},
    });
  }

  setLoggerLevel(logger: string, level: string): Observable<unknown> {
    return this.http.put(this.api.apiRoot + 'server/logging/settings', { logger, level });
  }

  reconfigure(): Observable<unknown> {
    return this.http.put(this.api.apiRoot + 'server/logging/settings', { reconfigure: true });
  }

  /** Multipart, net als de bestaande console; Frank vereist `logger` en `level`. */
  addLogger(logger: string, level: string): Observable<unknown> {
    const data = new FormData();
    data.set('logger', logger);
    data.set('level', level);
    return this.http.post(this.api.apiRoot + 'server/logging/settings', data);
  }

  environment(): Observable<EnvironmentData> {
    return this.http.get<EnvironmentData>(this.api.apiRoot + 'environmentvariables');
  }

  connections(): Observable<Connection[]> {
    return this.http
      .get<{ data?: Connection[] }>(this.api.apiRoot + 'connections')
      .pipe(map((response) => response.data ?? []));
  }

  /** Alleen configuratie- en adapternamen, om terug te linken naar Status. */
  adapterNames(): Observable<Array<{ configuration: string; name: string }>> {
    return this.http
      .get<Record<string, { configuration?: string; name?: string }>>(this.api.apiRoot + 'adapters')
      .pipe(
        map((adapters) =>
          Object.entries(adapters ?? {}).map(([key, adapter]) => ({
            configuration: adapter.configuration ?? '',
            name: adapter.name ?? key,
          })),
        ),
      );
  }
}
