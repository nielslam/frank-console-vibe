import { Component, DestroyRef, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { parseStomp, socketUrl, stompFrame } from './advanced';
import { FrankApi } from './frank-api';
import { Icon } from './wearefrank/icon';
import { StatusChip } from './wearefrank/status-chip';

type SocketState = 'idle' | 'connecting' | 'connected' | 'closed' | 'error';

/**
 * `/websocket-test` (Websocket Test): STOMP over de WebSocket `/iaf/api/ws`, zoals de bestaande
 * console. Publiceert op `/debug` en luistert op `/event/test`; Frank stuurt het bericht terug.
 * De verbinding blijft bij dit scherm en sluit bij weggaan.
 */
@Component({
  selector: 'app-websocket-test',
  imports: [Icon, RouterLink, StatusChip],
  template: `
    <header class="page-header">
      <div>
        <p class="eyebrow">Geavanceerd · Diagnostiek</p>
        <h1>WebSocket-test</h1>
        <p>
          Controleer of live updates werken: Frank stuurt een testbericht via de WebSocket terug.
        </p>
      </div>
      <div class="header-actions">
        <wf-status-chip [tone]="tones[state()]">{{ labels[state()] }}</wf-status-chip>
        @if (state() === 'connected') {
          <button type="button" class="btn" (click)="disconnect()">Verbinding sluiten</button>
        } @else {
          <button
            type="button"
            class="btn btn--primary"
            (click)="connect()"
            [disabled]="state() === 'connecting'"
          >
            <wf-icon name="link" [size]="16" />Verbinden
          </button>
        }
      </div>
    </header>
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />Naar Geavanceerd</a>
    </p>
    <form class="card" novalidate (submit)="$event.preventDefault(); push()">
      <div class="field">
        <label for="ws-message">Testbericht</label>
        <input
          id="ws-message"
          type="text"
          autocomplete="off"
          [value]="message()"
          (input)="message.set($any($event.target).value)"
        />
      </div>
      <div class="form-actions">
        <button
          type="submit"
          class="btn btn--primary"
          [disabled]="state() !== 'connected' || !message().trim()"
        >
          <wf-icon name="upload" [size]="16" />Versturen
        </button>
      </div>
    </form>
    <section class="card result-card" aria-labelledby="ws-log">
      <div class="result-card__head"><h2 id="ws-log">Verloop</h2></div>
      <pre
        class="result-output socket-log"
        tabindex="0"
        role="log"
        aria-live="polite"
        aria-label="Verloop van de WebSocket"
        >{{
          log().join(
            '
'
          ) || 'Nog geen verbinding.'
        }}</pre>
    </section>
  `,
  styleUrls: ['./logging.css', './scheduling.css', './testing.css', './advanced.css'],
})
export class WebsocketTest {
  private readonly frank = inject(FrankApi);
  private socket: WebSocket | null = null;

  readonly state = signal<SocketState>('idle');
  readonly message = signal('');
  readonly log = signal<string[]>([]);
  readonly labels: Record<SocketState, string> = {
    idle: 'Niet verbonden',
    connecting: 'Verbinden…',
    connected: 'Verbonden',
    closed: 'Gesloten',
    error: 'Fout',
  };
  readonly tones: Record<SocketState, 'good' | 'warn' | 'error' | 'info' | 'neutral'> = {
    idle: 'neutral',
    connecting: 'info',
    connected: 'good',
    closed: 'neutral',
    error: 'error',
  };

  constructor() {
    inject(DestroyRef).onDestroy(() => this.disconnect());
  }

  connect(): void {
    this.disconnect();
    this.state.set('connecting');
    const url = socketUrl(window.location, this.frank.apiRoot);
    this.write('Verbinden met ' + url);
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.state.set('error');
      this.write('WebSocket kon niet worden geopend.');
      return;
    }
    this.socket = socket;
    socket.onopen = () =>
      socket.send(stompFrame('CONNECT', { 'accept-version': '1.2,1.1', 'heart-beat': '0,0' }));
    socket.onmessage = (event) => {
      for (const frame of parseStomp(String(event.data))) {
        if (frame.command === 'CONNECTED') {
          this.state.set('connected');
          this.write(
            'Verbonden' + (frame.headers['user-name'] ? ' als ' + frame.headers['user-name'] : ''),
          );
          socket.send(stompFrame('SUBSCRIBE', { id: 'console-test', destination: '/event/test' }));
        } else if (frame.command === 'MESSAGE') {
          this.write('Ontvangen op ' + (frame.headers['destination'] ?? '?') + ': ' + frame.body);
        } else if (frame.command === 'ERROR') {
          this.write('Fout van de server: ' + (frame.headers['message'] ?? frame.body));
        }
      }
    };
    socket.onerror = () => {
      this.state.set('error');
      this.write('WebSocket-fout. Controleer of de console de WebSocket mag gebruiken.');
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.state() !== 'error') this.state.set('closed');
      this.write('Verbinding gesloten (' + event.code + ')');
    };
  }

  push(): void {
    const text = this.message().trim();
    if (!this.socket || this.state() !== 'connected' || !text) return;
    this.socket.send(
      stompFrame(
        'SEND',
        { destination: '/debug', 'content-type': 'application/json' },
        JSON.stringify({ message: text }),
      ),
    );
    this.write('Verstuurd naar /debug: ' + text);
    this.message.set('');
  }

  disconnect(): void {
    const socket = this.socket;
    if (!socket) return;
    this.socket = null;
    try {
      if (socket.readyState === WebSocket.OPEN) socket.send(stompFrame('DISCONNECT', {}));
      socket.close();
    } catch {
      // Al gesloten.
    }
    this.state.set('closed');
    this.write('Verbinding gesloten');
  }

  private write(line: string): void {
    const time = new Date().toLocaleTimeString('nl-NL');
    this.log.update((lines) => [...lines.slice(-199), `${time}  ${line}`]);
  }
}
