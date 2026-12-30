import { SettingsService } from './settings/settings.service';
import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Aggregator } from './aggregator';
import {
  REACH_TEXT,
  CellState,
  ClusterMember,
  ClusterService,
  MemberSnapshot,
  POLL_INTERVAL,
  buildMatrix,
  memberHost,
  runningSince,
} from './cluster';
import {
  FfButton,
  FfCard,
  FfEmptyState,
  FfPageBanner,
  FfTable,
  FfTableCell,
  FfTableHeaderCell,
  FfTableHeaderRow,
  FfTableRow,
} from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { StatusChip } from './wearefrank/status-chip';
import { CellTemplate, DataTable, DetailTemplate, TableColumn } from './wearefrank/data-table';
import { PageHeader } from './wearefrank/page-header';
import { AdvancedOnly } from './wearefrank/view-only';

const CELL_TEXT: Record<CellState, string> = {
  ok: 'Running',
  warn: 'Running with errors',
  error: 'Error',
  stopped: 'Stopped',
  missing: 'Not deployed',
  unknown: 'No data',
};

/** Overzicht van alle Frank!Framework-instanties achter deze console (A7). */
@Component({
  selector: 'app-instances',
  imports: [
    AdvancedOnly,
    CellTemplate,
    DataTable,
    DatePipe,
    DecimalPipe,
    DetailTemplate,
    FfButton,
    FfCard,
    FfEmptyState,
    FfPageBanner,
    FfTable,
    FfTableCell,
    FfTableHeaderCell,
    FfTableHeaderRow,
    FfTableRow,
    Icon,
    PageHeader,
    RouterLink,
    StatusChip,
  ],
  template: `
    <wf-page-header
      heading="Instances"
      [context]="
        cluster.active()
          ? snapshots().length + ' instances · refreshed every ' + interval() + ' seconds'
          : 'Single instance'
      "
    >
      <button primary ff-button variant="secondary" (click)="refresh()" [disabled]="busy()">
        <wf-icon name="refresh" [size]="16" />Refresh
      </button>
    </wf-page-header>

    @if (!cluster.active()) {
      <ff-empty-state
        [level]="2"
        title="Single instance"
        description="This console shows one Frank!Framework instance; there is no cluster to compare."
      />
    } @else {
      @if (partial()) {
        <ff-page-banner
          class="partial"
          status="warning"
          [title]="'Partial data: ' + partial() + ' did not answer.'"
        >
          Totals only include instances that answered.
        </ff-page-banner>
      }
      <section aria-labelledby="instances-title" class="instances">
        <h2 id="instances-title" class="visually-hidden">Instances</h2>
        <wf-data-table
          caption="Instances"
          [rows]="snapshots()"
          [columns]="columns"
          [rowKey]="key"
          [detailHeading]="label"
          [(selected)]="chosen"
          emptyText="No instances found."
        >
          <ng-template wfCell="status" let-row>
            <wf-status-chip [tone]="tone(row.reach)">{{ reachText(row.reach) }}</wf-status-chip>
          </ng-template>
          <ng-template wfDetail let-snapshot>
            <dl class="facts" data-testid="instance-detail">
              <dt>Name</dt>
              <dd>{{ snapshot.member.name }}</dd>
              <dt>Host</dt>
              <dd class="mono">{{ snapshot.member.attributes?.name || host(snapshot.member) }}</dd>
              <dt>Address</dt>
              <dd class="mono">{{ snapshot.member.address }}</dd>
              <dt>Version</dt>
              <dd>{{ snapshot.member.attributes?.version || '–' }}</dd>
              <dt>Running since</dt>
              <dd>
                @if (since(snapshot); as time) {
                  {{ time | date: 'd MMM HH:mm' }}
                } @else {
                  –
                }
              </dd>
              <dt>Last fetched</dt>
              <dd>
                @if (snapshot.fetchedAt) {
                  {{ snapshot.fetchedAt | date: 'HH:mm:ss' }}
                } @else {
                  never
                }
              </dd>
            </dl>
            <div class="actions">
              <a
                ff-button
                size="sm"
                routerLink="/status"
                [queryParams]="{ member: cluster.key(snapshot.member) }"
                >Open Adapter Status</a
              >
              @if (snapshot.reach === 'timeout' || snapshot.reach === 'error') {
                <button ff-button variant="secondary" size="sm" (click)="refresh()">
                  Try again
                </button>
              }
            </div>
          </ng-template>
        </wf-data-table>
      </section>

      <ff-card title="Configurations per instance" [level]="2" [flush]="!!rows().length">
        @if (rows().length) {
          <div class="matrix-scroll">
            <table ff-table class="matrix">
              <thead>
                <tr ff-header-row>
                  <th ff-header-cell scope="col">Configuration</th>
                  @for (snapshot of snapshots(); track snapshot.member.id) {
                    <th ff-header-cell scope="col">
                      {{ cluster.label(snapshot.member) }}
                      <span *wfAdvancedOnly class="matrix-sub">{{ host(snapshot.member) }}</span>
                    </th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of rows(); track row.configuration) {
                  <tr ff-row>
                    <th scope="row">{{ row.configuration }}</th>
                    @for (cell of row.cells; track cell.memberId; let i = $index) {
                      <td ff-cell class="cell" [attr.data-state]="cell.state">
                        @if (cell.state === 'unknown' || cell.state === 'missing') {
                          <span class="cell-state">{{ cellText(cell.state) }}</span>
                        } @else {
                          <a
                            routerLink="/status"
                            [queryParams]="{
                              configuration: row.configuration,
                              member: cluster.key(snapshots()[i].member),
                            }"
                            [attr.aria-label]="
                              row.configuration +
                              ' on ' +
                              cluster.label(snapshots()[i].member) +
                              ': ' +
                              cellText(cell.state)
                            "
                          >
                            <span class="dot" aria-hidden="true"></span>
                            <span class="cell-state">{{ cellText(cell.state) }}</span>
                          </a>
                          <span *wfAdvancedOnly class="cell-meta"
                            >{{ cell.adaptersInError }}/{{ cell.adapters }} adapters in error ·
                            {{ cell.processed | number }} processed · {{ cell.inError | number }} in
                            error</span
                          >
                        }
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else if (busy()) {
          <p role="status">Loading configurations…</p>
        } @else {
          <p>No instance returned configurations.</p>
        }
      </ff-card>
    }
  `,
  styles: `
    .instances {
      margin-bottom: var(--ff-gap-section);
    }
    .facts {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      gap: 4px 12px;
      font-size: 0.8125rem;
    }
    .facts dt {
      color: var(--ff-color-text-secondary);
    }
    .facts dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .mono {
      font-family: var(--font-mono);
      font-size: 0.75rem;
    }
    .matrix-scroll {
      overflow-x: auto;
    }
    .matrix {
      font-size: 0.8125rem;
    }
    .matrix .cell {
      padding-block: 8px;
      vertical-align: top;
    }
    .matrix-sub,
    .cell-meta {
      display: block;
      color: var(--ff-color-text-secondary);
      font-weight: 400;
      font-size: 0.75rem;
    }
    .cell a {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 600;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--ff-color-text-muted);
    }
    [data-state='ok'] .dot {
      background: var(--ff-color-status-success-solid);
    }
    [data-state='warn'] .dot {
      background: var(--ff-color-status-warning-solid);
    }
    [data-state='error'] .dot,
    [data-state='stopped'] .dot {
      background: var(--ff-color-status-error-solid);
    }
    [data-state='unknown'],
    [data-state='missing'] {
      color: var(--ff-color-text-secondary);
    }
    .partial {
      margin-bottom: 12px;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 12px;
    }
  `,
})
export class Instances implements OnInit, OnDestroy {
  protected readonly cluster = inject(ClusterService);
  private readonly aggregator = inject(Aggregator);
  private readonly settings = inject(SettingsService);
  private timer?: ReturnType<typeof setInterval>;
  readonly busy = this.aggregator.busy;
  readonly snapshots = this.aggregator.snapshots;
  readonly rows = computed(() => buildMatrix(this.snapshots()));
  readonly interval = computed(() => this.settings.value('refresh.interval')());
  readonly chosen = signal<string | null>(null);
  readonly key = (snapshot: MemberSnapshot): string => snapshot.member.id;
  readonly label = (snapshot: MemberSnapshot): string => this.cluster.label(snapshot.member);
  readonly columns: TableColumn<MemberSnapshot>[] = [
    { key: 'name', label: 'Instance', value: (s) => this.cluster.label(s.member) },
    { key: 'status', label: 'Status' },
    { key: 'version', label: 'Version', value: (s) => s.member.attributes?.version },
    {
      key: 'adapters',
      label: 'Adapters in error',
      align: 'end',
      value: (s) => (s.reach === 'ok' ? this.inError(s) + ' / ' + s.adapters.length : undefined),
    },
    {
      key: 'host',
      label: 'Host',
      mono: true,
      advancedOnly: true,
      value: (s) => s.member.attributes?.name || memberHost(s.member),
    },
    {
      key: 'address',
      label: 'Address',
      mono: true,
      advancedOnly: true,
      value: (s) => s.member.address,
    },
    {
      key: 'fetched',
      label: 'Last fetched',
      advancedOnly: true,
      value: (s) => (s.fetchedAt ? new Date(s.fetchedAt).toLocaleTimeString('en-GB') : 'never'),
    },
  ];
  readonly partial = computed(() =>
    this.aggregator
      .missing()
      .map((s) => this.cluster.label(s.member))
      .join(', '),
  );

  ngOnInit(): void {
    // Verse data van Adapter Status (zelfde aggregator) wordt hergebruikt.
    void this.aggregator.refresh(POLL_INTERVAL / 2);
    this.timer = setInterval(
      () => void this.aggregator.refresh(),
      this.settings.value('refresh.interval')() * 1000 || POLL_INTERVAL,
    );
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  refresh(): Promise<void> {
    return this.aggregator.refresh();
  }

  tone(reach: string): 'good' | 'warn' | 'error' | 'neutral' {
    return reach === 'ok'
      ? 'good'
      : reach === 'loading'
        ? 'neutral'
        : reach === 'timeout'
          ? 'warn'
          : 'error';
  }

  reachText(reach: string): string {
    return REACH_TEXT[reach] ?? reach;
  }

  cellText(state: CellState): string {
    return CELL_TEXT[state];
  }

  host(member: ClusterMember): string {
    return memberHost(member);
  }

  since(snapshot: MemberSnapshot): number | undefined {
    return runningSince(snapshot.adapters);
  }

  inError(snapshot: MemberSnapshot): number {
    return snapshot.adapters.filter((a) => a.state !== 'started').length;
  }
}
