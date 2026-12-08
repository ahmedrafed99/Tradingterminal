/**
 * Notices a connection that stops working while the app is open (VPN switch, expired key,
 * server restart). It only changes the connection's status: the screens using that broker
 * say so themselves. A failed connection is not retried: the user reconnects it.
 */
import { useEffect } from 'react';
import { useStore } from '../store/useStore';
import { authService } from '../services/authService';
import { reconnect } from '../services/reconnect';
import { IS_DEMO } from '../adapters/demo/index';

export const HEALTH_CHECK_MS = 60_000;
/** One failed check may be a hiccup. */
export const FAILURES_BEFORE_DOWN = 2;

export function startConnectionHealth(): () => void {
  const failures = new Map<string, number>();
  let checking = false;

  const check = async () => {
    const live = () => useStore.getState().connections.filter((c) => c.status === 'connected');
    const asked = new Set(live().map((c) => c.id));
    // Nothing is asked while the app is not on screen
    if (checking || asked.size === 0 || globalThis.document?.visibilityState === 'hidden') return;
    checking = true;
    try {
      const health = await authService.health();
      for (const conn of live()) {
        if (!asked.has(conn.id)) continue; // connected while we were asking
        const answer = health[conn.id];
        if (answer?.ok) { failures.delete(conn.id); continue; }
        const count = (failures.get(conn.id) ?? 0) + 1;
        failures.set(conn.id, count);
        if (count < FAILURES_BEFORE_DOWN) continue;
        failures.delete(conn.id);
        // No answer at all: the server no longer holds it, so sign in again right away
        if (!answer) reconnect(conn);
        else useStore.getState().updateConnection(conn.id, { status: 'error', errorMessage: answer.reason });
      }
    } catch {
      // The app's own server is unreachable, which says nothing about the brokers
    } finally {
      checking = false;
    }
  };

  const timer = setInterval(check, HEALTH_CHECK_MS);
  globalThis.addEventListener?.('online', check);
  return () => {
    clearInterval(timer);
    globalThis.removeEventListener?.('online', check);
  };
}

export function useConnectionHealth(): void {
  useEffect(() => (IS_DEMO ? undefined : startConnectionHealth()), []);
}
