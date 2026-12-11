import { plural } from './plural';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { DESTINATION_TYPES, JmsTarget, jmsForm, jmsTargetErrors } from './advanced';
import { AdvancedApi } from './advanced-api';
import { Confirmation, ConfirmDialog } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { failureText } from './message-store-api';
import { Icon } from './wearefrank/icon';

type Mode = 'browse' | 'send';

/**
 * `/jms/browse-queue` en `/jms/send-message`. Factory, bestemming en type staan in de URL; het
 * bericht en de gevonden payloads nooit. Versturen vraagt `putJmsMessage` (IbisTester) en altijd
 * eerst een bevestiging met omgeving en bestemming.
 */
@Component({
  selector: 'app-jms',
  imports: [ConfirmDialog, Icon, RouterLink],
  template: `
    <header class="page-header">
      <div>
        <p class="eyebrow">Advanced · Messaging</p>
        <h1>{{ mode === 'send' ? 'Send Message' : 'Browse Queue' }}</h1>
        <p>
          {{
            mode === 'send'
              ? 'Put a new message on a queue or topic.'
              : 'View the messages on a queue or topic without processing them.'
          }}
        </p>
      </div>
      <div class="header-actions">
        <a
          class="btn btn--ghost"
          [routerLink]="mode === 'send' ? '/jms/browse-queue' : '/jms/send-message'"
          [queryParams]="targetParams()"
          >{{ mode === 'send' ? 'Browse Queue' : 'Send Message' }}</a
        >
      </div>
    </header>
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />To Advanced</a>
    </p>
    @if (loadError()) {
      <div class="banner banner--danger" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span><span>{{ loadError() }}</span>
      </div>
    } @else if (!loading() && !factories().length) {
      <div class="banner banner--info" role="status">
        <span class="banner__icon" aria-hidden="true">i</span>
        <span
          >This instance has no JMS connection factories. There is nothing to browse or send.</span
        >
      </div>
    }
    @if (mode === 'send' && !canSend()) {
      <div class="banner banner--warn" role="status">
        <span class="banner__icon" aria-hidden="true">▲</span>
        <span>Your role may not send JMS messages; Frank requires IbisTester for this.</span>
      </div>
    }

    <form class="card" novalidate (submit)="$event.preventDefault(); submit()">
      <fieldset class="form-section">
        <legend>Destination</legend>
        <div class="settings-grid">
          <div class="field">
            <label for="jms-factory">Connection factory</label>
            <select
              id="jms-factory"
              [disabled]="!factories().length"
              [attr.aria-invalid]="!!shown().connectionFactory"
              [attr.aria-describedby]="shown().connectionFactory ? 'jms-factory-error' : null"
              (change)="patch({ connectionFactory: $any($event.target).value })"
            >
              @for (name of factories(); track name) {
                <option [value]="name" [selected]="name === target().connectionFactory">
                  {{ name }}
                </option>
              }
            </select>
            @if (shown().connectionFactory; as message) {
              <p class="field-error" id="jms-factory-error">{{ message }}</p>
            }
          </div>
          <div class="field">
            <label for="jms-destination">Destination</label>
            <input
              id="jms-destination"
              type="text"
              autocomplete="off"
              spellcheck="false"
              [attr.aria-invalid]="!!shown().destination"
              [attr.aria-describedby]="shown().destination ? 'jms-destination-error' : null"
              [value]="target().destination"
              (input)="patch({ destination: $any($event.target).value })"
            />
            @if (shown().destination; as message) {
              <p class="field-error" id="jms-destination-error">{{ message }}</p>
            }
          </div>
          <div class="field">
            <label for="jms-type">Type</label>
            <select id="jms-type" (change)="patch({ type: $any($event.target).value })">
              @for (type of types; track type) {
                <option [value]="type" [selected]="type === target().type">
                  {{ type === 'QUEUE' ? 'Queue' : 'Topic' }}
                </option>
              }
            </select>
          </div>
          <label class="check">
            <input
              type="checkbox"
              [checked]="lookup()"
              (change)="lookup.set($any($event.target).checked)"
            />
            <span>Look up destination via JNDI</span>
          </label>
          @if (mode === 'browse') {
            <label class="check">
              <input
                type="checkbox"
                [checked]="countOnly()"
                (change)="countOnly.set($any($event.target).checked)"
              />
              <span>Only the number of messages</span>
            </label>
            <label class="check">
              <input
                type="checkbox"
                [checked]="payload()"
                (change)="payload.set($any($event.target).checked)"
              />
              <span>Show message content</span>
              <small>Only on this screen; the content is not stored or indexed.</small>
            </label>
          }
        </div>
      </fieldset>
      @if (mode === 'send') {
        <fieldset class="form-section">
          <legend>Message</legend>
          <div class="settings-grid">
            <div class="field field--wide">
              <label for="jms-message">Text</label>
              <textarea
                id="jms-message"
                class="message-input"
                rows="6"
                spellcheck="false"
                [disabled]="!!file()"
                [value]="message()"
                (input)="message.set($any($event.target).value)"
              ></textarea>
            </div>
            <div class="field">
              <label for="jms-file">Or a file</label>
              <input
                #fileInput
                id="jms-file"
                type="file"
                aria-describedby="jms-file-hint"
                (change)="file.set(fileInput.files?.[0] ?? null)"
              />
              <p class="hint" id="jms-file-hint">
                A ZIP file sends each file in it as a separate message.
              </p>
            </div>
            <div class="field">
              <label for="jms-reply">Reply to (replyTo)</label>
              <input
                id="jms-reply"
                type="text"
                autocomplete="off"
                [value]="replyTo()"
                (input)="replyTo.set($any($event.target).value)"
              />
            </div>
            <div class="field">
              <label for="jms-property">Property (name,value)</label>
              <input
                id="jms-property"
                type="text"
                autocomplete="off"
                [value]="property()"
                (input)="property.set($any($event.target).value)"
              />
            </div>
            <div class="field">
              <label for="jms-encoding">Character set</label>
              <input
                id="jms-encoding"
                type="text"
                autocomplete="off"
                placeholder="UTF-8"
                [value]="encoding()"
                (input)="encoding.set($any($event.target).value)"
              />
            </div>
            <label class="check">
              <input
                type="checkbox"
                [checked]="synchronous()"
                (change)="synchronous.set($any($event.target).checked)"
              />
              <span>Send synchronously</span>
            </label>
          </div>
        </fieldset>
      }
      <div class="form-actions">
        <button
          type="submit"
          class="btn btn--primary"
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
      <div class="banner banner--danger" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span><span>{{ error() }}</span>
      </div>
    }
    @if (sent()) {
      <div class="banner banner--success" role="status">
        <span class="banner__icon" aria-hidden="true">✓</span><span>{{ sent() }}</span>
      </div>
    }
    @if (messages(); as list) {
      <section class="card result-card" aria-labelledby="jms-result">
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
          <div class="table-scroll">
            <table class="table result-table">
              <caption class="visually-hidden">
                Messages on the destination
              </caption>
              <thead>
                <tr>
                  <th scope="col">Message ID</th>
                  <th scope="col">Correlation ID</th>
                  <th scope="col">Inserted</th>
                  <th scope="col">Expires</th>
                  @if (payload()) {
                    <th scope="col">Content</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (item of list; track $index) {
                  <tr>
                    <th scope="row" class="mono">{{ item['id'] }}</th>
                    <td class="mono">{{ item['correlationId'] }}</td>
                    <td>{{ item['insertDate'] }}</td>
                    <td>{{ item['expiryDate'] }}</td>
                    @if (payload()) {
                      <td class="mono" [title]="item['text']">{{ item['text'] }}</td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    }
    <app-confirm-dialog
      [confirmation]="confirmation()"
      (confirmed)="confirm()"
      (cancelled)="confirmation.set(null)"
    />
  `,
  styleUrls: ['./logging.css', './scheduling.css', './testing.css', './advanced.css'],
})
export class Jms implements OnInit {
  private readonly api = inject(AdvancedApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  readonly mode: Mode = this.route.snapshot.data['mode'] === 'send' ? 'send' : 'browse';
  readonly types = DESTINATION_TYPES;
  readonly factories = signal<string[]>([]);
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
      document
        .querySelector<HTMLElement>(errors.connectionFactory ? '#jms-factory' : '#jms-destination')
        ?.focus();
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
