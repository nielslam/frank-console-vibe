import { plural } from './plural';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  afterEveryRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { DESTINATION_TYPES, JmsTarget, jmsForm, jmsTargetErrors } from './advanced';
import { AdvancedApi } from './advanced-api';
import { Confirmation, ConfirmDialog } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { failureText } from './message-store-api';
import {
  FfButton,
  FfCheckbox,
  FfFileDropArea,
  FfFormField,
  FfPageBanner,
  FfPanel,
  FfSelect,
  FfTable,
  FfTableCell,
  FfTableContainer,
  FfTableHeaderCell,
  FfTableHeaderRow,
  FfTableRow,
  FfTextInput,
  FfTextarea,
} from '@frankframework/ui-angular';
import type { SelectOption } from '@frankframework/ui-angular';
import { focusField } from './jdbc-query';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';

type Mode = 'browse' | 'send';

/**
 * `/jms/browse-queue` en `/jms/send-message`. Factory, bestemming en type staan in de URL; het
 * bericht en de gevonden payloads nooit. Versturen vraagt `putJmsMessage` (IbisTester) en altijd
 * eerst een bevestiging met omgeving en bestemming.
 */
@Component({
  selector: 'app-jms',
  imports: [
    ConfirmDialog,
    FfButton,
    FfCheckbox,
    FfFileDropArea,
    FfFormField,
    FfPageBanner,
    FfPanel,
    FfSelect,
    FfTable,
    FfTableCell,
    FfTableContainer,
    FfTableHeaderCell,
    FfTableHeaderRow,
    FfTableRow,
    FfTextInput,
    FfTextarea,
    Icon,
    PageHeader,
    RouterLink,
  ],
  template: `
    <wf-page-header
      [heading]="mode === 'send' ? 'Send Message' : 'Browse Queue'"
      [context]="
        mode === 'send'
          ? 'Put a new message on a queue or topic.'
          : 'View the messages on a queue or topic without processing them.'
      "
    >
      <a
        secondary
        ff-button
        variant="ghost"
        [routerLink]="mode === 'send' ? '/jms/browse-queue' : '/jms/send-message'"
        [queryParams]="targetParams()"
        >{{ mode === 'send' ? 'Browse Queue' : 'Send Message' }}</a
      >
    </wf-page-header>
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />To Advanced</a>
    </p>
    @if (loadError()) {
      <ff-page-banner status="error" [title]="loadError()" />
    } @else if (!loading() && !factories().length) {
      <ff-page-banner
        status="info"
        title="This instance has no JMS connection factories. There is nothing to browse or send."
      />
    }
    @if (mode === 'send' && !canSend()) {
      <ff-page-banner status="warning" title="Your role may not send JMS messages.">
        Frank requires IbisTester for this.
      </ff-page-banner>
    }

    <form
      ff-panel
      padding="lg"
      class="tool-form"
      novalidate
      (submit)="$event.preventDefault(); submit()"
    >
      <fieldset class="form-section">
        <legend>Destination</legend>
        <div class="form-grid">
          <ff-form-field
            label="Connection factory"
            data-field="connectionFactory"
            [error]="shown().connectionFactory"
          >
            <ff-select
              placeholder="No connection factories"
              [options]="factoryOptions()"
              [value]="target().connectionFactory || null"
              (valueChange)="patch({ connectionFactory: $event ?? '' })"
            />
          </ff-form-field>
          <ff-form-field label="Destination" data-field="destination" [error]="shown().destination">
            <input
              ff-input
              type="text"
              autocomplete="off"
              spellcheck="false"
              [value]="target().destination"
              (input)="patch({ destination: $any($event.target).value })"
            />
          </ff-form-field>
          <ff-form-field label="Type">
            <ff-select
              [options]="typeOptions"
              [value]="target().type"
              (valueChange)="patch({ type: $event ?? 'QUEUE' })"
            />
          </ff-form-field>
          <ff-checkbox [checked]="lookup()" (checkedChange)="lookup.set($event)"
            >Look up destination via JNDI</ff-checkbox
          >
          @if (mode === 'browse') {
            <ff-checkbox [checked]="countOnly()" (checkedChange)="countOnly.set($event)"
              >Only the number of messages</ff-checkbox
            >
            <span class="check-help">
              <ff-checkbox
                aria-describedby="jms-payload-help"
                [checked]="payload()"
                (checkedChange)="payload.set($event)"
                >Show message content</ff-checkbox
              >
              <small id="jms-payload-help"
                >Only on this screen; the content is not stored or indexed.</small
              >
            </span>
          }
        </div>
      </fieldset>
      @if (mode === 'send') {
        <fieldset class="form-section">
          <legend>Message</legend>
          <div class="form-grid">
            <ff-form-field class="field--wide" label="Text">
              <textarea
                ff-textarea
                class="message-input"
                rows="6"
                spellcheck="false"
                [disabled]="!!file()"
                [value]="message()"
                (input)="message.set($any($event.target).value)"
              ></textarea>
            </ff-form-field>
            <div class="file-field">
              <span class="file-field__label" id="jms-file-label">Or a file</span>
              <ff-file-drop-area
                size="compact"
                role="group"
                aria-labelledby="jms-file-label"
                hint="A ZIP file sends each file in it as a separate message."
                (files)="file.set($event[0] ?? null)"
              />
              @if (file(); as chosen) {
                <p class="hint">
                  Chosen: <span class="mono">{{ chosen.name }}</span>
                  <button
                    ff-button
                    variant="ghost"
                    size="sm"
                    type="button"
                    (click)="file.set(null)"
                  >
                    Remove<span class="visually-hidden"> {{ chosen.name }}</span>
                  </button>
                </p>
              }
            </div>
            <ff-form-field label="Reply to (replyTo)">
              <input
                ff-input
                type="text"
                autocomplete="off"
                [value]="replyTo()"
                (input)="replyTo.set($any($event.target).value)"
              />
            </ff-form-field>
            <ff-form-field label="Property (name,value)">
              <input
                ff-input
                type="text"
                autocomplete="off"
                [value]="property()"
                (input)="property.set($any($event.target).value)"
              />
            </ff-form-field>
            <ff-form-field label="Character set">
              <input
                ff-input
                type="text"
                autocomplete="off"
                placeholder="UTF-8"
                [value]="encoding()"
                (input)="encoding.set($any($event.target).value)"
              />
            </ff-form-field>
            <ff-checkbox [checked]="synchronous()" (checkedChange)="synchronous.set($event)"
              >Send synchronously</ff-checkbox
            >
          </div>
        </fieldset>
      }
      <div class="form-actions">
        <button
          ff-button
          type="submit"
          [disabled]="busy() || !factories().length || (mode === 'send' && !canSend())"
        >
          <wf-icon [name]="mode === 'send' ? 'upload' : 'search'" [size]="16" />{{
            busy() ? 'Running…' : mode === 'send' ? 'Send…' : 'Browse'
          }}
        </button>
      </div>
    </form>
    <p class="visually-hidden" aria-live="polite">{{ status() }}</p>
    @if (error()) {
      <ff-page-banner status="error" [title]="error()" />
    }
    @if (sent()) {
      <ff-page-banner status="success" [title]="sent()" />
    }
    @if (messages(); as list) {
      <section ff-panel padding="lg" class="result-card" aria-labelledby="jms-result">
        <div class="result-card__head">
          <h2 id="jms-result" tabindex="-1">
            @if (count() === 1) {
              1 message
            } @else {
              {{ count() }} messages
            }
          </h2>
        </div>
        @if (list.length) {
          <ff-table-container>
            <table ff-table class="result-table">
              <caption class="visually-hidden">
                Messages on the destination
              </caption>
              <thead>
                <tr ff-header-row>
                  <th ff-header-cell scope="col">Message ID</th>
                  <th ff-header-cell scope="col">Correlation ID</th>
                  <th ff-header-cell scope="col">Inserted</th>
                  <th ff-header-cell scope="col">Expires</th>
                  @if (payload()) {
                    <th ff-header-cell scope="col">Content</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (item of list; track $index) {
                  <tr ff-row>
                    <th scope="row" class="mono">{{ item['id'] }}</th>
                    <td ff-cell kind="mono">{{ item['correlationId'] }}</td>
                    <td ff-cell>{{ item['insertDate'] }}</td>
                    <td ff-cell>{{ item['expiryDate'] }}</td>
                    @if (payload()) {
                      <td ff-cell kind="mono" [title]="item['text']">{{ item['text'] }}</td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </ff-table-container>
        }
      </section>
    }
    <app-confirm-dialog
      [confirmation]="confirmation()"
      (confirmed)="confirm()"
      (cancelled)="confirmation.set(null)"
    />
  `,
  styleUrl: './advanced.css',
})
export class Jms implements OnInit {
  private readonly api = inject(AdvancedApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly mode: Mode = this.route.snapshot.data['mode'] === 'send' ? 'send' : 'browse';
  readonly typeOptions: SelectOption[] = DESTINATION_TYPES.map((type) => ({
    value: type,
    label: type === 'QUEUE' ? 'Queue' : 'Topic',
  }));
  readonly factories = signal<string[]>([]);
  readonly factoryOptions = computed(() =>
    this.factories().map((name) => ({ value: name, label: name })),
  );
  readonly target = signal<JmsTarget>({
    connectionFactory: this.route.snapshot.queryParamMap.get('connectionFactory') ?? '',
    destination: this.route.snapshot.queryParamMap.get('destination') ?? '',
    type: this.route.snapshot.queryParamMap.get('type') === 'TOPIC' ? 'TOPIC' : 'QUEUE',
  });
  readonly lookup = signal(false);
  readonly countOnly = signal(false);
  readonly payload = signal(false);
  readonly message = signal('');
  readonly file = signal<File | null>(null);
  readonly replyTo = signal('');
  readonly property = signal('');
  readonly encoding = signal('');
  readonly synchronous = signal(false);
  readonly environment = signal('');
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly submitted = signal(false);
  readonly loadError = signal('');
  readonly error = signal('');
  readonly sent = signal('');
  readonly count = signal(0);
  readonly messages = signal<Array<Record<string, string>> | null>(null);
  readonly confirmation = signal<Confirmation | null>(null);
  readonly canSend = computed(() => this.frank.permissions().has('putJmsMessage'));
  readonly errors = computed(() => jmsTargetErrors(this.target()));
  readonly shown = computed(() => (this.submitted() ? this.errors() : {}));
  readonly targetParams = computed(() => ({
    connectionFactory: this.target().connectionFactory || null,
    destination: this.target().destination.trim() || null,
    type: this.target().type,
  }));
  readonly status = computed(() =>
    this.busy()
      ? 'Running'
      : this.messages()
        ? `${plural(this.count(), 'message')} found`
        : this.sent(),
  );

  constructor() {
    // ff-file-drop-area heeft een verborgen <input type=file> zonder naam (knelpunt 28); geef hem die.
    afterEveryRender(() => nameFileInput(this.host.nativeElement, 'Or a file'));
  }

  ngOnInit(): void {
    forkJoin({ factories: this.api.connectionFactories(), info: this.api.info() })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: ({ factories, info }) => {
          this.loading.set(false);
          this.factories.set(factories);
          this.environment.set(`${info.instance.name} · ${info['dtap.stage']}`);
          if (!factories.includes(this.target().connectionFactory))
            this.patch({ connectionFactory: factories[0] ?? '' });
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.loadError.set(failureText(error, 'Fetching connection factories'));
        },
      });
  }

  patch(values: Partial<JmsTarget>): void {
    this.target.update((current) => ({ ...current, ...values }));
  }

  submit(): void {
    this.submitted.set(true);
    const errors = this.errors();
    if (errors.connectionFactory || errors.destination) {
      focusField(
        this.host.nativeElement,
        errors.connectionFactory ? 'connectionFactory' : 'destination',
      );
      return;
    }
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: this.targetParams(),
      replaceUrl: true,
    });
    if (this.mode === 'browse') return this.browse();
    if (!this.canSend()) return;
    const target = this.target();
    this.confirmation.set({
      title: 'Send JMS message',
      consequence:
        'Frank puts the message on the destination right away. A listener can process it immediately; sending cannot be undone.',
      target: [
        ...(this.environment() ? [{ label: 'Environment', value: this.environment() }] : []),
        { label: 'Connection factory', value: target.connectionFactory },
        { label: target.type === 'TOPIC' ? 'Topic' : 'Queue', value: target.destination.trim() },
        {
          label: 'Message',
          value: this.file()
            ? `File ${this.file()!.name}`
            : `${plural(this.message().length, 'character')} of text`,
        },
      ],
      confirmLabel: 'Send',
      danger: true,
    });
  }

  confirm(): void {
    this.confirmation.set(null);
    if (!this.canSend()) return;
    this.busy.set(true);
    this.error.set('');
    this.sent.set('');
    const target = this.target();
    this.api
      .sendJms(
        jmsForm({
          ...target,
          message: this.message(),
          file: this.file(),
          replyTo: this.replyTo(),
          property: this.property(),
          encoding: this.encoding(),
          synchronous: this.synchronous(),
          lookupDestination: this.lookup(),
        }),
      )
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.sent.set(`Message sent to ${target.destination.trim()}.`);
        },
        error: (error: HttpErrorResponse) => {
          this.busy.set(false);
          this.error.set(failureText(error, 'Sending'));
        },
      });
  }

  private browse(): void {
    this.busy.set(true);
    this.error.set('');
    const target = this.target();
    this.api
      .browseQueue({
        ...target,
        destination: target.destination.trim(),
        rowNumbersOnly: this.countOnly(),
        payload: this.payload(),
        lookupDestination: this.lookup(),
      })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => {
          this.busy.set(false);
          this.count.set(data.numberOfMessages ?? data.messages?.length ?? 0);
          this.messages.set(data.messages ?? []);
        },
        error: (error: HttpErrorResponse) => {
          this.busy.set(false);
          this.messages.set(null);
          this.error.set(failureText(error, 'Browsing the destination'));
        },
      });
  }
}

/** Naam voor de verborgen bestandsinput van `ff-file-drop-area` (knelpunt 28). */
export function nameFileInput(host: HTMLElement, label: string): void {
  const input = host.querySelector('ff-file-drop-area input[type=file]');
  if (input && !input.hasAttribute('aria-label')) input.setAttribute('aria-label', label);
}
