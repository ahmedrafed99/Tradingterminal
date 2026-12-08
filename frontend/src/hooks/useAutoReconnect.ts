/**
 * Retries failed broker connections by itself, waiting longer after each failure,
 * and at once when the network comes back. Connections the user disconnected stay off.
 */
import { useEffect } from 'react';
import { useStore } from '../store/useStore';
import { reconnect } from '../services/reconnect';

export const RETRY_DELAYS_MS = [15_000, 30_000, 60_000, 120_000, 300_000];
const TICK_MS = 5_000;

export function startAutoReconnect(): () => void {
  const retries = new Map<string, { count: number; at: number }>();

  const check = (now: boolean) => {
    for (const conn of useStore.getState().connections) {
      if (conn.status === 'connected' || conn.status === 'disconnected') retries.delete(conn.id);
      if (conn.status !== 'error') continue;
      const entry = retries.get(conn.id) ?? { count: 0, at: Date.now() + RETRY_DELAYS_MS[0] };
      retries.set(conn.id, entry);
      if (!now && Date.now() < entry.at) continue;
      entry.count += 1;
      entry.at = Date.now() + RETRY_DELAYS_MS[Math.min(entry.count, RETRY_DELAYS_MS.length - 1)];
      reconnect(conn);
    }
  };

  const timer = setInterval(() => check(false), TICK_MS);
  const onOnline = () => check(true);
  globalThis.addEventListener?.('online', onOnline);
  return () => {
    clearInterval(timer);
    globalThis.removeEventListener?.('online', onOnline);
  };
}

export function useAutoReconnect(): void {
  useEffect(startAutoReconnect, []);
}
