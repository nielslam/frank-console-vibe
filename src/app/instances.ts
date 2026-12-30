import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject } from '@angular/core';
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
import { Icon } from './wearefrank/icon';
import { StatusChip } from './wearefrank/status-chip';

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
  imports: [DatePipe, DecimalPipe, Icon, RouterLink, StatusChip],
  template: `
    <header class="page-header">
      <h1>Instances</h1>
      <p class="page-lead">
        Every Frank!Framework instance this console manages. Data is fetched per instance, one after
        the other, and refreshed every 30 seconds.
      </p>
      <div class="actions">
        <button type="button" class="btn" (click)="refresh()" [disabled]="busy()">
          <wf-icon name="refresh" [size]="16" />Refresh
        </button>
      </div>
    </header>

    @if (!cluster.active()) {
      <section class="empty-state">
        <span class="empty-state__icon" aria-hidden="true"><wf-icon name="empty" /></span>
        <h2>Single instance</h2>
        <p>This console shows one Frank!Framework instance; there is no cluster to compare.</p>
      </section>
    } @else {
      @if (partial()) {
        <p class="banner banner--warn" role="status">
          <span class="banner__icon" aria-hidden="true">▲</span>
          <span
            >Partial data: {{ partial() }} did not answer. Totals only include instances that
            answered.</span
          >
        </p>
      }
      <section aria-labelledby="instances-cards" class="instances">
        <h2 id="instances-cards" class="visually-hidden">Instances</h2>
        @for (snapshot of snapshots(); track snapshot.member.id) {
          <article
            class="panel instance-card"
            [class.instance-card--selected]="snapshot.member.id === cluster.selectedId()"
            [attr.aria-label]="'Instance ' + cluster.label(snapshot.member)"
            data-testid="instance-card"
          >
            <header>
              <h3>{{ cluster.label(snapshot.member) }}</h3>
              <wf-status-chip [tone]="tone(snapshot.reach)">{{
                reachText(snapshot.reach)
              }}</wf-status-chip>
            </header>
            <dl>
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
              <dt>Adapters</dt>
              <dd>
                @if (snapshot.reach === 'ok') {
                  {{ inError(snapshot) }} in error / {{ snapshot.adapters.length }} total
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
                class="btn btn--primary"
                routerLink="/status"
                [queryParams]="{ member: cluster.key(snapshot.member) }"
                >Open Adapter Status</a
              >
              @if (snapshot.reach === 'timeout' || snapshot.reach === 'error') {
                <button type="button" class="btn" (click)="refresh()">Try again</button>
              }
            </div>
          </article>
        }
      </section>

      <section aria-labelledby="matrix-title" class="panel matrix-card">
        <h2 id="matrix-title">Configurations per instance</h2>
        @if (rows().length) {
          <div class="matrix-scroll">
            <table class="matrix">
              <thead>
                <tr>
                  <th scope="col">Configuration</th>
                  @for (snapshot of snapshots(); track snapshot.member.id) {
                    <th scope="col">
                      {{ cluster.label(snapshot.member) }}
                      <span class="matrix-sub">{{ host(snapshot.member) }}</span>
                    </th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of rows(); track row.configuration) {
                  <tr>
                    <th scope="row">{{ row.configuration }}</th>
                    @for (cell of row.cells; track cell.memberId; let i = $index) {
                      <td [class]="'cell cell--' + cell.state">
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
                          <span class="cell-meta"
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
      </section>
    }
  `,
  styles: `
    .instances {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 20rem), 1fr));
      gap: 16px;
      margin-bottom: 24px;
    }
    .instance-card header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 8px;
    }
    .instance-card h3 {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .instance-card--selected {
      outline: 2px solid var(--color-accent);
    }
    .instance-card dl {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      gap: 4px 12px;
      font-size: 0.8125rem;
    }
    .instance-card dt {
      color: var(--color-muted);
    }
    .instance-card dd {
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
      border-collapse: collapse;
      width: 100%;
      font-size: 0.8125rem;
    }
    .matrix th,
    .matrix td {
      text-align: left;
      vertical-align: top;
      padding: 8px 12px;
      border-bottom: 1px solid var(--color-border);
    }
    .matrix-sub,
    .cell-meta {
      display: block;
      color: var(--color-muted);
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
      background: var(--color-muted);
    }
    .cell--ok .dot {
      background: var(--color-success, #2e7d32);
    }
    .cell--warn .dot {
      background: var(--color-warning, #b26a00);
    }
    .cell--error .dot,
    .cell--stopped .dot {
      background: var(--color-danger, #c62828);
    }
    .cell--unknown,
    .cell--missing {
      color: var(--color-muted);
    }
  `,
})
export class Instances implements OnInit, OnDestroy {
  protected readonly cluster = inject(ClusterService);
  private readonly aggregator = inject(Aggregator);
  private timer?: ReturnType<typeof setInterval>;
  readonly busy = this.aggregator.busy;
  readonly snapshots = this.aggregator.snapshots;
  readonly rows = computed(() => buildMatrix(this.snapshots()));
  readonly partial = computed(() =>
    this.aggregator
      .missing()
      .map((s) => this.cluster.label(s.member))
      .join(', '),
  );

  ngOnInit(): void {
    // Verse data van Adapter Status (zelfde aggregator) wordt hergebruikt.
    void this.aggregator.refresh(POLL_INTERVAL / 2);
    this.timer = setInterval(() => void this.aggregator.refresh(), POLL_INTERVAL);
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
