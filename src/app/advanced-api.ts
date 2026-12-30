import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import {
  BrowseInput,
  BrowseResult,
  EndpointLink,
  InlineOverview,
  JdbcOptions,
  QueryInput,
  SecurityData,
  SummaryRow,
  WebservicesData,
  connectionFactories,
} from './advanced';
import { FrankApi, ServerInfo } from './frank-api';

/** Console-API van Frank 10.3.0 voor de specialistische tools onder Geavanceerd. */
@Injectable({ providedIn: 'root' })
export class AdvancedApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(FrankApi);

  get apiRoot(): string {
    return this.api.apiRoot;
  }

  get consoleBase(): string {
    return this.api.consoleBase;
  }

  info(): Observable<ServerInfo & Record<string, unknown>> {
    return this.http.get<ServerInfo & Record<string, unknown>>(this.apiRoot + 'server/info');
  }

  jdbc(): Observable<JdbcOptions> {
    return this.http.get<Partial<JdbcOptions>>(this.apiRoot + 'jdbc').pipe(
      map((data) => ({
        datasources: data.datasources ?? [],
        queryTypes: data.queryTypes ?? ['AUTO', 'SELECT', 'OTHER'],
        resultTypes: data.resultTypes ?? ['csv', 'xml', 'json'],
      })),
    );
  }

  /** De bestaande console leest het antwoord als tekst; het formaat volgt `resultType`. */
  query(input: QueryInput): Observable<string> {
    return this.http.post(this.apiRoot + 'jdbc/query', input, { responseType: 'text' });
  }

  browse(input: BrowseInput): Observable<BrowseResult> {
    return this.http.post<BrowseResult>(this.apiRoot + 'jdbc/browse', {
      ...input,
      table: input.table.trim(),
    });
  }

  summary(datasource: string): Observable<SummaryRow[]> {
    return this.http
      .post<{ result?: SummaryRow[] }>(this.apiRoot + 'jdbc/summary', { datasource })
      .pipe(map((data) => data.result ?? []));
  }

  /** Configuraties met een jdbcMigrator, zoals de keuzelijst van Liquibase Script. */
  migratorConfigurations(): Observable<string[]> {
    return this.http
      .get<Array<{ name: string; jdbcMigrator?: boolean }>>(this.apiRoot + 'server/configurations')
      .pipe(map((list) => list.filter((item) => item.jdbcMigrator).map((item) => item.name)));
  }

  liquibaseDownloadUrl(configuration?: string): string {
    return (
      this.apiRoot +
      'jdbc/liquibase' +
      (configuration ? '?configuration=' + encodeURIComponent(configuration) : '')
    );
  }

  generateSql(configuration: string, file: File): Observable<string> {
    const form = new FormData();
    form.append('configuration', configuration);
    form.append('file', file, file.name);
    return this.http
      .post<{ result?: string }>(this.apiRoot + 'jdbc/liquibase', form)
      .pipe(map((data) => data.result ?? ''));
  }

  connectionFactories(): Observable<string[]> {
    return this.http
      .get<{ connectionFactories?: string[] }>(this.apiRoot + 'jms')
      .pipe(map(connectionFactories));
  }

  browseQueue(body: {
    connectionFactory: string;
    destination: string;
    type: string;
    rowNumbersOnly: boolean;
    payload: boolean;
    lookupDestination: boolean;
  }): Observable<{ numberOfMessages?: number; messages?: Array<Record<string, string>> }> {
    return this.http.post<{
      numberOfMessages?: number;
      messages?: Array<Record<string, string>>;
    }>(this.apiRoot + 'jms/browse', body);
  }

  sendJms(form: FormData): Observable<unknown> {
    return this.http.post(this.apiRoot + 'jms/message', form);
  }

  inlineStores(): Observable<InlineOverview> {
    return this.http.get<InlineOverview>(this.apiRoot + 'inlinestores/overview');
  }

  webservices(): Observable<WebservicesData> {
    return this.http.get<WebservicesData>(this.apiRoot + 'webservices');
  }

  securityItems(): Observable<SecurityData> {
    return this.http.get<SecurityData>(this.apiRoot + 'securityitems');
  }

  endpoints(): Observable<EndpointLink[]> {
    return this.http
      .get<{ links?: EndpointLink[] }>(this.apiRoot, { params: { allowedRoles: true } })
      .pipe(map((data) => data.links ?? []));
  }

  /** Globale application constants (custom views, standaarddatasource). `null` bij een fout. */
  constants(): Observable<Record<string, string> | null> {
    return this.http
      .get<{
        'Application Constants'?: Record<string, Record<string, string>>;
      }>(this.apiRoot + 'environmentvariables')
      .pipe(
        map((data) => {
          const groups = data['Application Constants'] ?? {};
          return groups['Global'] ?? groups['All'] ?? null;
        }),
        catchError(() => of(null)),
      );
  }
}
