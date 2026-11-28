import type { ViewOnlyMarket } from '../../utils/viewOnly';

/** One executed trade from an exchange's public trade stream. */
export interface FeedTrade {
  price: number;
  size: number;
  timestampMs: number;
}

export interface ParsedTrade {
  /** Same key that was used to subscribe (see FeedSpec.subscribeKey). */
  key: string;
  trade: FeedTrade;
}

/** Everything that differs between exchanges' public trade websockets. */
export interface FeedSpec {
  url(market: ViewOnlyMarket): string;
  /** Key identifying an instrument in this exchange's messages. Defaults to the native symbol. */
  subscribeKey?(nativeSymbol: string): string;
  subscribeMessage(key: string, market: ViewOnlyMarket): unknown;
  unsubscribeMessage?(key: string, market: ViewOnlyMarket): unknown;
  /** Turn one raw frame into trades. Return [] for acks, heartbeats and anything else. */
  parse(raw: string): ParsedTrade[];
  heartbeat?: { intervalMs: number; message: () => unknown };
  /**
   * Subscribe several instruments in one message. Exchanges that cap incoming
   * messages per second (Binance spot: 5/s) drop the socket when a watchlist
   * subscribes symbol-by-symbol, so batching is strongly preferred where supported.
   */
  batch?: {
    maxKeys: number;
    subscribe(keys: string[], market: ViewOnlyMarket): unknown;
    unsubscribe?(keys: string[], market: ViewOnlyMarket): unknown;
  };
  /** Max outgoing messages per second the exchange tolerates on one socket. */
  maxMessagesPerSec?: number;
}

type TradeHandler = (trade: FeedTrade) => void;
type StateListener = (state: 'connected' | 'reconnecting' | 'disconnected') => void;

const DEFAULT_MAX_MESSAGES_PER_SEC = 4;
const BACKOFF_START_MS = 1_000;
const BACKOFF_MAX_MS = 15_000;
/** How long a socket with no subscriptions stays open before it is closed. */
const IDLE_CLOSE_MS = 3_000;

/**
 * One reconnecting websocket per (exchange, market), shared by every chart that
 * watches an instrument on it. Subscriptions are reference-counted and are
 * re-sent automatically after a reconnect.
 */
export class WsFeed {
  private ws: WebSocket | null = null;
  private subs = new Map<string, Set<TradeHandler>>();
  private stateListeners = new Set<StateListener>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private backoff = BACKOFF_START_MS;
  private closedByUs = false;
  /** Subscribe / unsubscribe keys collected this tick, sent together in as few messages as possible. */
  private pendingSub = new Set<string>();
  private pendingUnsub = new Set<string>();
  private flushScheduled = false;
  /** Outgoing messages, paced to the exchange's per-second limit. */
  private outbox: string[] = [];
  private outboxTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly spec: FeedSpec;
  private readonly market: ViewOnlyMarket;

  constructor(spec: FeedSpec, market: ViewOnlyMarket) {
    this.spec = spec;
    this.market = market;
  }

  subscribe(nativeSymbol: string, handler: TradeHandler): () => void {
    const key = this.spec.subscribeKey?.(nativeSymbol) ?? nativeSymbol;
    this.cancelIdleClose();
    let handlers = this.subs.get(key);
    if (!handlers) {
      handlers = new Set();
      this.subs.set(key, handlers);
      this.queueChange(key, true);
    }
    handlers.add(handler);
    this.ensureOpen();

    return () => {
      const set = this.subs.get(key);
      if (!set) return;
      set.delete(handler);
      if (set.size === 0) {
        this.subs.delete(key);
        this.queueChange(key, false);
        if (this.subs.size === 0) this.scheduleIdleClose();
      }
    };
  }

  /** Collect subscription changes made in the same tick so a whole watchlist goes out in a few messages. */
  private queueChange(key: string, subscribe: boolean): void {
    if (subscribe) {
      if (!this.pendingUnsub.delete(key)) this.pendingSub.add(key);
    } else if (!this.pendingSub.delete(key)) {
      this.pendingUnsub.add(key);
    }
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    queueMicrotask(() => {
      this.flushScheduled = false;
      if (!this.isOpen()) {
        // onopen subscribes everything in `subs`; nothing to unsubscribe on a fresh socket.
        this.pendingSub.clear();
        this.pendingUnsub.clear();
        return;
      }
      const subs = [...this.pendingSub];
      const unsubs = [...this.pendingUnsub];
      this.pendingSub.clear();
      this.pendingUnsub.clear();
      if (unsubs.length) this.sendKeys(unsubs, false);
      if (subs.length) this.sendKeys(subs, true);
    });
  }

