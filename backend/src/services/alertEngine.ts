/**
 * Price Alert Engine — runs continuously on the server, independent of the browser.
 *
 * Every POLL_MS it:
 *   1. expires alerts past their `expiresAt`
 *   2. fetches the live price once per instrument with cross alerts and fires
 *      any `crosses_above` / `crosses_below` whose level was crossed since the
 *      previous poll
 *   3. once per completed bar (per instrument + timeframe with close alerts)
 *      fetches the finished bar and fires any `closes_above` / `closes_below`
 *
 * Condition semantics live in triggerConditions.ts (shared with conditional orders).
 *
 * Repeat:
 *   once       → status becomes 'triggered' after the first fire
 *   every_time → stays active; fires at most once per bar of its timeframe
 *
 * Fired alerts are pushed over SSE (GET /alerts/events) to the owner's
 * browser sessions and emitted on `alertEvents` for other server listeners.
 */

import { EventEmitter } from 'events';
import type { Response } from 'express';
import * as store from './alertStore';
import { fetchRecentBars, SourceUnavailableError, type SourceBar } from './marketBarSource';
import {
  barStartSec,
  isCloseCondition,
  isCloseConditionMet,
  isCrossCondition,
  isCrossConditionMet,
  parseTimeframe,
  type TimeframeSpec,
} from './triggerConditions';
import type { Alert, AlertFiredEvent } from '../types/alert';

/** Poll cadence for live price (cross alerts) and bar-close checks. */
const POLL_MS = Number(process.env.ALERT_POLL_MS) || 5_000;
/** Wait this long after a bar boundary before reading the finished bar (lets the exchange finalise it). */
const BAR_SETTLE_MS = Number(process.env.ALERT_BAR_SETTLE_MS) || 2_000;
/** Timeframe used to read the live price — the smallest bar every source supports. */
const LIVE_PRICE_TF: TimeframeSpec = parseTimeframe('1m')!;
/** While waiting for a finished bar, retry every period / this (clamped to POLL_MS … CLOSE_RETRY_MAX_MS). */
const CLOSE_RETRY_DIVISOR = 60;
const CLOSE_RETRY_MAX_MS = Number(process.env.ALERT_CLOSE_RETRY_MAX_MS) || 60_000;
/** Start looking for a finished bar this fraction of a period before its expected end (short sessions). */
const CLOSE_EARLY_DIVISOR = 12;

// ---------------------------------------------------------------------------
// Event delivery
// ---------------------------------------------------------------------------

export type AlertEventName = 'fired' | 'updated' | 'deleted';

/** In-process event bus — e.g. for Telegram or other notifiers. */
export const alertEvents = new EventEmitter();

interface SseClient { res: Response; userId: number }
const sseClients = new Set<SseClient>();

export function addSSEClient(res: Response, userId: number): void {
  const client: SseClient = { res, userId };
  sseClients.add(client);
  const cleanup = () => sseClients.delete(client);
  res.on('close', cleanup);
  res.on('error', cleanup);
}

/** Push an event to every browser session of the alert's owner. */
export function emit(event: AlertEventName, alert: Alert, data: unknown = alert): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of sseClients) {
    if (c.userId === alert.userId) c.res.write(payload);
  }
  alertEvents.emit(event, data);
}

// Keep proxies from closing idle SSE streams.
const heartbeat = setInterval(() => {
  for (const c of sseClients) c.res.write(': ping\n\n');
}, 25_000);
heartbeat.unref();

// ---------------------------------------------------------------------------
// Firing
// ---------------------------------------------------------------------------

function fire(alert: Alert, price: number, barSec: number): void {
  const firedAt = new Date().toISOString();
  const updated = store.update(alert.id, {
    status: alert.repeat === 'once' ? 'triggered' : 'active',
    triggerCount: alert.triggerCount + 1,
    lastTriggeredAt: firedAt,
    lastTriggerPrice: price,
    lastFiredBarSec: barSec,
  });
  if (!updated) return;
  console.log(`[alertEngine] FIRED ${alert.id}: ${alert.contractId} ${alert.conditionType} ${alert.triggerPrice} @ ${price} (${alert.timeframe}, ${alert.repeat})`);
  const event: AlertFiredEvent = { alert: updated, price, firedAt };
  emit('fired', updated, event);
}

