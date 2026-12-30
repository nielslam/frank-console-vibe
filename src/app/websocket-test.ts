import { Component, DestroyRef, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { parseStomp, socketUrl, stompFrame } from './advanced';
import { FrankApi } from './frank-api';
import { FfButton, FfFormField, FfPanel, FfTextInput } from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';
import { StatusChip } from './wearefrank/status-chip';

type SocketState = 'idle' | 'connecting' | 'connected' | 'closed' | 'error';

/**
 * `/websocket-test` (Websocket Test): STOMP over de WebSocket `/iaf/api/ws`, zoals de bestaande
 * console. Publiceert op `/debug` en luistert op `/event/test`; Frank stuurt het bericht terug.
 * De verbinding blijft bij dit scherm en sluit bij weggaan.
 */
@Component({
  selector: 'app-websocket-test',
  imports: [FfButton, FfFormField, FfPanel, FfTextInput, Icon, PageHeader, RouterLink, StatusChip],
  template: `
    <wf-page-header
      heading="WebSocket Test"
      context="Check whether live updates work: Frank sends a test message back via the WebSocket."
    >
      <wf-status-chip secondary [tone]="tones[state()]">{{ labels[state()] }}</wf-status-chip>
      @if (state() === 'connected') {
        <button primary ff-button variant="secondary" (click)="disconnect()">
          Close connection
        </button>
      } @else {
        <button primary ff-button (click)="connect()" [disabled]="state() === 'connecting'">
          <wf-icon name="link" [size]="16" />Connect
        </button>
      }
    </wf-page-header>
    <p class="back">
      <a routerLink="/advanced"><wf-icon name="back" [size]="16" />To Advanced</a>
    </p>
    <form
      ff-panel
      padding="lg"
      class="tool-form"
      novalidate
      (submit)="$event.preventDefault(); push()"
    >
      <ff-form-field label="Test message">
        <input
          ff-input
          type="text"
          autocomplete="off"
          [value]="message()"
          (input)="message.set($any($event.target).value)"
        />
      </ff-form-field>
      <div class="form-actions">
        <button ff-button type="submit" [disabled]="state() !== 'connected' || !message().trim()">
          <wf-icon name="upload" [size]="16" />Send
        </button>
      </div>
    </form>
    <section ff-panel padding="lg" class="result-card" aria-labelledby="ws-log">
      <div class="result-card__head"><h2 id="ws-log">Log</h2></div>
      <!-- Eigen <pre>: ff-code-block is een region zonder role="log"/aria-live voor een lopend logboek. -->
      <pre
        class="socket-log"
        tabindex="0"
        role="log"
        aria-live="polite"
        aria-label="WebSocket log"
        >{{
          log().join(
            '
'
          ) || 'No connection yet.'
        }}</pre>
    </section>
  `,
  styleUrl: './advanced.css',
})
export class WebsocketTest {
  private readonly frank = inject(FrankApi);
  private socket: WebSocket | null = null;

  readonly state = signal<SocketState>('idle');
  readonly message = signal('');
  readonly log = signal<string[]>([]);
  readonly labels: Record<SocketState, string> = {
    idle: 'Not connected',
    connecting: 'Connecting…',
    connected: 'Connected',
    closed: 'Closed',
    error: 'Error',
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
    this.write('Connecting to ' + url);
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.state.set('error');
      this.write('WebSocket could not be opened.');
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
            'Connected' + (frame.headers['user-name'] ? ' as ' + frame.headers['user-name'] : ''),
          );
          socket.send(stompFrame('SUBSCRIBE', { id: 'console-test', destination: '/event/test' }));
        } else if (frame.command === 'MESSAGE') {
          this.write('Received on ' + (frame.headers['destination'] ?? '?') + ': ' + frame.body);
        } else if (frame.command === 'ERROR') {
          this.write('Error from the server: ' + (frame.headers['message'] ?? frame.body));
        }
      }
    };
    socket.onerror = () => {
      this.state.set('error');
      this.write('WebSocket error. Check whether the console may use the WebSocket.');
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.state() !== 'error') this.state.set('closed');
      this.write('Connection closed (' + event.code + ')');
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
    this.write('Sent to /debug: ' + text);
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
    this.write('Connection closed');
  }

  private write(line: string): void {
    const time = new Date().toLocaleTimeString('en-GB');
    this.log.update((lines) => [...lines.slice(-199), `${time}  ${line}`]);
  }
}
