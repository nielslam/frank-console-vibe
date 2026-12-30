import { HttpClient, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ConfigurationInfo, ConfigurationVersion, versionPath } from './configurations';
import { FrankApi } from './frank-api';
import { downloadName } from './message-store';

export interface UploadForm {
  datasource: string;
  multipleConfigs: boolean;
  activate: boolean;
  autoReload: boolean;
  file: File;
}

/** Contracten van Frank 10.3.0 (`Configurations`- en `ServerStatistics`-controllers). */
@Injectable({ providedIn: 'root' })
export class ConfigurationsApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(FrankApi);

  list(): Observable<ConfigurationInfo[]> {
    return this.http.get<ConfigurationInfo[]>(this.api.apiRoot + 'server/configurations');
  }

  versions(name: string): Observable<ConfigurationVersion[]> {
    return this.http.get<ConfigurationVersion[]>(
      this.api.apiRoot + versionPath(name) + '/versions',
    );
  }

  /** XML van één configuratie, of van alle als `name` leeg is. */
  xml(name: string, loaded: boolean): Observable<string> {
    const path = name ? versionPath(name) : 'configurations';
    return this.http.get(this.api.apiRoot + path, {
      responseType: 'text',
      params: loaded ? { loadedConfiguration: true } : {},
    });
  }

  datasources(): Observable<string[]> {
    return this.http
      .get<{ datasources?: string[] }>(this.api.apiRoot + 'jdbc')
      .pipe(map((data) => data.datasources ?? []));
  }

  upload(form: UploadForm): Observable<unknown> {
    // Frank 10.3.0 vereist alle vier de velden; ontbreekt er één, dan volgt 400.
    const data = new FormData();
    data.set('datasource', form.datasource);
    data.set('multiple_configs', String(form.multipleConfigs));
    data.set('activate_config', String(form.activate));
    data.set('automatic_reload', String(form.autoReload));
    data.set('file', form.file, form.file.name);
    return this.http.post(this.api.apiRoot + 'configurations', data);
  }

  reload(name: string): Observable<unknown> {
    return this.http.put(this.api.apiRoot + versionPath(name), { action: 'reload' });
  }

  /** Laadt (of herlaadt) een configuratie die nog niet draait, zoals een net geüploade databaseconfiguratie. */
  load(name: string): Observable<unknown> {
    return this.http.put(this.api.apiRoot + 'configurations', {
      action: 'reload',
      configurations: [name],
    });
  }

  fullReload(): Observable<unknown> {
    return this.http.put(this.api.apiRoot + 'configurations', { action: 'fullreload' });
  }

  activate(name: string, version: string): Observable<unknown> {
    return this.http.put(this.api.apiRoot + versionPath(name, version), { activate: true });
  }

  autoReload(name: string, version: string, enabled: boolean): Observable<unknown> {
    return this.http.put(this.api.apiRoot + versionPath(name, version), { autoreload: enabled });
  }

  remove(name: string, version: string): Observable<unknown> {
    return this.http.delete(this.api.apiRoot + versionPath(name, version));
  }

  /** Ruwe bytes van één versie, voor downloaden of vergelijken. */
  versionArchive(name: string, version: string): Observable<HttpResponse<Blob>> {
    return this.http.get(this.api.apiRoot + versionPath(name, version) + '/download', {
      observe: 'response',
      responseType: 'blob',
    });
  }

  downloadVersion(name: string, version: string): Observable<void> {
    return this.versionArchive(name, version).pipe(
      map((response) => save(response, `${name}-${version}.zip`)),
    );
  }

  downloadActive(): Observable<void> {
    return this.http
      .get(this.api.apiRoot + 'server/configurations/download', {
        observe: 'response',
        responseType: 'blob',
      })
      .pipe(map((response) => save(response, 'active-configurations.zip')));
  }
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