/** 'every_time' alerts fire at most once per bar of their timeframe. */
function alreadyFiredThisBar(alert: Alert, barSec: number): boolean {
  return alert.lastFiredBarSec === barSec;
}

// ---------------------------------------------------------------------------
// Cross alerts — live price vs previous observation
// ---------------------------------------------------------------------------

/** Last live observation per instrument: price + the 1m bars' highs/lows seen so far. */
interface PriceObservation {
  price: number;
  bars: Map<number, { h: number; l: number }>;
}
const lastObservation = new Map<string, PriceObservation>();

/**
 * Extremes reached since the previous observation. A bar seen before only counts
 * if its high/low moved since then; a new bar counts in full. This catches spikes
 * between polls without re-using highs/lows from before the previous poll.
 */
function reachedSince(prev: PriceObservation, bars: SourceBar[], price: number): { low: number; high: number } {
  let low = price;
  let high = price;
  for (const b of bars) {
    const seen = prev.bars.get(b.startSec);
    if (!seen || b.h > seen.h) high = Math.max(high, b.h);
    if (!seen || b.l < seen.l) low = Math.min(low, b.l);
  }
  return { low, high };
}

/** Broker prices for these alerts may only come through their owners' own connections. */
function ownersOf(alerts: Alert[]): number[] {
  return [...new Set(alerts.map((a) => a.userId))];
}

async function checkCrosses(contractId: string, alerts: Alert[]): Promise<void> {
  const bars = await fetchRecentBars(contractId, LIVE_PRICE_TF, 2, true, ownersOf(alerts));
  const price = bars[bars.length - 1]?.c;
  if (price == null) return;

  const prev = lastObservation.get(contractId);
  lastObservation.set(contractId, {
    price,
    bars: new Map(bars.map((b) => [b.startSec, { h: b.h, l: b.l }])),
  });
  if (!prev) return; // first observation — nothing to compare against yet

  const { low, high } = reachedSince(prev, bars, price);
  const nowMs = Date.now();
  for (const alert of alerts) {
    if (!isCrossCondition(alert.conditionType)) continue;
    const tf = parseTimeframe(alert.timeframe);
    if (!tf) continue;
    if (!isCrossConditionMet(alert.conditionType, alert.triggerPrice, prev.price, low, high)) continue;
    const barSec = barStartSec(nowMs, tf.periodSec);
    if (alreadyFiredThisBar(alert, barSec)) continue;
    // Report the furthest price reached past the level (a wick if the live price came back).
    fire(alert, alert.conditionType === 'crosses_above' ? high : low, barSec);
  }
}

// ---------------------------------------------------------------------------
// Close alerts — once per completed bar
// ---------------------------------------------------------------------------

/**
 * Per "contractId|timeframe": the newest finished bar already evaluated, and when to look again.
 * Bar times come from the source itself, so exchanges whose day/week doesn't start at
 * midnight UTC (Monday weeks, futures sessions) are handled without guessing their alignment.
 */
interface CloseCursor { lastStartSec: number | null; nextCheckMs: number }
const closeCursors = new Map<string, CloseCursor>();

/**
 * When to look for the bar after the one starting at `lastStartSec`.
 * Its expected end is one period later; sessions can end earlier than that (futures
 * days are 23h), so polling starts a little before (1/CLOSE_EARLY_DIVISOR of a period),
 * always includes the exact expected end, and keeps retrying while the bar is late
 * or the market is closed.
 */
function nextCloseCheckMs(now: number, lastStartSec: number | null, periodSec: number): number {
  const retryMs = Math.min(Math.max((periodSec * 1000) / CLOSE_RETRY_DIVISOR, POLL_MS), CLOSE_RETRY_MAX_MS);
  if (lastStartSec == null) return now + retryMs;
  const expectedEndMs = (lastStartSec + 2 * periodSec) * 1000 + BAR_SETTLE_MS;
  const windowOpensMs = expectedEndMs - (periodSec * 1000) / CLOSE_EARLY_DIVISOR;
  if (now < windowOpensMs) return windowOpensMs;
  return now < expectedEndMs ? Math.min(now + retryMs, expectedEndMs) : now + retryMs;
}

