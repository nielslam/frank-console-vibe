import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  FfButton,
  FfCode,
  FfEmptyState,
  FfPageBanner,
  FfPanel,
  FfSearch,
  FfSelect,
  FfSkeleton,
  FfTable,
  FfTableCell,
  FfTableContainer,
  FfTableHeaderCell,
  FfTableHeaderRow,
  FfTableRow,
  type SelectOption,
} from '@frankframework/ui-angular';
import { Subscription, switchMap, timer } from 'rxjs';
import { ConfirmDialog, Confirmation } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { Impact, jobImpact, schedulerImpact, withStage } from './impact';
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
import { PageHeader } from './wearefrank/page-header';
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
  imports: [
    ActionMenu,
    ConfirmDialog,
    FfButton,
    FfCode,
    FfEmptyState,
    FfPageBanner,
    FfPanel,
    FfSearch,
    FfSelect,
    FfSkeleton,
    FfTable,
    FfTableCell,
    FfTableContainer,
    FfTableHeaderCell,
    FfTableHeaderRow,
    FfTableRow,
    Icon,
    PageHeader,
    RouterLink,
    StatusChip,
  ],
  templateUrl: './scheduler.html',
  styleUrls: ['./scheduling.css'],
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
  readonly groupOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'All groups' },
    ...this.groups().map((group) => ({ value: group, label: group })),
  ]);
  readonly stateOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'All statuses' },
    ...this.states().map((state) => ({ value: state, label: this.stateLabels[state] ?? state })),
  ]);
  readonly visible = computed(() =>
    filterJobs(this.rows(), { q: this.query(), group: this.group(), state: this.state() }),
  );
  readonly zone = computed(() => this.context().timezone);
  readonly zoneText = computed(() =>
    this.zone()
      ? zoneLabel(this.zone())
      : `unknown; times in browser time ${zoneLabel(browserZone())}`,
  );
  readonly differs = computed(() => zonesDiffer(this.zone()));
  readonly browserText = zoneLabel(browserZone());
  readonly canAdd = computed(
    () => this.can('createSchedule') && this.context().databaseSchedules === true,
  );

  /** Impactvoorbeeld: welke runs de actie raakt (uit de jobdata die de pagina pollt). */
  readonly impact = computed<Impact | null>(() => {
    const pending = this.pending();
    if (!pending) return null;
    const format = (time: number) => `${formatInZone(time, this.zone())} · ${this.zoneText()}`;
    const impact =
      pending.kind === 'scheduler'
        ? schedulerImpact({
            action: pending.action,
            jobs: this.rows().map((row) => ({
              name: row.name,
              nextFireTime: row.triggers[0]?.nextFireTime,
            })),
            now: Date.now(),
            format,
          })
        : jobImpact({
            action: pending.action,
            job: { name: pending.job.name, state: pending.job.state },
            nextFireTime: pending.job.triggers[0]?.nextFireTime,
            schedulerStarted: this.data()?.scheduler.state === 'started',
            format,
          });
    return withStage(impact, {
      stage: this.frank.stage(),
      destructive: pending.kind === 'job' && pending.action === 'delete',
      name: pending.kind === 'job' ? pending.job.name : undefined,
    });
  });

  readonly confirmation = computed<Confirmation | null>(() => {
    const confirmation = this.confirmationText();
    return confirmation ? { ...confirmation, impact: this.impact() } : null;
  });

  private readonly confirmationText = computed<Confirmation | null>(() => {
    const pending = this.pending();
    if (!pending) return null;
    const zone = this.zoneText();
    if (pending.kind === 'scheduler') {
      const scheduler = this.data()?.scheduler;
      const target = [
        { label: 'Scheduler', value: scheduler?.name ?? 'Scheduler' },
        { label: 'Current status', value: SCHEDULER_STATE_LABELS[scheduler?.state ?? 'unknown'] },
        { label: 'Time zone', value: zone },
      ];
      return pending.action === 'pause'
        ? {
            title: 'Pause scheduler',
            consequence:
              'Frank puts the scheduler in standby. No scheduled job starts while the scheduler is paused, in any configuration.',
            target,
            warning: 'Runs that fall during the pause are not caught up automatically.',
            confirmLabel: 'Pause',
            danger: true,
          }
        : {
            title: 'Start scheduler',
            consequence:
              'Frank starts the scheduler. Scheduled jobs run again according to their schedule.',
            target,
            confirmLabel: 'Start',
          };
    }
    const job = pending.job;
    const next = formatInZone(job.triggers[0]?.nextFireTime, this.zone());
    const target = [
      { label: 'Job', value: job.name },
      { label: 'Group', value: job.group },
      { label: 'Schedule', value: scheduleOf(job) || '—' },
      { label: 'Next run', value: next ? `${next} · ${zone}` : '—' },
    ];
    switch (pending.action) {
      case 'trigger':
        return {
          title: 'Run job now',
          consequence:
            'Frank runs this job once right away, apart from the schedule. The schedule itself does not change.',
          target,
          warning:
            this.data()?.scheduler.state !== 'started'
              ? 'The scheduler is not started; the run waits until the scheduler runs again.'
              : undefined,
          confirmLabel: 'Run now',
        };
      case 'pause':
        return {
          title: 'Pause job',
          consequence: 'Frank skips scheduled runs of this job until you resume it.',
          target,
          confirmLabel: 'Pause',
        };
      case 'resume':
        return {
          title: 'Resume job',
          consequence:
            'Frank reschedules the job according to its schedule and resumes running it.',
          target,
          confirmLabel: 'Resume',
        };
      case 'delete':
        return {
          title: 'Delete job',
          consequence:
            'Frank deletes this database job from the scheduler and from the IBISSCHEDULES table. This cannot be undone.',
          target,
          confirmLabel: 'Delete',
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
          this.error.set(failureText(error, 'Fetching the scheduler')),
      });
  }

  time(epoch: number | undefined): string {
    return formatInZone(epoch, this.zone());
  }

  rowActions(job: JobRow): MenuItem[] {
    const actionReason = this.can('trigger') ? undefined : 'Your role may not operate jobs.';
    const database = job.type === 'DATABASE';
    const items: MenuItem[] = [
      { id: 'trigger', label: 'Run now', icon: 'play', disabledReason: actionReason },
      job.state === 'PAUSED'
        ? { id: 'resume', label: 'Resume', icon: 'play', disabledReason: actionReason }
        : { id: 'pause', label: 'Pause', icon: 'pause', disabledReason: actionReason },
    ];
    // Zoals de bestaande console: wijzigen en verwijderen alleen voor databasejobs.
    items.push({
      id: 'edit',
      label: 'Edit',
      icon: 'edit',
      disabledReason: !database
        ? 'Only database jobs can be edited; this job is defined in the configuration.'
        : this.can('updateSchedule')
          ? undefined
          : 'Your role may not edit jobs.',
    });
    items.push({
      id: 'delete',
      label: 'Delete',
      icon: 'trash',
      danger: true,
      disabledReason: !database
        ? 'Only database jobs can be deleted; this job is defined in the configuration.'
        : this.can('deleteSchedules')
          ? undefined
          : 'Your role may not delete jobs.',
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
      const verb = pending.action === 'pause' ? 'paused' : 'started';
      this.scheduling
        .schedulerAction(pending.action)
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe({
          next: done(`Scheduler ${verb}.`),
          error: failed(
            pending.action === 'pause' ? 'Pausing the scheduler' : 'Starting the scheduler',
          ),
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
      trigger: [`Job ${label} started.`, 'Running the job'],
      pause: [`Job ${label} paused.`, 'Pausing the job'],
      resume: [`Job ${label} resumed.`, 'Resuming the job'],
      delete: [`Job ${label} deleted.`, 'Deleting the job'],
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
