/** One of OKX's WebSockets: signs in when asked, keeps itself alive and reconnects. */
import WebSocket from 'ws';
import { sign, type OkxState } from './client';

export interface OkxChannel {
  channel: string;
  instId?: string;
  instType?: string;
}

const PING_MS = 25_000;
const BACKOFF_START_MS = 2_000;
const BACKOFF_MAX_MS = 60_000;

export interface OkxSocketOptions {
  url: () => string;
  /** Account channels need the key; leave out for public prices. */
  login?: OkxState;
  /** What to follow, asked again after every reconnect. */
  channels: () => OkxChannel[];
  onData: (channel: OkxChannel, data: unknown[]) => void;
  onState?: (state: 'connected' | 'reconnecting') => void;
}

export function createSocket(options: OkxSocketOptions) {
  let socket: WebSocket | null = null;
  let ready = false;
  let backoff = BACKOFF_START_MS;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;

  const send = (op: string, args: unknown[]) => {
    if (socket?.readyState === WebSocket.OPEN && args.length) socket.send(JSON.stringify({ op, args }));
  };

  function subscribeAll(): void {
    ready = true;
    send('subscribe', options.channels());
    options.onState?.('connected');
  }

  function connect(): void {
    if (socket) return;
    const ws = new WebSocket(options.url());
    socket = ws;

    ws.on('open', () => {
      backoff = BACKOFF_START_MS;
      pingTimer = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send('ping'); }, PING_MS);
      const key = options.login;
      if (!key) return subscribeAll();
      const timestamp = String(Math.floor(Date.now() / 1000));
      send('login', [{
        apiKey: key.apiKey,
        passphrase: key.passphrase,
        timestamp,
        sign: sign(key.secretKey!, `${timestamp}GET/users/self/verify`),
      }]);
    });

    ws.on('message', (raw) => {
      const text = raw.toString();
      if (text === 'pong') return;
      try {
        const msg = JSON.parse(text) as { event?: string; code?: string; msg?: string; arg?: OkxChannel; data?: unknown[] };
        if (msg.event === 'login' && msg.code === '0') subscribeAll();
        else if (msg.event === 'error') console.warn('[OKX WS]', msg.code, msg.msg);
        else if (msg.arg && msg.data) options.onData(msg.arg, msg.data);
      } catch (err) {
        console.warn('[OKX WS] event error:', err instanceof Error ? err.message : err);
      }
    });

    ws.on('close', () => {
      if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
      socket = null;
      ready = false;
      options.onState?.('reconnecting');
      reconnectTimer = setTimeout(connect, backoff);
      backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
    });

    ws.on('error', (err) => console.error('[OKX WS] upstream error:', err.message));
  }

  return {
    connect,
    isReady: () => ready,
    subscribe: (channels: OkxChannel[]) => { if (ready) send('subscribe', channels); },
    unsubscribe: (channels: OkxChannel[]) => { if (ready) send('unsubscribe', channels); },
    close(): void {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      reconnectTimer = pingTimer = null;
      socket?.removeAllListeners();
      socket?.on('error', () => {});
      socket?.close();
      socket = null;
      ready = false;
      backoff = BACKOFF_START_MS;
    },
  };
}