async function checkCloses(contractId: string, timeframe: string, alerts: Alert[]): Promise<void> {
  const tf = parseTimeframe(timeframe);
  if (!tf) return;

  const key = `${contractId}|${timeframe}`;
  const now = Date.now();
  const cursor = closeCursors.get(key);
  if (cursor && now < cursor.nextCheckMs) return;

  const bars = await fetchRecentBars(contractId, tf, 3, false, ownersOf(alerts));
  // A bar that ended moments ago may not be final at the exchange yet — wait out the settle time.
  const settledBefore = (now - BAR_SETTLE_MS) / 1000;
  const bar = bars.filter((b) => b.startSec + tf.periodSec <= settledBefore).at(-1);

  const last = cursor?.lastStartSec ?? null;
  if (!bar || (last != null && bar.startSec <= last)) {
    // No new finished bar yet — keep the last one and try again.
    closeCursors.set(key, { lastStartSec: last, nextCheckMs: nextCloseCheckMs(now, last, tf.periodSec) });
    return;
  }

  closeCursors.set(key, { lastStartSec: bar.startSec, nextCheckMs: nextCloseCheckMs(now, bar.startSec, tf.periodSec) });

  const barEndMs = (bar.startSec + tf.periodSec) * 1000;
  for (const alert of alerts) {
    if (!isCloseCondition(alert.conditionType)) continue;
    // Only bars that closed after the alert was created count.
    if (barEndMs <= new Date(alert.createdAt).getTime()) continue;
    if (!isCloseConditionMet(alert.conditionType, alert.triggerPrice, bar.c)) continue;
    if (alreadyFiredThisBar(alert, bar.startSec)) continue;
    fire(alert, bar.c, bar.startSec);
  }
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------

function expireDue(): void {
  const now = Date.now();
  for (const a of store.getActive()) {
    if (a.expiresAt && new Date(a.expiresAt).getTime() <= now) {
      const updated = store.update(a.id, { status: 'expired' });
      if (updated) emit('updated', updated);
    }
  }
}

function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = out.get(k);
    if (list) list.push(item);
    else out.set(k, [item]);
  }
  return out;
}

function logError(scope: string, err: unknown): void {
  if (err instanceof SourceUnavailableError) return; // e.g. broker not connected — retried next poll
  console.error(`[alertEngine] ${scope}:`, err instanceof Error ? err.message : err);
}

async function tick(): Promise<void> {
  expireDue();
  const active = store.getActive();

  const crossAlerts = active.filter((a) => isCrossCondition(a.conditionType));
  const closeAlerts = active.filter((a) => isCloseCondition(a.conditionType));
  const tasks: Promise<void>[] = [];

  for (const [contractId, alerts] of groupBy(crossAlerts, (a) => a.contractId)) {
    tasks.push(checkCrosses(contractId, alerts).catch((err) => logError(`price ${contractId}`, err)));
  }
  for (const [key, alerts] of groupBy(closeAlerts, (a) => `${a.contractId}|${a.timeframe}`)) {
    const [contractId, timeframe] = [alerts[0].contractId, alerts[0].timeframe];
    tasks.push(checkCloses(contractId, timeframe, alerts).catch((err) => logError(`bar ${key}`, err)));
  }
  await Promise.all(tasks);

  pruneState(active);
}

/** Drop cached state for instruments that no longer have active alerts. */
function pruneState(active: Alert[]): void {
  const contracts = new Set(active.filter((a) => isCrossCondition(a.conditionType)).map((a) => a.contractId));
  for (const k of lastObservation.keys()) if (!contracts.has(k)) lastObservation.delete(k);
  const keys = new Set(active.map((a) => `${a.contractId}|${a.timeframe}`));
  for (const k of closeCursors.keys()) if (!keys.has(k)) closeCursors.delete(k);
}

let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;

function scheduleNext(): void {
  if (!running) return;
  timer = setTimeout(async () => {
    try {
      await tick();
    } catch (err) {
      logError('tick', err);
    }
    scheduleNext();
  }, POLL_MS);
}

export function start(): void {
  if (running) return;
  running = true;
  scheduleNext();
  console.log(`[alertEngine] Started (poll every ${POLL_MS}ms, ${store.getActive().length} active alert(s))`);
}

export function stop(): void {
  running = false;
  if (timer) clearTimeout(timer);
  timer = null;
  store.flushSync();
  console.log('[alertEngine] Stopped');
}
