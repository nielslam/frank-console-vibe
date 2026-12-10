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
import { Icon } from './wearefrank/icon';
import { StatusChip } from './wearefrank/status-chip';

/**
 * `/customView/:name`: een weergave uit `customViews.*`. Anders dan 10.3.0 zoekt de console de
 * weergave op naam op, zodat een directe link en een nieuw tabblad werken zonder browserstate.
 * Alleen same-origin paden komen in een iframe; externe URL's en weergaven met target openen als link.
 */
@Component({
  selector: 'app-custom-view',
  imports: [Icon, RouterLink, StatusChip],
  template: `
    <header class="page-header page-header--compact">
      <div>
        <p class="eyebrow">Geavanceerd · Custom view</p>
        <h1>{{ view()?.name ?? name }}</h1>
      </div>
      @if (view(); as current) {
        <div class="header-actions">
          @if (current.internal) {
            <wf-status-chip [tone]="tone(state())">{{ text[state()] }}</wf-status-chip>
          }
          <a class="btn" [href]="url()" target="_blank" rel="noopener"
            ><wf-icon name="external" [size]="16" />Openen in nieuw tabblad<span
              class="visually-hidden"
            >
              (opent een nieuw tabblad)</span
            ></a
          >
        </div>
      }
    </header>
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />Naar Geavanceerd</a>
    </p>
    @if (loading()) {
      <div class="skeleton embed-frame" role="status" aria-label="Weergave laden"></div>
    } @else if (!view()) {
      <section class="empty-state" role="status">
        <span class="empty-state__icon" aria-hidden="true"><wf-icon name="info" /></span>
        <h2>Onbekende weergave</h2>
        <p>
          Deze instantie heeft geen custom view met de naam <strong>{{ name }}</strong>. Custom
          views komen uit <code>customViews.names</code>.
        </p>
      </section>
    } @else if (!view()!.internal) {
      <section class="empty-state" role="status">
        <span class="empty-state__icon" aria-hidden="true"><wf-icon name="external" /></span>
        <h2>Opent buiten de console</h2>
        <p>
          Deze weergave verwijst naar <span class="mono">{{ view()!.url }}</span> en opent in een
          eigen venster, zoals in de bestaande console.
        </p>
      </section>
    } @else if (state() === 'available') {
      <iframe #frame class="embed-frame" [title]="view()!.name + ' (custom view)'"></iframe>
    } @else if (state() !== 'checking') {
      <section class="empty-state" role="status">
        <span class="empty-state__icon" aria-hidden="true"><wf-icon name="info" /></span>
        <h2>{{ text[state()] }}</h2>
        <p>
          De weergave <span class="mono">{{ url() }}</span> reageert niet zoals verwacht.
        </p>
      </section>
    }
  `,
  styleUrls: ['./logging.css', './scheduling.css', './testing.css', './advanced.css'],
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
