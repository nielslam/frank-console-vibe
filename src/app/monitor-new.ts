import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ConfirmDialog, Confirmation } from './confirm-dialog';
import { failureText } from './message-store-api';
import { SchedulingApi } from './scheduling-api';
import { Icon } from './wearefrank/icon';

/** `/monitors/new?configuration=…`: monitor aanmaken (`POST M`, JSON `{name}`). */
@Component({
  selector: 'app-monitor-new',
  imports: [ConfirmDialog, Icon, RouterLink],
  template: `
    <header class="page-header">
      <div>
        <p class="eyebrow">Monitors</p>
        <h1>Monitor toevoegen</h1>
        <p>Maak een lege monitor aan; voeg daarna triggers en bestemmingen toe.</p>
      </div>
    </header>
    <p class="back">
      <a routerLink="/monitors" [queryParams]="back()"
        ><wf-icon name="back" [size]="16" />Terug naar monitors</a
      >
    </p>
    @if (error()) {
      <div class="banner banner--danger" role="alert">
        <span class="banner__icon" aria-hidden="true">▲</span><span>{{ error() }}</span>
      </div>
    }
    <form class="card" novalidate (submit)="$event.preventDefault(); ask()">
      <div class="settings-grid">
        <div class="field">
          <label for="monitor-configuration">Configuratie</label>
          <select
            id="monitor-configuration"
            [attr.aria-invalid]="touched() && !configuration()"
            (change)="configuration.set($any($event.target).value)"
          >
            <option value="" [selected]="!configuration()">Kies een configuratie</option>
            @for (option of configurations(); track option) {
              <option [value]="option" [selected]="option === configuration()">{{ option }}</option>
            }
          </select>
          @if (touched() && !configuration()) {
            <p class="field-error">Kies de configuratie waarin de monitor komt.</p>
          }
        </div>
        <div class="field">
          <label for="monitor-name">Naam</label>
          <input
            id="monitor-name"
            type="text"
            autocomplete="off"
            aria-describedby="monitor-name-hint"
            [attr.aria-invalid]="touched() && !name().trim()"
            [value]="name()"
            (input)="name.set($any($event.target).value)"
          />
          <p [class]="touched() && !name().trim() ? 'field-error' : 'hint'" id="monitor-name-hint">
            {{
              touched() && !name().trim()
                ? 'Geef de monitor een naam.'
                : 'Uniek binnen de configuratie.'
            }}
          </p>
        </div>
      </div>
      <div class="form-actions">
        <a class="btn" routerLink="/monitors" [queryParams]="back()">Annuleren</a>
        <button type="submit" class="btn btn--primary" [disabled]="busy()">Toevoegen</button>
      </div>
    </form>
    <app-confirm-dialog
      [confirmation]="confirmation()"
      (confirmed)="submit()"
      (cancelled)="confirming.set(false)"
    />
  `,
  styleUrls: ['./logging.css', './scheduling.css'],
})
export class MonitorNew implements OnInit {
  private readonly scheduling = inject(SchedulingApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  readonly configurations = signal<string[]>([]);
  readonly configuration = signal('');
  readonly name = signal('');
  readonly touched = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly confirming = signal(false);
  readonly back = computed(() =>
    this.configuration() ? { configuration: this.configuration() } : {},
  );
  readonly confirmation = computed<Confirmation | null>(() =>
    this.confirming()
      ? {
          title: 'Monitor toevoegen',
          consequence:
            'Frank voegt de monitor toe aan de draaiende configuratie. Hij staat niet in de configuratie-XML en verdwijnt bij herladen of herstarten.',
          target: [
            { label: 'Configuratie', value: this.configuration() },
            { label: 'Monitor', value: this.name().trim() },
          ],
          confirmLabel: 'Toevoegen',
        }
      : null,
  );

  ngOnInit(): void {
    this.configuration.set(this.route.snapshot.queryParamMap.get('configuration') ?? '');
    this.scheduling
      .configurations()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (names) => this.configurations.set(names), error: () => undefined });
  }

  ask(): void {
    this.touched.set(true);
    if (this.configuration() && this.name().trim()) this.confirming.set(true);
  }

  submit(): void {
    this.confirming.set(false);
    this.busy.set(true);
    this.error.set('');
    const configuration = this.configuration();
    const name = this.name().trim();
    this.scheduling
      .addMonitor(configuration, name)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () =>
          void this.router.navigate(['/monitors'], { queryParams: { configuration, q: name } }),
        error: (error: HttpErrorResponse) => {
          this.busy.set(false);
          this.error.set(failureText(error, 'Monitor toevoegen'));
        },
      });
  }
}
