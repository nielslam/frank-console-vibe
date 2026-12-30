import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';
import { FrankApi } from './frank-api';
import {
  JobDetail,
  MonitorTrigger,
  Monitor,
  MonitorEvents,
  MonitorsResponse,
  Schedules,
  TriggerResponse,
} from './scheduling';

export interface ServerContext {
  /** IANA-zone van de JVM (`server/info` → `serverTimezone`); cron draait in deze zone. */
  timezone?: string;
  /** `loadDatabaseSchedules.active`: de bestaande console toont dan “Add new schedule”. */
  databaseSchedules?: boolean;
}

export interface AdapterOption {
  configuration: string;
  name: string;
  /** Alleen listeners van het type JavaListener; de scheduler roept die rechtstreeks aan. */
  listeners: string[];
}

const enc = encodeURIComponent;

/** Contracten van Frank 10.3.0: `Scheduler`- en `Monitors`-controllers. */
@Injectable({ providedIn: 'root' })
export class SchedulingApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(FrankApi);

  private job(group: string, name: string): string {
    return `${this.api.apiRoot}schedules/${enc(group)}/jobs/${enc(name)}`;
  }

  private monitors(configuration: string): string {
    return `${this.api.apiRoot}configurations/${enc(configuration)}/monitors`;
  }

  private monitor(configuration: string, monitor: string): string {
    return `${this.monitors(configuration)}/${enc(monitor)}`;
  }

  /** Tijdzone en databaseflag. Velden ontbreken als de rol ze niet mag lezen. */
  context(): Observable<ServerContext> {
    const timezone = this.http
      .get<{ serverTimezone?: string }>(this.api.apiRoot + 'server/info')
      .pipe(
        map((info) => info.serverTimezone),
        catchError(() => of(undefined)),
      );
    // De databaseflag staat in Application Constants; alleen die ene sleutel wordt overgenomen.
    const databaseSchedules = this.api.permissions().has('getEnvironmentVariables')
      ? this.http
          .get<Record<string, Record<string, Record<string, string>>>>(
            this.api.apiRoot + 'environmentvariables',
          )
          .pipe(
            map(
              (data) =>
                data?.['Application Constants']?.['Global']?.['loadDatabaseSchedules.active'] ===
                'true',
            ),
            catchError(() => of(undefined)),
          )
      : of(undefined);
    return forkJoin({ timezone, databaseSchedules });
  }

  schedules(): Observable<Schedules> {
    return this.http.get<Schedules>(this.api.apiRoot + 'schedules');
  }

  jobDetail(group: string, name: string): Observable<JobDetail> {
    return this.http.get<JobDetail>(this.job(group, name));
  }

  /** `PUT /schedules` met `start` of `pause` (recht `updateScheduler`). */
  schedulerAction(action: 'start' | 'pause'): Observable<unknown> {
    return this.http.put(this.api.apiRoot + 'schedules', { action });
  }

  /** `PUT J` JSON met `pause`, `resume` of `trigger` (discoverynaam `trigger`). */
  jobAction(
    group: string,
    name: string,
    action: 'pause' | 'resume' | 'trigger',
  ): Observable<unknown> {
    return this.http.put(this.job(group, name), { action });
  }

  createJob(data: FormData): Observable<unknown> {
    return this.http.post(this.api.apiRoot + 'schedules', data);
  }

  updateJob(group: string, name: string, data: FormData): Observable<unknown> {
    return this.http.put(this.job(group, name), data);
  }

  deleteJob(group: string, name: string): Observable<unknown> {
    return this.http.delete(this.job(group, name));
  }

  /** Adapters met een JavaListener, zoals `withJavaListener` in de bestaande console. */
  adapterOptions(): Observable<AdapterOption[]> {
    return this.http
      .get<
        Record<
          string,
          {
            configuration?: string;
            name?: string;
            receivers?: Array<{ listener?: { name?: string; class?: string } }>;
          }
        >
      >(this.api.apiRoot + 'adapters', { params: { expanded: 'receivers' } })
      .pipe(
        map((adapters) =>
          Object.entries(adapters ?? {})
            .map(([key, adapter]) => ({
              configuration: adapter.configuration ?? '',
              name: adapter.name ?? key,
              listeners: (adapter.receivers ?? [])
                .filter((receiver) => receiver.listener?.class?.startsWith('JavaListener'))
                .map((receiver) => receiver.listener?.name ?? '')
                .filter(Boolean),
            }))
            .filter((adapter) => adapter.listeners.length > 0),
        ),
      );
  }

  configurations(): Observable<string[]> {
    return this.http
      .get<Array<{ name: string }>>(this.api.apiRoot + 'server/configurations')
      .pipe(map((list) => list.map((item) => item.name)));
  }

  monitorList(configuration: string): Observable<MonitorsResponse> {
    return this.http.get<MonitorsResponse>(this.monitors(configuration));
  }

  /** Adres voor de XML-export in een nieuw tabblad (`?xml=true`). */
  monitorXmlUrl(configuration: string, monitor?: string): string {
    return (
      (monitor ? this.monitor(configuration, monitor) : this.monitors(configuration)) + '?xml=true'
    );
  }

  addMonitor(configuration: string, name: string): Observable<unknown> {
    return this.http.post(this.monitors(configuration), { name });
  }

  /** Wijzigen (`edit`) of alarmstatus (`raise`/`clear`); Frank leest `action` als status. */
  updateMonitor(
    configuration: string,
    monitor: string,
    body: {
      action: 'edit' | 'raise' | 'clear';
      name?: string;
      type?: string;
      destinations?: string[];
    },
  ): Observable<unknown> {
    return this.http.put(this.monitor(configuration, monitor), body);
  }

  deleteMonitor(configuration: string, monitor: string): Observable<unknown> {
    return this.http.delete(this.monitor(configuration, monitor));
  }

  /** Nieuwe trigger: `GET M/{monitor}/triggers` levert events en ernsten (recht `getTriggers`). */
  triggerOptions(configuration: string, monitor: string): Observable<TriggerResponse> {
    return this.http
      .get<Monitor & { events: MonitorEvents; severities: string[] }>(
        `${this.monitor(configuration, monitor)}/triggers`,
      )
      .pipe(map((data) => ({ events: data.events ?? {}, severities: data.severities ?? [] })));
  }

  trigger(configuration: string, monitor: string, id: number): Observable<TriggerResponse> {
    return this.http.get<TriggerResponse>(`${this.monitor(configuration, monitor)}/triggers/${id}`);
  }

  addTrigger(
    configuration: string,
    monitor: string,
    body: Record<string, unknown>,
  ): Observable<unknown> {
    return this.http.post(`${this.monitor(configuration, monitor)}/triggers`, body);
  }

  updateTrigger(
    configuration: string,
    monitor: string,
    id: number,
    body: Record<string, unknown>,
  ): Observable<unknown> {
    return this.http.put(`${this.monitor(configuration, monitor)}/triggers/${id}`, body);
  }

  deleteTrigger(
    configuration: string,
    monitor: string,
    trigger: MonitorTrigger,
  ): Observable<unknown> {
    return this.http.delete(`${this.monitor(configuration, monitor)}/triggers/${trigger.id}`);
  }
}
