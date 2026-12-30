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
        <p class="eyebrow">Geavanceerd · Berichtenverkeer</p>
        <h1>{{ mode === 'send' ? 'JMS-bericht versturen' : 'JMS-queue bekijken' }}</h1>
        <p>
          {{
            mode === 'send'
              ? 'Zet een nieuw bericht op een queue of topic.'
              : 'Bekijk de berichten op een queue of topic zonder ze te verwerken.'
          }}
        </p>
      </div>
      <div class="header-actions">
        <a
          class="btn btn--ghost"
          [routerLink]="mode === 'send' ? '/jms/browse-queue' : '/jms/send-message'"
          [queryParams]="targetParams()"
          >{{ mode === 'send' ? 'Queue bekijken' : 'Bericht versturen' }}</a
        >
      </div>
    </header>
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />Naar Geavanceerd</a>
    </p>
    @if (loadError()) {
      <div class="banner banner--danger" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span><span>{{ loadError() }}</span>
      </div>
    } @else if (!loading() && !factories().length) {
      <div class="banner banner--info" role="status">
        <span class="banner__icon" aria-hidden="true">i</span>
        <span
          >Deze instantie heeft geen JMS connection factories. Er is niets om te bekijken of te
          versturen.</span
        >
      </div>
    }
    @if (mode === 'send' && !canSend()) {
      <div class="banner banner--warn" role="status">
        <span class="banner__icon" aria-hidden="true">▲</span>
        <span>Jouw rol mag geen JMS-berichten versturen; Frank vraagt hiervoor IbisTester.</span>
      </div>
    }

    <form class="card" novalidate (submit)="$event.preventDefault(); submit()">
      <fieldset class="form-section">
        <legend>Bestemming</legend>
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
            <label for="jms-destination">Bestemming</label>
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
            <span>Bestemming opzoeken via JNDI</span>
          </label>
          @if (mode === 'browse') {
            <label class="check">
              <input
                type="checkbox"
                [checked]="countOnly()"
                (change)="countOnly.set($any($event.target).checked)"
              />
              <span>Alleen het aantal berichten</span>
            </label>
            <label class="check">
              <input
                type="checkbox"
                [checked]="payload()"
                (change)="payload.set($any($event.target).checked)"
              />
              <span>Berichtinhoud tonen</span>
              <small>Alleen op dit scherm; de inhoud wordt niet bewaard of geïndexeerd.</small>
            </label>
          }
        </div>
      </fieldset>
      @if (mode === 'send') {
        <fieldset class="form-section">
          <legend>Bericht</legend>
          <div class="settings-grid">
            <div class="field field--wide">
              <label for="jms-message">Tekst</label>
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
              <label for="jms-file">Of een bestand</label>
              <input
                #fileInput
                id="jms-file"
                type="file"
                aria-describedby="jms-file-hint"
                (change)="file.set(fileInput.files?.[0] ?? null)"
              />
              <p class="hint" id="jms-file-hint">
                Een ZIP-bestand verstuurt elk bestand erin als apart bericht.
              </p>
            </div>
            <div class="field">
              <label for="jms-reply">Antwoord naar (replyTo)</label>
              <input
                id="jms-reply"
                type="text"
                autocomplete="off"
                [value]="replyTo()"
                (input)="replyTo.set($any($event.target).value)"
              />
            </div>
            <div class="field">
              <label for="jms-property">Property (naam,waarde)</label>
              <input
                id="jms-property"
                type="text"
                autocomplete="off"
                [value]="property()"
                (input)="property.set($any($event.target).value)"
              />
            </div>
            <div class="field">
              <label for="jms-encoding">Tekenset</label>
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
              <span>Synchroon versturen</span>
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
            busy() ? 'Bezig…' : mode === 'send' ? 'Versturen…' : 'Bekijken'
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
          <h2 id="jms-result" tabindex="-1">{{ count() }} berichten</h2>
        </div>
        @if (list.length) {
          <div class="table-scroll">
            <table class="table result-table">
              <caption class="visually-hidden">
                Berichten op de bestemming
              </caption>
              <thead>
                <tr>
                  <th scope="col">Bericht-ID</th>
                  <th scope="col">Correlatie-ID</th>
                  <th scope="col">Geplaatst</th>
                  <th scope="col">Verloopt</th>
                  @if (payload()) {
                    <th scope="col">Inhoud</th>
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
    this.busy() ? 'Bezig' : this.messages() ? `${this.count()} berichten gevonden` : this.sent(),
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
          this.loadError.set(failureText(error, 'Connection factories ophalen'));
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
      title: 'JMS-bericht versturen',
      consequence:
        'Frank zet het bericht direct op de bestemming. Een listener kan het meteen verwerken; versturen is niet terug te draaien.',
      target: [
        ...(this.environment() ? [{ label: 'Omgeving', value: this.environment() }] : []),
        { label: 'Connection factory', value: target.connectionFactory },
        { label: target.type === 'TOPIC' ? 'Topic' : 'Queue', value: target.destination.trim() },
        {
          label: 'Bericht',
          value: this.file()
            ? `Bestand ${this.file()!.name}`
            : `${this.message().length} tekens tekst`,
        },
      ],
      confirmLabel: 'Versturen',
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
          this.sent.set(`Bericht verstuurd naar ${target.destination.trim()}.`);
        },
        error: (error: HttpErrorResponse) => {
          this.busy.set(false);
          this.error.set(failureText(error, 'Versturen'));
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
          this.error.set(failureText(error, 'Bestemming bekijken'));
        },
      });
  }
}