  /** Send (un)subscriptions for many keys — batched when the exchange supports it, otherwise one per key. */
  private sendKeys(keys: string[], subscribe: boolean): void {
    const { batch } = this.spec;
    const batchFn = subscribe ? batch?.subscribe : batch?.unsubscribe;
    if (batch && batchFn) {
      for (let i = 0; i < keys.length; i += batch.maxKeys) {
        this.send(batchFn(keys.slice(i, i + batch.maxKeys), this.market));
      }
      return;
    }
    const single = subscribe ? this.spec.subscribeMessage : this.spec.unsubscribeMessage;
    if (!single) return;
    keys.forEach((k) => this.send(single(k, this.market)));
  }

  /**
   * Close the socket only after it has had no subscriptions for IDLE_CLOSE_MS.
   * Switching a chart's symbol or layout unsubscribes and resubscribes within
   * the same moment; closing right away would tear down a socket that is often
   * still connecting ("closed before the connection is established") and open a new one.
   */
  private scheduleIdleClose(): void {
    this.cancelIdleClose();
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.subs.size === 0) this.close();
    }, IDLE_CLOSE_MS);
  }

  private cancelIdleClose(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  onState(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    return () => { this.stateListeners.delete(listener); };
  }

  isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  private emitState(state: 'connected' | 'reconnecting' | 'disconnected'): void {
    this.stateListeners.forEach((l) => l(state));
  }

  /** Paced send: never exceeds the exchange's per-second message limit. */
  private send(msg: unknown): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return; // queued implicitly: onopen re-sends all subs
    this.outbox.push(typeof msg === 'string' ? msg : JSON.stringify(msg));
    if (!this.outboxTimer) this.drainOutbox();
  }

  private drainOutbox(): void {
    this.outboxTimer = null;
    const msg = this.outbox.shift();
    if (msg === undefined) return;
    if (this.ws?.readyState !== WebSocket.OPEN) { this.outbox = []; return; }
    this.ws.send(msg);
    const perSec = this.spec.maxMessagesPerSec ?? DEFAULT_MAX_MESSAGES_PER_SEC;
    this.outboxTimer = setTimeout(() => this.drainOutbox(), Math.ceil(1000 / perSec));
  }

  private clearOutbox(): void {
    if (this.outboxTimer) clearTimeout(this.outboxTimer);
    this.outboxTimer = null;
    this.outbox = [];
  }

  private ensureOpen(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    if (this.reconnectTimer) return;
    this.open();
  }

  private open(): void {
    this.closedByUs = false;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.spec.url(this.market));
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    // Every handler ignores a socket that is no longer current. Without this, a
    // socket closed by us (last unsubscribe) whose close event lands after a quick
    // re-subscribe opened a new one would look like a dropped connection: it would
    // null out the new socket, schedule a reconnect and make every chart reload.
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.backoff = BACKOFF_START_MS;
      this.pendingSub.clear();
      this.pendingUnsub.clear();
      if (this.subs.size) this.sendKeys([...this.subs.keys()], true);
      const hb = this.spec.heartbeat;
      if (hb) {
        this.heartbeatTimer = setInterval(() => this.send(hb.message()), hb.intervalMs);
      }
      this.emitState('connected');
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      if (typeof ev.data !== 'string') return;
      let parsed: ParsedTrade[];
      try {
        parsed = this.spec.parse(ev.data);
      } catch {
        return; // malformed frame — never let one bad message kill the feed
      }
      for (const { key, trade } of parsed) {
        const handlers = this.subs.get(key);
        if (!handlers) continue;
        handlers.forEach((h) => h(trade));
      }
    };

    ws.onclose = () => {
      if (this.ws !== ws) return; // stale socket — close() already reported it
      this.stopHeartbeat();
      this.clearOutbox();
      this.ws = null;
      if (this.closedByUs || this.subs.size === 0) {
        this.emitState('disconnected');
        return;
      }
      this.emitState('reconnecting');
      this.scheduleReconnect();
    };

    ws.onerror = () => { /* onclose follows and handles the retry */ };
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.subs.size > 0) this.open();
    }, this.backoff);
    this.backoff = Math.min(this.backoff * 2, BACKOFF_MAX_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  private close(): void {
    this.closedByUs = true;
    this.cancelIdleClose();
    this.stopHeartbeat();
    this.clearOutbox();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const wasOpen = this.ws !== null;
    this.ws?.close();
    this.ws = null; // its onclose now sees a stale socket and does nothing
    if (wasOpen) this.emitState('disconnected');
  }
}
