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
import {
  FfButton,
  FfCode,
  FfEmptyState,
  FfPageBanner,
  FfSkeleton,
} from '@frankframework/ui-angular';
import { forkJoin } from 'rxjs';
import { TestingApi } from './testing-api';
import {
  AVAILABILITY_TEXT,
  Availability,
  ToolId,
  availabilityFor,
  availabilityTone,
  flagEnabled,
  servletUrl,
  toolById,
} from './testing';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';
import { StatusChip } from './wearefrank/status-chip';

/**
 * `/testing/larva`, `/testing/ladybug` en `/testing/ladybug-legacy`: omkadering van de bestaande
 * servlet, zoals de iframe-componenten van de bestaande console. Eerst een HEAD-controle, daarna
 * het iframe (same-origin; de servlets sturen `X-Frame-Options: SAMEORIGIN`) en altijd een pop-out.
 * De servlet houdt eigen authenticatie en rechten; de console voegt niets toe of weg.
 */
@Component({
  selector: 'app-testing-embed',
  imports: [
    FfButton,
    FfCode,
    FfEmptyState,
    FfPageBanner,
    FfSkeleton,
    Icon,
    PageHeader,
    RouterLink,
    StatusChip,
  ],
  templateUrl: './testing-embed.html',
  styleUrls: ['./scheduling.css', './testing.css'],
})
export class TestingEmbed implements OnInit {
  private readonly api = inject(TestingApi);
  private readonly route = inject(ActivatedRoute);
  private readonly destroy = inject(DestroyRef);

  readonly tool = toolById((this.route.snapshot.data['tool'] as ToolId) ?? 'ladybug');
  readonly state = signal<Availability>('checking');
  readonly instance = signal('');
  readonly stage = signal('');
  readonly debugger = signal<boolean | undefined>(undefined);
  /** Melding van Investigate (bijv. gekopieerd correlatie-id), via routerstatus. */
  readonly notice = signal<string>(
    typeof history !== 'undefined' && typeof history.state?.notice === 'string'
      ? history.state.notice
      : '',
  );
  readonly text = AVAILABILITY_TEXT;
  readonly tone = availabilityTone;
  readonly url = computed(() => servletUrl(this.api.consoleBase, this.tool, this.instance()));
  private readonly frame = viewChild<ElementRef<HTMLIFrameElement>>('frame');

  constructor() {
    // Alleen een vaste same-origin servlet-URL uit TESTING_TOOLS, nooit invoer van buiten. Direct
    // zetten in plaats van [src]: dat houdt Angulars resource-URL-sanitizer uit de initiële bundel.
    effect(() => {
      const frame = this.frame()?.nativeElement;
      if (frame && frame.getAttribute('src') !== this.url()) frame.setAttribute('src', this.url());
    });
  }

  ngOnInit(): void {
    this.check();
  }

  check(): void {
    this.state.set('checking');
    forkJoin({ constants: this.api.constants(), info: this.api.info() })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: ({ constants, info }) => {
          this.instance.set(info.instance.name);
          this.stage.set(info['dtap.stage']);
          this.debugger.set(
            constants && 'testtool.enabled' in constants
              ? constants['testtool.enabled'] === 'true'
              : undefined,
          );
          if (flagEnabled(this.tool, constants) === false) {
            this.state.set('disabled');
            return;
          }
          this.api
            .probe(this.url())
            .pipe(takeUntilDestroyed(this.destroy))
            .subscribe((status) => this.state.set(availabilityFor(status)));
        },
        error: () => this.state.set('offline'),
      });
  }

  skipFrame(event: Event, target: HTMLElement): void {
    event.preventDefault();
    target.focus();
  }
}
