import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { CustomView as View, customViewUrl, customViews } from './advanced';
import { AdvancedApi } from './advanced-api';
import { AVAILABILITY_TEXT, Availability, availabilityFor, availabilityTone } from './testing';
import { FfButton, FfCode, FfEmptyState, FfSkeleton } from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';
import { StatusChip } from './wearefrank/status-chip';

/**
 * `/customView/:name`: een weergave uit `customViews.*`. Anders dan 10.3.0 zoekt de console de
 * weergave op naam op, zodat een directe link en een nieuw tabblad werken zonder browserstate.
 * Alleen same-origin paden komen in een iframe; externe URL's en weergaven met target openen als link.
 */
@Component({
  selector: 'app-custom-view',
  imports: [FfButton, FfCode, FfEmptyState, FfSkeleton, Icon, PageHeader, RouterLink, StatusChip],
  template: `
    <wf-page-header [heading]="view()?.name ?? name" context="Custom view">
      @if (view()?.internal) {
        <wf-status-chip secondary [tone]="tone(state())">{{ text[state()] }}</wf-status-chip>
      }
      @if (view()) {
        <a primary ff-button variant="secondary" [href]="url()" target="_blank" rel="noopener"
          ><wf-icon name="external" [size]="16" />Open in new tab<span class="visually-hidden">
            (opens a new tab)</span
          ></a
        >
      }
    </wf-page-header>
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />To Advanced</a>
    </p>
    @if (loading()) {
      <div class="loading loading--frame" role="status" aria-label="Loading view" aria-busy="true">
        <ff-skeleton shape="block" />
      </div>
    } @else if (!view()) {
      <ff-empty-state role="status" [level]="2" title="Unknown view">
        <p>
          This instance has no custom view named <strong>{{ name }}</strong>. Custom views come from
          <code ff-code>customViews.names</code>.
        </p>
      </ff-empty-state>
    } @else if (!view()!.internal) {
      <ff-empty-state role="status" [level]="2" title="Opens outside the console">
        <p>
          This view points to <span class="mono">{{ view()!.url }}</span> and opens in its own
          window, as in the existing console.
        </p>
      </ff-empty-state>
    } @else if (state() === 'available') {
      <iframe #frame class="embed-frame" [title]="view()!.name + ' (custom view)'"></iframe>
    } @else if (state() !== 'checking') {
      <ff-empty-state role="status" [level]="2" [title]="text[state()]">
        <p>
          The view <span class="mono">{{ url() }}</span> does not respond as expected.
        </p>
      </ff-empty-state>
    }
  `,
  styleUrl: './advanced.css',
})
export class CustomViewPage implements OnInit {
  private readonly api = inject(AdvancedApi);
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly destroy = inject(DestroyRef);

  readonly name = this.route.snapshot.paramMap.get('name') ?? '';
  readonly view = signal<View | null>(null);
  readonly loading = signal(true);
  readonly state = signal<Availability>('checking');
  readonly text = AVAILABILITY_TEXT;
  readonly tone = availabilityTone;
  readonly url = computed(() => {
    const view = this.view();
    if (!view) return '';
    return view.internal ? customViewUrl(this.api.consoleBase, view.url) : view.url;
  });
  private readonly frame = viewChild<ElementRef<HTMLIFrameElement>>('frame');

  constructor() {
    // Alleen een same-origin pad uit de application constants, nooit invoer uit de URL.
    effect(() => {
      const frame = this.frame()?.nativeElement;
      if (frame && frame.getAttribute('src') !== this.url()) frame.setAttribute('src', this.url());
    });
  }

  ngOnInit(): void {
    this.api
      .constants()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe((constants) => {
        const view = customViews(constants).find((item) => item.name === this.name) ?? null;
        this.view.set(view);
        this.loading.set(false);
        if (view?.internal) this.probe();
      });
  }

  private probe(): void {
    this.http
      .head(this.url(), { observe: 'response' })
      .pipe(
        map((response) => response.status),
        catchError((error: HttpErrorResponse) => of(error.status)),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe((status) => this.state.set(availabilityFor(status)));
  }
}
