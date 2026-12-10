import { HttpClient, HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { ParamMap } from '@angular/router';
import { Observable, map } from 'rxjs';
import { FrankApi } from './frank-api';
import {
  StoreField,
  StoreList,
  StoreLocation,
  StoredMessage,
  StoreQuery,
  apiParams,
  downloadName,
  encodeMessageId,
  partialFailures,
  storeApiPath,
} from './message-store';

export function locationFrom(params: ParamMap): StoreLocation | null {
  const source = params.get('storageSource');
  const values = {
    configuration: params.get('configuration') ?? '',
    adapter: params.get('adapter') ?? '',
    sourceName: params.get('storageSourceName') ?? '',
    processState: params.get('processState') ?? '',
  };
  if ((source !== 'receivers' && source !== 'pipes') || Object.values(values).some((v) => !v))
    return null;
  return { ...values, source };
}

/** Frank 10.3.0 meldt een geweigerde opslag soms als 500 met "Access Denied". */
export function isDenied(error: HttpErrorResponse): boolean {
  return (
    error.status === 403 ||
    (error.status === 500 && /access denied/i.test(JSON.stringify(error.error ?? '')))
  );
}

export function failureText(error: HttpErrorResponse, what: string): string {
  if (isDenied(error)) return `Frank heeft ${what.toLowerCase()} geweigerd voor jouw rol.`;
  if (error.status === 404) return `${what} is niet gevonden.`;
  // Frank geeft bij een mislukte actie de reden mee; begrensd tonen, want die kan payload bevatten.
  const body = error.error as { error?: unknown } | string | null;
  const reason =
    typeof body === 'object' && body && typeof body.error === 'string' ? body.error : '';
  const detail = reason ? ': ' + (reason.length > 300 ? reason.slice(0, 299) + '…' : reason) : '';
  return `${what} is mislukt (${error.status || 'netwerkfout'})${detail}`;
}

export interface MutationResult {
  /** Meldingen per mislukt bericht bij een gedeeltelijk geslaagde batch (202). */
  failures: string[];
}

@Injectable({ providedIn: 'root' })
export class MessageStoreApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(FrankApi);

  private base(location: StoreLocation): string {
    return this.api.apiRoot + storeApiPath(location);
  }

  fields(location: StoreLocation): Observable<StoreField[]> {
    return this.http
      .get<{ fields: StoreField[] }>(this.base(location) + '/fields')
      .pipe(map((response) => response.fields ?? []));
  }

  list(location: StoreLocation, query: StoreQuery): Observable<StoreList> {
    return this.http.get<StoreList>(this.base(location), { params: apiParams(query) });
  }

  message(location: StoreLocation, id: string): Observable<StoredMessage> {
    return this.http.get<StoredMessage>(this.base(location) + '/messages/' + encodeMessageId(id));
  }

  /** Haalt het bestand via de sessie op en biedt het als download aan. */
  download(location: StoreLocation, id: string): Observable<void> {
    return this.http
      .get(this.base(location) + '/messages/' + encodeMessageId(id) + '/download', {
        observe: 'response',
        responseType: 'blob',
      })
      .pipe(map((response) => save(response, `msg-${id}.txt`)));
  }

  /** ZIP van de selectie; de API verwacht kommagescheiden Base64-ID's. Muteert niets. */
  downloadZip(location: StoreLocation, ids: string[]): Observable<void> {
    return this.http
      .post(this.base(location) + '/messages/download', form(ids.map(encodeMessageId)), {
        observe: 'response',
        responseType: 'blob',
      })
      .pipe(map((response) => save(response, 'messages.zip')));
  }

  resend(location: StoreLocation, ids: string[]): Observable<MutationResult> {
    // Enkel bericht: Base64 in het pad. Batch: ruwe ID's, zoals 10.3.0 ze verwacht.
    return ids.length === 1
      ? this.mutate(
          this.http.put(this.messagePath(location, ids[0]), null, { observe: 'response' }),
        )
      : this.mutate(this.http.post(this.base(location), form(ids), { observe: 'response' }));
  }

  remove(location: StoreLocation, ids: string[]): Observable<MutationResult> {
    return ids.length === 1
      ? this.mutate(this.http.delete(this.messagePath(location, ids[0]), { observe: 'response' }))
      : this.mutate(
          this.http.delete(this.base(location), { body: form(ids), observe: 'response' }),
        );
  }

  move(location: StoreLocation, ids: string[], target: string): Observable<MutationResult> {
    return this.mutate(
      this.http.post(this.base(location) + '/move/' + encodeURIComponent(target), form(ids), {
        observe: 'response',
      }),
    );
  }

  private messagePath(location: StoreLocation, id: string): string {
    return this.base(location) + '/messages/' + encodeMessageId(id);
  }

  private mutate(request: Observable<HttpResponse<unknown>>): Observable<MutationResult> {
    return request.pipe(
      map((response) => ({
        failures: response.status === 202 ? partialFailures(response.body) : [],
      })),
    );
  }
}

function form(ids: string[]): FormData {
  const data = new FormData();
  data.set('messageIds', ids.join(','));
  return data;
}

function save(response: HttpResponse<Blob>, fallback: string): void {
  const url = URL.createObjectURL(response.body ?? new Blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = downloadName(response.headers.get('content-disposition'), fallback);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
