import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';
import { Subscription, combineLatest } from 'rxjs';
import { FrankApi } from './frank-api';
import { MessageAction, MessageActionDialog } from './message-action-dialog';
import {
  PREVIEW_LIMIT,
  StoreLocation,
  StoredMessage,
  describeStore,
  payloadView,
  storePath,
  truncate,
} from './message-store';
import { MessageStoreApi, failureText, isDenied, locationFrom } from './message-store-api';
import { Icon } from './wearefrank/icon';
import { StatusChip } from './wearefrank/status-chip';

function wellFormedXml(text: string): boolean {
  if (typeof DOMParser === 'undefined') return true;
  const document = new DOMParser().parseFromString(text, 'application/xml');
  return !document.getElementsByTagName('parsererror').length;
}

@Component({
  selector: 'app-message-detail',
  imports: [DatePipe, Icon, MessageActionDialog, RouterLink, StatusChip],
  templateUrl: './message-detail.html',
  styleUrl: './message-store.css',
})
export class MessageDetail implements OnInit {
  private readonly store = inject(MessageStoreApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly permissions = inject(FrankApi).permissions;
  private request?: Subscription;
  protected readonly truncate = truncate;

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

  /** Inhoud naar Pipeline testen via routerstatus (history.state), nooit in de URL. */
  retest(): void {
    const location = this.location();
    const content = this.message()?.message;
    if (!location || typeof content !== 'string') return;
    void this.router.navigate(['/test-pipeline'], {
      queryParams: { configuration: location.configuration, adapter: location.adapter },
      state: { message: content },
    });
  }

  readonly can = (name: string) => this.permissions().has(name);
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
        { label: 'Configuratie', value: location.configuration },
        { label: 'Adapter', value: location.adapter },
        { label: 'Receiver', value: location.sourceName },
        { label: 'Opslag', value: `Foutopslag (${location.processState})` },
      ],
      messages: [this.messageId()],
    };
    return pending === 'resend'
      ? {
          ...base,
          title: 'Bericht opnieuw verwerken',
          consequence: `Frank biedt dit bericht opnieuw aan adapter “${location.adapter}” aan. De volledige verwerking, inclusief versturen naar andere systemen, wordt opnieuw uitgevoerd. Lukt het, dan verdwijnt het bericht uit de foutopslag.`,
          confirmLabel: 'Opnieuw verwerken',
        }
      : {
          ...base,
          title: 'Bericht verwijderen',
          consequence:
            'Frank verwijdert dit bericht definitief uit de foutopslag. Dit kan niet ongedaan worden gemaakt; download het bericht eerst als je het wilt bewaren.',
          confirmLabel: 'Definitief verwijderen',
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
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.message.set(null);
          this.denied.set(isDenied(error));
          this.error.set(failureText(error, 'Het ophalen van het bericht'));
        },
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
          this.notice.set({ tone: 'danger', text: failureText(error, 'Downloaden') });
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
              pending === 'resend'
                ? `Bericht ${ids[0]} opnieuw aangeboden.`
                : `Bericht ${ids[0]} verwijderd.`,
          },
        });
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.notice.set({ tone: 'danger', text: failureText(error, 'De actie') });
      },
    });
  }

  size(length: number): string {
    return length.toLocaleString('nl-NL');
  }
}
