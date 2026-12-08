/**
 * What every broker's private stream shares: noticing it has gone silent, deciding it is down,
 * and the message that tells the app. No broker requests are made for any of it.
 */
import type WebSocket from 'ws';

export const SILENCE_CHECK_MS = 10_000;
export const HANDSHAKE_TIMEOUT_MS = 10_000;
/** A drop that the first retry repairs is not worth a notice. */
const FAILURES_BEFORE_DOWN = 2;

export interface AccountDown {
  event: 'accountDown' | 'accountUp';
  /** Broker id, as the app lists it. */
  exchange: string;
  reason: string;
  accountId?: string;
  connectionId?: string;
}

export function accountDown(exchange: string, reason: string, whose: { accountId?: string; connectionId?: string } = {}): AccountDown {
  return { event: 'accountDown', exchange, reason, ...whose };
}

export function accountUp(exchange: string, whose: { accountId?: string; connectionId?: string } = {}): Omit<AccountDown, 'reason'> {
  return { event: 'accountUp', exchange, ...whose };
}

/**
 * Pings an open socket and drops it when nothing at all comes back until the next ping, so a
 * connection that died without closing (VPN switch) is retried. Returns how to stop.
 */
export function dropWhenSilent(socket: WebSocket, ping: () => void, everyMs = SILENCE_CHECK_MS): () => void {
  let heard = true;
  const mark = () => { heard = true; };
  socket.on('message', mark);
  const timer = setInterval(() => {
    if (!heard) { socket.terminate(); return; }
    heard = false;
    ping();
  }, everyMs);
  return () => { clearInterval(timer); socket.off('message', mark); };
}

/**
 * Reports a stream as down once: when the broker refuses it, or it stays unreachable.
 * `recovered` is called when a stream reported down is working again.
 */
export function downTracker(report: (reason: string) => void, recovered?: () => void) {
  let failures = 0;
  let told = false;
  const refused = (reason: string) => {
    if (told) return;
    told = true;
    report(reason);
  };
  return {
    refused,
    lost(reason: string): void { if (++failures >= FAILURES_BEFORE_DOWN) refused(reason); },
    up(): void {
      if (told) recovered?.();
      failures = 0;
      told = false;
    },
    /** Closed on purpose: forget, without calling it recovered. */
    reset(): void { failures = 0; told = false; },
  };
}
