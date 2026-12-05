/**
 * Tick Aggregator — builds candles from live quote ticks forwarded by the frontend.
 *
 * Each signed-in user's browser pushes quote ticks over a WebSocket. Ticks from a
 * user only ever build candles for, and evaluate, that user's own conditions — so
 * one user can't feed fake prices into someone else's conditions.
 *
 * One in-progress candle is kept per (user, contractId, timeframe). When the clock
 * rolls into a new candle period, the previous candle's close is sent to
 * evaluateBar() — zero delay.
 *
 * Falls back to REST polling (barAggregator) for users with no browser connected.
 *
 * Boundary timers: in addition to detecting bar close from the first new-period
 * tick, we schedule a setTimeout aligned to the candle boundary (+ 250ms buffer).
 * This mirrors the CountdownPrimitive's Date.now() math and fires ~250ms after
 * bar close regardless of when the next exchange tick arrives — eliminating the
 * 1–3s delay caused by waiting for the exchange to start printing a new period.
 * Dedup prevents double-evaluation if both paths fire for the same candle.
 */

import type { WebSocket } from 'ws';
import * as store from './conditionStore';
import { CONDITION_TIMEFRAMES } from './triggerConditions';
import { evaluateBar } from './conditionEngine';

// ---------------------------------------------------------------------------
// Candle state
// ---------------------------------------------------------------------------

interface Candle {
  open: number;
  high: number;
  low: number;
  close: number;
  periodStart: number; // candle start (epoch seconds)
}

// Key: `${userId}|${contractId}|${timeframe}`, Value: current building candle
const candles = new Map<string, Candle>();

// Last completed candle close per key — saved when a candle rolls over so the
// boundary timer can still access it even after the candle map is replaced.
const prevCompleted = new Map<string, { close: number; periodStart: number }>();

// Dedup: tracks the periodStart (seconds) of the last evaluated candle per key.
const lastEvaluated = new Map<string, number>();

// Active boundary timers per key
const boundaryTimers = new Map<string, ReturnType<typeof setTimeout>>();

// Connected frontend WebSocket clients → the user each belongs to
const clients = new Map<WebSocket, number>();

// How long after candle boundary to fire evaluation (ms).
const EVAL_BUFFER_MS = 250;

// Timeframe → period in seconds
const PERIOD_SEC: Record<string, number> = Object.fromEntries(
  Object.entries(CONDITION_TIMEFRAMES).map(([label, tf]) => [label, tf.periodSec]),
);

function keyOf(userId: number, contractId: string, tf: string): string {
  return `${userId}|${contractId}|${tf}`;
}

// ---------------------------------------------------------------------------
// Core logic
// ---------------------------------------------------------------------------

function floorToPeriod(timestampSec: number, periodSec: number): number {
  return Math.floor(timestampSec / periodSec) * periodSec;
}

/**
 * Process a single quote tick from one user's browser.
 */
