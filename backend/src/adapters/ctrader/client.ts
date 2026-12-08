import WebSocket from 'ws';
import { downTracker, HANDSHAKE_TIMEOUT_MS } from '../shared/privateStream';
import { PT, HOSTS, type Env } from './protocol';

type Payload = Record<string, unknown>;
type EventHandler = (payloadType: number, payload: Payload) => void;

interface Pending {
  resolve: (p: Payload) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const REQUEST_TIMEOUT_MS = 20_000;
const HEARTBEAT_MS = 10_000;
// cTrader allows 5 history requests and 50 other requests per second on a connection
const HISTORY_GAP_MS = 250;
const REQUEST_GAP_MS = 25;
const HISTORY_REQUESTS = new Set<number>([PT.GET_TRENDBARS_REQ, PT.DEAL_LIST_REQ]);

/**
 * One JSON WebSocket to a cTrader Open API host (live or demo). Handles app
 * authorization, request/response matching, heartbeats and reconnects with backoff.
 * Account authorizations are re-sent after a reconnect via `onReady`.
 */
export class CtClient {
  private ws: WebSocket | null = null;
  private pending = new Map<string, Pending>();
  private handlers = new Set<EventHandler>();
  private readyHandlers = new Set<() => void>();
  private downHandlers = new Set<(reason: string) => void>();
  private upHandlers = new Set<() => void>();
  private down = downTracker(
    (reason) => { for (const h of this.downHandlers) h(reason); },
    () => { for (const h of this.upHandlers) h(); },
  );
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private backoff = 2000;
  private nextId = 1;
  private closedByUs = false;
  private opening: Promise<void> | null = null;
  ready = false;

  constructor(
    readonly env: Env,
    private readonly clientId: string,
    private readonly clientSecret: string,
  ) {}

  onEvent(h: EventHandler): () => void { this.handlers.add(h); return () => this.handlers.delete(h); }
  /** Fires after every (re)connect once the app is authorized. */
  onReady(h: () => void): () => void { this.readyHandlers.add(h); return () => this.readyHandlers.delete(h); }

  /** Fires once when the host stays unreachable. */
  onDown(h: (reason: string) => void): () => void { this.downHandlers.add(h); return () => this.downHandlers.delete(h); }

  /** Fires when a host reported down is reachable again. */
  onUp(h: () => void): () => void { this.upHandlers.add(h); return () => this.upHandlers.delete(h); }

  /** Open the socket (if needed) and authorize the app. Safe to call repeatedly. */
  open(): Promise<void> {
    if (this.ready) return Promise.resolve();
    if (this.opening) return this.opening;
    this.closedByUs = false;
    this.opening = new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(HOSTS[this.env], { handshakeTimeout: HANDSHAKE_TIMEOUT_MS });
      this.ws = ws;
      let settled = false;
      const fail = (e: Error) => { if (!settled) { settled = true; this.opening = null; reject(e); } };

      ws.on('open', async () => {
        try {
          await this.request(PT.APP_AUTH_REQ, { clientId: this.clientId, clientSecret: this.clientSecret });
          this.ready = true;
          this.down.up();
          this.backoff = 2000;
          this.heartbeat = setInterval(() => this.sendRaw(PT.HEARTBEAT, {}), HEARTBEAT_MS);
          settled = true;
          this.opening = null;
          resolve();
          for (const h of this.readyHandlers) h();
        } catch (e) { fail(e instanceof Error ? e : new Error(String(e))); ws.close(); }
      });
      ws.on('message', (data) => this.onMessage(data.toString()));
      ws.on('error', (e) => fail(e));
      ws.on('close', () => {
        this.ready = false;
        if (this.heartbeat) { clearInterval(this.heartbeat); this.heartbeat = null; }
        for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(new Error('cTrader connection closed')); }
        this.pending.clear();
        fail(new Error('cTrader connection closed'));
        if (!this.closedByUs) {
          this.down.lost('cTrader could not be reached');
          this.reconnectTimer = setTimeout(() => { this.open().catch(() => {}); }, this.backoff);
          this.backoff = Math.min(this.backoff * 2, 60_000);
        }
      });
    });
    return this.opening;
  }

  close(): void {
    this.closedByUs = true;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    this.ws?.close();
    this.ws = null;
    this.ready = false;
  }

  /** Next free send time per limit class, so bursts are spread out instead of rejected. */
  private nextSlot = { history: 0, other: 0 };

  async request(payloadType: number, payload: Payload): Promise<Payload> {
    const history = HISTORY_REQUESTS.has(payloadType);
    const key = history ? 'history' : 'other';
    const now = Date.now();
    const at = Math.max(now, this.nextSlot[key]);
    this.nextSlot[key] = at + (history ? HISTORY_GAP_MS : REQUEST_GAP_MS);
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
    return this.send(payloadType, payload);
  }

  private send(payloadType: number, payload: Payload): Promise<Payload> {
    return new Promise((resolve, reject) => {
      if (this.ws?.readyState !== WebSocket.OPEN) { reject(new Error('cTrader not connected')); return; }
      const id = `r${this.nextId++}`;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`cTrader request ${payloadType} timed out`)); }, REQUEST_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ clientMsgId: id, payloadType, payload }));
    });
  }

  private sendRaw(payloadType: number, payload: Payload): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ payloadType, payload }));
  }

  private onMessage(raw: string): void {
    let msg: { clientMsgId?: string; payloadType: number; payload?: Payload };
    try { msg = JSON.parse(raw); } catch { return; }
    const payload = msg.payload ?? {};
    const pending = msg.clientMsgId ? this.pending.get(msg.clientMsgId) : undefined;
    if (pending && msg.clientMsgId) {
      this.pending.delete(msg.clientMsgId);
      clearTimeout(pending.timer);
      // A refused order comes back as an order-error event, not a generic error
      if (msg.payloadType === PT.ERROR_RES || msg.payloadType === PT.OA_ERROR_RES || msg.payloadType === PT.ORDER_ERROR_EVENT) {
        pending.reject(new Error(`cTrader: ${String(payload['errorCode'] ?? 'error')} ${String(payload['description'] ?? '')}`.trim()));
      } else {
        pending.resolve(payload);
      }
      return;
    }
    if (msg.payloadType === PT.HEARTBEAT) return;
    for (const h of this.handlers) h(msg.payloadType, payload);
  }
}
