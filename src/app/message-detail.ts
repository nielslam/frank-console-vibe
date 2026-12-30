import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';
import { Subscription, combineLatest } from 'rxjs';
import { FrankApi } from './frank-api';
import { InvestigateLink, investigateLinks, pickLogFile } from './investigate';
import { InvestigatePanel } from './investigate-panel';
import { LoggingApi } from './logging-api';
import { MessageAction, MessageActionDialog } from './message-action-dialog';
import { messageImpact, withStage } from './impact';
import {
  bannerStatus,
  PREVIEW_LIMIT,
  StoreLocation,
  StoredMessage,
  describeStore,
  payloadView,
  storePath,
  truncate,
} from './message-store';
import { MessageStoreApi, failureText, isDenied, locationFrom } from './message-store-api';
import {
  FfButton,
  FfCheckbox,
  FfCode,
  FfEmptyState,
  FfPageBanner,
  FfPanel,
} from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';
import { StatusChip } from './wearefrank/status-chip';

function wellFormedXml(text: string): boolean {
  if (typeof DOMParser === 'undefined') return true;
  const document = new DOMParser().parseFromString(text, 'application/xml');
  return !document.getElementsByTagName('parsererror').length;
}

@Component({
  selector: 'app-message-detail',
  imports: [
    DatePipe,
    FfButton,
    FfCheckbox,
    FfCode,
    FfEmptyState,
    FfPageBanner,
    FfPanel,
    Icon,
    InvestigatePanel,
    MessageActionDialog,
    PageHeader,
    RouterLink,
    StatusChip,
  ],
  templateUrl: './message-detail.html',
  styleUrl: './message-store.css',
})
export class MessageDetail implements OnInit {
  private readonly store = inject(MessageStoreApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly frank = inject(FrankApi);
  private readonly permissions = this.frank.permissions;
  private readonly logging = inject(LoggingApi);
  private request?: Subscription;
  protected readonly truncate = truncate;
  protected readonly bannerStatus = bannerStatus;

  readonly location = signal<StoreLocation | null>(null);
  readonly messageId = signal('');
  /** Filters van de lijst, zodat terugkeren de selectie herstelt. */
  readonly listQuery = signal<Params>({});
  readonly message = signal<StoredMessage | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly denied = signal(false);
  readonly notice = signal<{ tone: 'success' | 'danger'; text: string } | null>(null);
  readonly busy = signal(false);
  readonly pending = signal<'resend' | 'delete' | null>(null);
  readonly limit = signal(PREVIEW_LIMIT);
  readonly wrap = signal(true);

  readonly can = (name: string) => this.permissions().has(name);
  /** Gekozen logbestand rond het moment van dit bericht (lui opgehaald, alleen met recht). */
  readonly logFile = signal<{ directory: string; name: string } | null>(null);
  readonly investigate = computed<InvestigateLink[]>(() => {
    const location = this.location();
    if (!location) return [];
    const message = this.message();
    return investigateLinks(
      {
        configuration: location.configuration,
        adapter: location.adapter,
        at: message?.insertDate,
        correlationId: message?.correlationId,
        originalId: message?.originalId,
        message: typeof message?.message === 'string' ? message.message : undefined,
        logFile: this.logFile(),
      },
      this.can,
    );
  });
  readonly description = computed(() => {
    const location = this.location();
    return location ? describeStore(location) : null;
  });
  readonly errorStore = computed(
    () => this.location()?.source === 'receivers' && this.location()?.processState === 'Error',
  );
  readonly listLink = computed(() => {
    const location = this.location();
    return location ? storePath(location) : '/status';
  });
  readonly payload = computed(() =>
    payloadView(this.message()?.message, this.limit(), wellFormedXml),
  );
  readonly dialog = computed<MessageAction | null>(() => {
    const pending = this.pending();
    const location = this.location();
    if (!pending || !location) return null;
    const base = {
      source: [
        { label: 'Configuration', value: location.configuration },
        { label: 'Adapter', value: location.adapter },
        { label: 'Receiver', value: location.sourceName },
        { label: 'Storage', value: `Error store (${location.processState})` },
      ],
      messages: [this.messageId()],
      impact: withStage(
        messageImpact({
          action: pending,
          count: 1,
          store: `${location.processState} store of ${location.sourceName}`,
        }),
        { stage: this.frank.stage(), destructive: pending === 'delete', name: location.adapter },
      ),
    };
    return pending === 'resend'
      ? {
          ...base,
          title: 'Resend message',
          consequence: `Frank offers this message to adapter “${location.adapter}” again. The full processing, including sending to other systems, is run again. If it succeeds, the message disappears from the error store.`,
          confirmLabel: 'Resend',
        }
      : {
          ...base,
          title: 'Delete message',
          consequence:
            'Frank permanently deletes this message from the error store. This cannot be undone; download the message first if you want to keep it.',
          confirmLabel: 'Delete permanently',
          danger: true,
        };
  });

  ngOnInit(): void {
    combineLatest([this.route.paramMap, this.route.queryParams])
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(([params, query]) => {
        this.listQuery.set(query);
        const location = locationFrom(params);
        const id = params.get('messageId') ?? '';
        const same =
          location &&
          this.location() &&
          storePath(location) === storePath(this.location()!) &&
          id === this.messageId();
        this.location.set(location);
        this.messageId.set(id);
        if (location && id && !same) this.load();
      });
  }

  load(): void {
    const location = this.location();
    if (!location) return;
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set('');
    this.limit.set(PREVIEW_LIMIT);
    this.request = this.store
      .message(location, this.messageId())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (message) => {
          this.message.set(message);
          this.loading.set(false);
          this.denied.set(false);
          this.findLogFile(message.insertDate);
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.message.set(null);
          this.denied.set(isDenied(error));
          this.error.set(failureText(error, 'Fetching the message'));
        },
      });
  }

  /** Zoekt in de standaardlogmap het bestand dat het moment bevat; zonder treffer blijft de map-link. */
  private findLogFile(at: number | undefined): void {
    this.logFile.set(null);
    if (!at || !this.can('getLogDirectory') || !this.can('getFileContent')) return;
    this.logging
      .directory('', '')
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => {
          const file = pickLogFile(data.list ?? [], at);
          this.logFile.set(file ? { directory: data.directory, name: file.name } : null);
        },
        error: () => this.logFile.set(null),
      });
  }

  showMore(): void {
    // Verdubbelen tot hooguit tien keer de standaard; daarna is downloaden de weg.
    this.limit.update((value) => Math.min(value * 2, PREVIEW_LIMIT * 10));
  }

  download(): void {
    const location = this.location();
    if (!location) return;
    this.busy.set(true);
    this.store
      .download(location, this.messageId())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => this.busy.set(false),
        error: (error: HttpErrorResponse) => {
          this.busy.set(false);
          this.notice.set({ tone: 'danger', text: failureText(error, 'Downloading') });
        },
      });
  }

  confirm(): void {
    const pending = this.pending();
    const location = this.location();
    this.pending.set(null);
    if (!pending || !location) return;
    this.busy.set(true);
    const ids = [this.messageId()];
    const request =
      pending === 'resend' ? this.store.resend(location, ids) : this.store.remove(location, ids);
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.busy.set(false);
        // Terug naar de lijst met dezelfde filters; daar staat de bijgewerkte stand.
        void this.router.navigate([this.listLink()], {
          queryParams: this.listQuery(),
          state: {
            notice:
              pending === 'resend' ? `Message ${ids[0]} resent.` : `Message ${ids[0]} deleted.`,
          },
        });
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.notice.set({ tone: 'danger', text: failureText(error, 'The action') });
      },
    });
  }

  size(length: number): string {
    return length.toLocaleString('en-GB');
  }
}
