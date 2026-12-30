import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, switchMap, timer } from 'rxjs';
import { ConfirmDialog, Confirmation } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { failureText } from './message-store-api';
import { SchedulingApi, ServerContext } from './scheduling-api';
import {
  JOB_STATE_LABELS,
  JobRow,
  SCHEDULER_STATE_LABELS,
  Schedules,
  browserZone,
  filterJobs,
  formatInZone,
  jobRows,
  jobStateTone,
  latestMessage,
  scheduleOf,
  zoneLabel,
  zonesDiffer,
} from './scheduling';
import { MenuItem, ActionMenu } from './wearefrank/action-menu';
import { Icon } from './wearefrank/icon';
import { StatusChip } from './wearefrank/status-chip';

type Pending =
  | { kind: 'scheduler'; action: 'start' | 'pause' }
  | { kind: 'job'; action: 'pause' | 'resume' | 'trigger' | 'delete'; job: JobRow };

const POLL_MS = 5000;

/**
 * `/scheduler` (Scheduler): schedulerstatus en jobs per groep. Filters `q`, `group` en `state`
 * staan in de URL. Pollt elke vijf seconden, net als de bestaande console.
 */
@Component({
  selector: 'app-scheduler',
  imports: [ActionMenu, ConfirmDialog, Icon, RouterLink, StatusChip],
  templateUrl: './scheduler.html',
  styleUrls: ['./logging.css', './scheduling.css'],
})
export class Scheduler implements OnInit {
  private readonly scheduling = inject(SchedulingApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private poll?: Subscription;

  protected readonly stateLabels = JOB_STATE_LABELS;
  protected readonly schedulerLabels = SCHEDULER_STATE_LABELS;
  protected readonly tone = jobStateTone;
  protected readonly scheduleOf = scheduleOf;
  protected readonly latestMessage = latestMessage;

  readonly data = signal<Schedules | null>(null);
  readonly context = signal<ServerContext>({});
  readonly error = signal('');
  readonly notice = signal('');
  readonly busy = signal(false);
  readonly query = signal('');
  readonly group = signal('');
  readonly state = signal('');
  readonly pending = signal<Pending | null>(null);

  readonly rows = computed(() => jobRows(this.data()?.jobs));
  readonly groups = computed(() => [...new Set(this.rows().map((row) => row.group))]);
  readonly states = computed(() => [...new Set(this.rows().map((row) => row.state))].sort());
  readonly visible = computed(() =>
    filterJobs(this.rows(), { q: this.query(), group: this.group(), state: this.state() }),
  );
  readonly zone = computed(() => this.context().timezone);
  readonly zoneText = computed(() =>
    this.zone()
      ? zoneLabel(this.zone())
      : `onbekend; tijden in browsertijd ${zoneLabel(browserZone())}`,
  );
  readonly differs = computed(() => zonesDiffer(this.zone()));
  readonly browserText = zoneLabel(browserZone());
  readonly canAdd = computed(
    () => this.can('createSchedule') && this.context().databaseSchedules === true,
  );

  readonly confirmation = computed<Confirmation | null>(() => {
    const pending = this.pending();
    if (!pending) return null;
    const zone = this.zoneText();
    if (pending.kind === 'scheduler') {
      const scheduler = this.data()?.scheduler;
      const target = [
        { label: 'Scheduler', value: scheduler?.name ?? 'Scheduler' },
        { label: 'Huidige status', value: SCHEDULER_STATE_LABELS[scheduler?.state ?? 'unknown'] },
        { label: 'Tijdzone', value: zone },
      ];
      return pending.action === 'pause'
        ? {
            title: 'Scheduler pauzeren',
            consequence:
              'Frank zet de scheduler in standby. Geen enkele geplande job start zolang de scheduler gepauzeerd is, in alle configuraties.',
            target,
            warning: 'Uitvoeringen die tijdens de pauze vallen worden niet automatisch ingehaald.',
            confirmLabel: 'Pauzeren',
            danger: true,
          }
        : {
            title: 'Scheduler starten',
            consequence: 'Frank start de scheduler. Geplande jobs draaien weer volgens hun schema.',
            target,
            confirmLabel: 'Starten',
          };
    }
    const job = pending.job;
    const next = formatInZone(job.triggers[0]?.nextFireTime, this.zone());
    const target = [
      { label: 'Job', value: job.name },
      { label: 'Groep', value: job.group },
      { label: 'Schema', value: scheduleOf(job) || '—' },
      { label: 'Volgende uitvoering', value: next ? `${next} · ${zone}` : '—' },
    ];
    switch (pending.action) {
      case 'trigger':
        return {
          title: 'Job nu uitvoeren',
          consequence:
            'Frank voert deze job direct één keer uit, los van het schema. Het schema zelf verandert niet.',
          target,
          warning:
            this.data()?.scheduler.state !== 'started'
              ? 'De scheduler is niet gestart; de uitvoering wacht tot de scheduler weer draait.'
              : undefined,
          confirmLabel: 'Nu uitvoeren',
        };
      case 'pause':
        return {
          title: 'Job pauzeren',
          consequence: 'Frank slaat geplande uitvoeringen van deze job over tot je hem hervat.',
          target,
          confirmLabel: 'Pauzeren',
        };
      case 'resume':
        return {
          title: 'Job hervatten',
          consequence: 'Frank plant de job opnieuw in volgens zijn schema en hervat de uitvoering.',
          target,
          confirmLabel: 'Hervatten',
        };
      case 'delete':
        return {
          title: 'Job verwijderen',
          consequence:
            'Frank verwijdert deze databasejob uit de scheduler en uit de tabel IBISSCHEDULES. Dit is niet ongedaan te maken.',
          target,
          confirmLabel: 'Verwijderen',
          danger: true,
        };
    }
  });

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      this.query.set(params.get('q') ?? '');
      this.group.set(params.get('group') ?? '');
      this.state.set(params.get('state') ?? '');
    });
    this.scheduling
      .context()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe((context) => this.context.set(context));
    this.load();
  }

  can(permission: string): boolean {
    return this.frank.permissions().has(permission);
  }

  /** Laadt direct en daarna elke vijf seconden; een fout stopt het pollen tot Vernieuwen. */
  load(): void {
    this.poll?.unsubscribe();
    this.poll = timer(0, POLL_MS)
      .pipe(
        switchMap(() => this.scheduling.schedules()),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe({
        next: (data) => {
          this.data.set(data);
          this.error.set('');
        },
        error: (error: HttpErrorResponse) =>
          this.error.set(failureText(error, 'Scheduler ophalen')),
      });
  }

  time(epoch: number | undefined): string {
    return formatInZone(epoch, this.zone());
  }

  rowActions(job: JobRow): MenuItem[] {
    const actionReason = this.can('trigger') ? undefined : 'Jouw rol mag jobs niet bedienen.';
    const database = job.type === 'DATABASE';
    const items: MenuItem[] = [
      { id: 'trigger', label: 'Nu uitvoeren', icon: 'play', disabledReason: actionReason },
      job.state === 'PAUSED'
        ? { id: 'resume', label: 'Hervatten', icon: 'play', disabledReason: actionReason }
        : { id: 'pause', label: 'Pauzeren', icon: 'pause', disabledReason: actionReason },
    ];
    // Zoals de bestaande console: wijzigen en verwijderen alleen voor databasejobs.
    items.push({
      id: 'edit',
      label: 'Wijzigen',
      icon: 'edit',
      disabledReason: !database
        ? 'Alleen databasejobs zijn te wijzigen; deze job staat in de configuratie.'
        : this.can('updateSchedule')
          ? undefined
          : 'Jouw rol mag jobs niet wijzigen.',
    });
    items.push({
      id: 'delete',
      label: 'Verwijderen',
      icon: 'trash',
      danger: true,
      disabledReason: !database
        ? 'Alleen databasejobs zijn te verwijderen; deze job staat in de configuratie.'
        : this.can('deleteSchedules')
          ? undefined
          : 'Jouw rol mag jobs niet verwijderen.',
    });
    return items;
  }

  onRowAction(job: JobRow, id: string): void {
    if (id === 'edit') {
      void this.router.navigate(['/scheduler/edit', job.group, job.name]);
      return;
    }
    this.pending.set({ kind: 'job', action: id as 'pause' | 'resume' | 'trigger' | 'delete', job });
  }

  askScheduler(action: 'start' | 'pause'): void {
    this.pending.set({ kind: 'scheduler', action });
  }

  confirm(): void {
    const pending = this.pending();
    this.pending.set(null);
    if (!pending) return;
    this.busy.set(true);
    this.notice.set('');
    this.error.set('');
    const done = (message: string) => () => {
      this.busy.set(false);
      this.notice.set(message);
      this.load();
    };
    const failed = (what: string) => (error: HttpErrorResponse) => {
      this.busy.set(false);
      this.error.set(failureText(error, what));
    };
    if (pending.kind === 'scheduler') {
      const verb = pending.action === 'pause' ? 'gepauzeerd' : 'gestart';
      this.scheduling
        .schedulerAction(pending.action)
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe({
          next: done(`Scheduler ${verb}.`),
          error: failed(pending.action === 'pause' ? 'Scheduler pauzeren' : 'Scheduler starten'),
        });
      return;
    }
    const { job, action } = pending;
    const label = `“${job.name}” (${job.group})`;
    const request =
      action === 'delete'
        ? this.scheduling.deleteJob(job.group, job.name)
        : this.scheduling.jobAction(job.group, job.name, action);
    const messages = {
      trigger: [`Job ${label} is gestart.`, 'Job uitvoeren'],
      pause: [`Job ${label} is gepauzeerd.`, 'Job pauzeren'],
      resume: [`Job ${label} is hervat.`, 'Job hervatten'],
      delete: [`Job ${label} is verwijderd.`, 'Job verwijderen'],
    }[action];
    request
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: done(messages[0]), error: failed(messages[1]) });
  }

  set(name: 'q' | 'group' | 'state', value: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [name]: value || null },
      queryParamsHandling: 'merge',
      replaceUrl: name === 'q',
    });
  }

  clear(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: {} });
  }
}
