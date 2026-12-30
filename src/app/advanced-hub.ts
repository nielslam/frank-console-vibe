import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import {
  ADVANCED_TOOLS,
  AdvancedGroup,
  CustomView,
  GROUP_TITLES,
  customViewUrl,
  customViews,
} from './advanced';
import { AdvancedApi } from './advanced-api';
import { FrankApi } from './frank-api';
import { FfPanel } from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';
import { StatusChip } from './wearefrank/status-chip';

/**
 * `/advanced`: vaste plek voor de specialistische beheertools, gegroepeerd op taak. Tools zonder
 * recht blijven zichtbaar met de reden, zodat duidelijk is dat ze bestaan; de server beslist.
 */
@Component({
  selector: 'app-advanced-hub',
  imports: [FfPanel, Icon, PageHeader, RouterLink, StatusChip],
  template: `
    <wf-page-header
      heading="Advanced"
      context="Specialist management tools of this instance, grouped by task. Also reachable via Ctrl/Cmd+K and via links from related screens."
    />

    @for (group of groups; track group.id) {
      <section class="advanced-group" [attr.aria-labelledby]="'advanced-' + group.id">
        <h2 class="section-title" [id]="'advanced-' + group.id">{{ group.title }}</h2>
        <ul class="tool-grid" role="list">
          @for (tool of group.tools; track tool.id) {
            <li
              ff-panel
              padding="md"
              class="tool-card"
              [class.tool-card--off]="!can(tool.permission)"
            >
              <div class="tool-card__head">
                <h3>
                  <a
                    [routerLink]="tool.path"
                    [attr.aria-describedby]="'adv-' + tool.id + '-state'"
                    >{{ tool.title }}</a
                  >
                </h3>
                <span [id]="'adv-' + tool.id + '-state'">
                  @if (!can(tool.permission)) {
                    <wf-status-chip tone="warn">No access for your role</wf-status-chip>
                  } @else if (tool.mutates) {
                    <wf-status-chip tone="info">Changes after confirmation</wf-status-chip>
                  }
                </span>
              </div>
              <p>{{ tool.summary }}</p>
              @if (tool.legacy.toLowerCase() !== tool.title.toLowerCase()) {
                <p class="hint">Formerly: {{ tool.legacy }}</p>
              }
            </li>
          }
          @if (group.id === 'diagnostics') {
            @for (view of views(); track view.id) {
              <li ff-panel padding="md" class="tool-card">
                <div class="tool-card__head">
                  <h3>
                    @if (view.internal) {
                      <a [routerLink]="['/customView', view.name]">{{ view.name }}</a>
                    } @else {
                      <a [href]="view.url" [attr.target]="view.target ?? '_blank'" rel="noopener"
                        >{{ view.name
                        }}<span class="visually-hidden"> (opens outside the console)</span></a
                      >
                    }
                  </h3>
                  <wf-status-chip tone="neutral">Custom view</wf-status-chip>
                </div>
                <p>
                  @if (view.internal) {
                    Embedded via <span class="mono">{{ url(view) }}</span>
                  } @else {
                    <wf-icon name="external" [size]="14" /> Opens
                    <span class="mono">{{ view.url }}</span>
                  }
                </p>
                <p class="hint">Configured with customViews.{{ view.id }}</p>
              </li>
            }
          }
        </ul>
      </section>
    }

    <section class="advanced-group" aria-labelledby="advanced-help">
      <h2 class="section-title" id="advanced-help">Resources</h2>
      <ul class="tool-grid" role="list">
        @for (link of helpLinks; track link.title) {
          <li ff-panel padding="md" class="tool-card">
            <div class="tool-card__head">
              <h3>
                <a [href]="link.href" target="_blank" rel="noopener noreferrer"
                  >{{ link.title }}<span class="visually-hidden"> (opens in a new tab)</span></a
                >
              </h3>
              <wf-icon name="external" [size]="14" />
            </div>
            <p>{{ link.summary }}</p>
          </li>
        }
      </ul>
    </section>
  `,
  styleUrl: './advanced.css',
})
export class AdvancedHub implements OnInit {
  /**
   * Zijbalklinks van de bestaande console (10.3.0). Report a Bug stuurt upstream de
   * servergegevens mee in de URL; hier niet, zodat er niets ongevraagd naar GitHub gaat.
   */
  readonly helpLinks = [
    {
      title: 'Frank!Manual',
      href: 'https://frank-manual.readthedocs.io/',
      legacy: 'Frank!Manual',
      summary: 'Manual for developers and operators.',
    },
    {
      title: 'Frank!Doc',
      href: '../frankdoc',
      legacy: 'Frank!Doc',
      summary: 'Reference of all Frank! configuration elements of this version.',
    },
    {
      title: 'Give Feedback',
      href: 'https://github.com/frankframework/frankframework/discussions',
      legacy: 'Give Feedback',
      summary: 'Discussions about the Frank!Framework on GitHub.',
    },
    {
      title: 'Report a Bug',
      href: 'https://github.com/frankframework/frankframework/issues/new?template=1-bug.yml',
      legacy: 'Report a Bug',
      summary: 'New issue on GitHub. Mention the version from Version Information yourself.',
    },
    {
      title: 'GitHub',
      href: 'https://github.com/frankframework/frankframework',
      legacy: 'GitHub',
      summary: 'Source code and releases of the Frank!Framework.',
    },
  ];

  private readonly api = inject(AdvancedApi);
  private readonly frank = inject(FrankApi);
  private readonly destroy = inject(DestroyRef);

  readonly views = signal<CustomView[]>([]);
  readonly groups = (Object.keys(GROUP_TITLES) as AdvancedGroup[]).map((id) => ({
    id,
    title: GROUP_TITLES[id],
    tools: ADVANCED_TOOLS.filter((tool) => tool.group === id),
  }));
  private readonly permissions = computed(() => this.frank.permissions());

  can(permission: string): boolean {
    return this.permissions().has(permission);
  }

  url(view: CustomView): string {
    return customViewUrl(this.api.consoleBase, view.url);
  }

  ngOnInit(): void {
    this.api
      .constants()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe((constants) => this.views.set(customViews(constants)));
  }
}