export function processTick(userId: number, contractId: string, price: number, timestampMs: number): void {
  // Timeframes with armed conditions of this user on this contract
  const timeframes = new Set<string>();
  for (const c of store.getArmed()) {
    if (c.userId === userId && c.contractId === contractId && PERIOD_SEC[c.timeframe]) {
      timeframes.add(c.timeframe);
    }
  }
  if (timeframes.size === 0) return;

  const tickSec = timestampMs / 1000;

  for (const tf of timeframes) {
    const periodSec = PERIOD_SEC[tf];
    const periodStart = floorToPeriod(tickSec, periodSec);
    const key = keyOf(userId, contractId, tf);
    const existing = candles.get(key);

    if (!existing) {
      candles.set(key, { open: price, high: price, low: price, close: price, periodStart });
      continue;
    }

    if (existing.periodStart === periodStart) {
      existing.high = Math.max(existing.high, price);
      existing.low = Math.min(existing.low, price);
      existing.close = price;
    } else {
      // New period — the old candle is closed.
      const closedClose = existing.close;
      const closedPeriodStart = existing.periodStart;

      prevCompleted.set(key, { close: closedClose, periodStart: closedPeriodStart });
      candles.set(key, { open: price, high: price, low: price, close: price, periodStart });

      // Dedup: skip if boundary timer already evaluated this candle
      if (lastEvaluated.get(key) === closedPeriodStart) {
        console.log(`[tickAggregator] Tick path: candle already evaluated by boundary timer ${contractId} ${tf}`);
        continue;
      }
      lastEvaluated.set(key, closedPeriodStart);

      const barCloseIso = new Date((closedPeriodStart + periodSec) * 1000).toISOString();
      console.log(`[tickAggregator] Tick close: ${contractId} ${tf} close=${closedClose} @ period ${new Date(closedPeriodStart * 1000).toISOString()}`);
      evaluateBar(userId, contractId, tf, closedClose, barCloseIso).catch((err) => {
        console.error(`[tickAggregator] evaluateBar error:`, err instanceof Error ? err.message : err);
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Boundary timers — Date.now() aligned, mirrors CountdownPrimitive math
// ---------------------------------------------------------------------------

function scheduleBoundaryTimer(userId: number, contractId: string, tf: string, periodSec: number): void {
  const key = keyOf(userId, contractId, tf);

  const existing = boundaryTimers.get(key);
  if (existing) clearTimeout(existing);

  const nowMs = Date.now();
  const periodMs = periodSec * 1000;
  const nextBoundaryMs = Math.ceil(nowMs / periodMs) * periodMs;

  // The period that is about to close (starts periodSec before the boundary)
  const closingPeriodStartSec = (nextBoundaryMs - periodMs) / 1000;

  const delay = nextBoundaryMs - nowMs + EVAL_BUFFER_MS;

  const timer = setTimeout(() => {
    boundaryTimers.delete(key);

    // Only evaluate while this user's browser is still connected
    if (!hasLiveClients(userId)) return;

    if (lastEvaluated.get(key) === closingPeriodStartSec) {
      console.log(`[tickAggregator] Boundary timer: already evaluated by tick path ${contractId} ${tf}`);
    } else {
      // Prefer current candle if still same period, otherwise the just-completed one
      const candle = candles.get(key);
      let closePrice: number | null = null;

      if (candle && candle.periodStart === closingPeriodStartSec) {
        closePrice = candle.close;
      } else {
        const prev = prevCompleted.get(key);
        if (prev && prev.periodStart === closingPeriodStartSec) closePrice = prev.close;
      }

      if (closePrice !== null) {
        lastEvaluated.set(key, closingPeriodStartSec);
        const barCloseIso = new Date(nextBoundaryMs).toISOString();
        console.log(`[tickAggregator] Boundary eval: ${contractId} ${tf} close=${closePrice} (${EVAL_BUFFER_MS}ms after boundary)`);
        evaluateBar(userId, contractId, tf, closePrice, barCloseIso).catch((err) => {
          console.error(`[tickAggregator] boundary evaluateBar error:`, err instanceof Error ? err.message : err);
        });
      } else {
        console.log(`[tickAggregator] Boundary timer: no candle data for ${contractId} ${tf} — skipping`);
      }
    }

    // Chain: schedule the next boundary
    if (hasLiveClients(userId)) scheduleBoundaryTimer(userId, contractId, tf, periodSec);
  }, delay);

  boundaryTimers.set(key, timer);
}

/**
 * Start or refresh boundary timers for every armed (user, contractId, timeframe)
 * whose user has a browser connected. Call when a browser connects or conditions change.
 */
export function refreshBoundaryTimers(): void {
  const activeKeys = new Set<string>();

  for (const c of store.getArmed()) {
    const periodSec = PERIOD_SEC[c.timeframe];
    if (!periodSec || c.userId == null || !hasLiveClients(c.userId)) continue;
    const key = keyOf(c.userId, c.contractId, c.timeframe);
    activeKeys.add(key);
    if (!boundaryTimers.has(key)) scheduleBoundaryTimer(c.userId, c.contractId, c.timeframe, periodSec);
  }

  // Cancel timers for pairs that are no longer armed or whose user left
  for (const [key, timer] of boundaryTimers) {
    if (!activeKeys.has(key)) {
      clearTimeout(timer);
      boundaryTimers.delete(key);
    }
  }
}

// ---------------------------------------------------------------------------
// WebSocket client management
// ---------------------------------------------------------------------------

// Prune stale candle entries every 5 minutes
setInterval(() => pruneStale(), 5 * 60 * 1000).unref();

/** Most ticks accepted per client per second — a flood is dropped, not processed. */
const MAX_TICKS_PER_SEC = 200;

export function addClient(ws: WebSocket, userId: number): void {
  clients.set(ws, userId);
  console.log(`[tickAggregator] Frontend connected (${clients.size} client(s))`);

  refreshBoundaryTimers();

  let windowStart = Date.now();
  let count = 0;

  ws.on('message', (data) => {
    const now = Date.now();
    if (now - windowStart >= 1000) { windowStart = now; count = 0; }
    if (++count > MAX_TICKS_PER_SEC) return;
    try {
      const msg = JSON.parse(data.toString());
      // Expected format: { contractId: string, price: number, timestamp: number }
      if (typeof msg.contractId === 'string' && Number.isFinite(msg.price) && Number.isFinite(msg.timestamp)) {
        processTick(userId, msg.contractId, msg.price, msg.timestamp);
      }
    } catch {
      // Ignore malformed messages
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    console.log(`[tickAggregator] Frontend disconnected (${clients.size} client(s))`);
    refreshBoundaryTimers(); // drops this user's timers if it was their last browser
  });
}

/** Whether this user's browser is forwarding ticks (barAggregator skips polling for them). */
export function hasLiveClients(userId: number): boolean {
  for (const uid of clients.values()) if (uid === userId) return true;
  return false;
}

/** Clear all candle state */
export function clear(): void {
  candles.clear();
  prevCompleted.clear();
  lastEvaluated.clear();
  for (const timer of boundaryTimers.values()) clearTimeout(timer);
  boundaryTimers.clear();
}

/** Remove candle entries for conditions no longer armed */
export function pruneStale(): void {
  const activeKeys = new Set<string>();
  for (const c of store.getArmed()) {
    if (PERIOD_SEC[c.timeframe] && c.userId != null) activeKeys.add(keyOf(c.userId, c.contractId, c.timeframe));
  }
  for (const map of [candles, prevCompleted, lastEvaluated] as Map<string, unknown>[]) {
    for (const key of map.keys()) if (!activeKeys.has(key)) map.delete(key);
  }
}
