/**
 * Price Alert Engine — runs continuously on the server, independent of the browser.
 *
 * Every EVAL_MS it:
 *   1. expires alerts past their `expiresAt` (every POLL_MS)
 *   2. per instrument with cross alerts, reads the price window since the last look —
 *      from the live trade stream (livePriceHub), or, while the stream is down or
 *      hasn't seen a trade yet, from a REST poll at most every POLL_MS — and fires any
 *      `crosses_above` / `crosses_below` whose level was crossed in that window
 *   3. once per completed bar (per instrument + timeframe with close alerts)
 *      fetches the finished bar and fires any `closes_above` / `closes_below`
 *
 * Work and exchange traffic grow with the number of instruments watched, not alerts.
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
import * as livePrices from './livePriceHub';
import { fetchRecentBars, SourceUnavailableError, type SourceBar } from './marketBarSource';
import { getMarketDataAdapter } from '../adapters/registry';
import { parseContractId } from '../publicMarket/symbolService';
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

/** How often cross alerts are checked against the live stream. */
const EVAL_MS = Number(process.env.ALERT_EVAL_MS) || 1_000;
/** REST fallback cadence (stream down / no trade yet), expiry checks, and the fastest bar-close retry. */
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
  if (!updated) {
    store.evict(alert); // row is gone (account deleted) — stop evaluating it
    return;
  }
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

/**
 * Last observation per instrument: price, plus — when it came from a REST poll —
 * the 1m bars' highs/lows seen so far (empty when it came from the stream).
 */
interface PriceObservation {
  price: number;
  bars: Map<number, { h: number; l: number }>;
}
const lastObservation = new Map<string, PriceObservation>();
/** When each instrument was last polled over REST (fallback path only). */
const lastPollMs = new Map<string, number>();

/**
 * Extremes reached since the previous observation. A bar seen before only counts
 * if its high/low moved since then; a new bar counts in full. This catches spikes
 * between polls without re-using highs/lows from before the previous poll.
 * After a stream observation there are no bars to compare, so only the price counts.
 */
function reachedSince(prev: PriceObservation, bars: SourceBar[], price: number): { low: number; high: number } {
  let low = price;
  let high = price;
  if (prev.bars.size === 0) return { low, high };
  for (const b of bars) {
    const seen = prev.bars.get(b.startSec);
    if (!seen || b.h > seen.h) high = Math.max(high, b.h);
    if (!seen || b.l < seen.l) low = Math.min(low, b.l);
  }
  return { low, high };
}

function ownersOf(alerts: Iterable<Alert>): number[] {
  const out = new Set<number>();
  for (const a of alerts) out.add(a.userId);
  return [...out];
}

/** Broker prices for these alerts may only come through one of their owners' own connections. */
function mayUseBrokerData(contractId: string, alerts: Iterable<Alert>): boolean {
  return parseContractId(contractId) != null || getMarketDataAdapter(ownersOf(alerts)) != null;
}

/** Price window since the previous look — stream first, REST poll (throttled) as the fallback. */
async function observe(
  contractId: string,
  alerts: Alert[],
  now: number,
): Promise<{ price: number; low: number; high: number; bars: PriceObservation['bars'] } | null> {
  if (!mayUseBrokerData(contractId, alerts)) throw new SourceUnavailableError('Not connected to exchange');

  const streamed = livePrices.take(contractId);
  if (streamed) return { ...streamed, bars: new Map() };

  if (now - (lastPollMs.get(contractId) ?? 0) < POLL_MS) return null;
  lastPollMs.set(contractId, now);
  const bars = await fetchRecentBars(contractId, LIVE_PRICE_TF, 2, true, ownersOf(alerts));
  const price = bars[bars.length - 1]?.c;
  if (price == null) return null;
  const prev = lastObservation.get(contractId);
  const { low, high } = prev ? reachedSince(prev, bars, price) : { low: price, high: price };
  return { price, low, high, bars: new Map(bars.map((b) => [b.startSec, { h: b.h, l: b.l }])) };
}

async function checkCrosses(contractId: string, alerts: Alert[]): Promise<void> {
  const now = Date.now();
  const obs = await observe(contractId, alerts, now);
  if (!obs) return;

  const prev = lastObservation.get(contractId);
  lastObservation.set(contractId, { price: obs.price, bars: obs.bars });
  if (!prev) return; // first observation — nothing to compare against yet

  const { low, high } = obs;
  // Nothing traded beyond the previous price — no level can have been crossed.
  if (high <= prev.price && low >= prev.price) return;

  const nowMs = now;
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

let lastExpiryCheckMs = 0;

function expireDue(now: number): void {
  if (now - lastExpiryCheckMs < POLL_MS) return;
  lastExpiryCheckMs = now;
  const due: Alert[] = [];
  for (const alerts of store.getActiveByContract().values()) {
    for (const a of alerts.values()) {
      if (a.expiresAt && new Date(a.expiresAt).getTime() <= now) due.push(a);
    }
  }
  // Collected first: updating removes the alert from the index being iterated.
  for (const a of due) {
    const updated = store.update(a.id, { status: 'expired' });
    if (updated) emit('updated', updated);
  }
}

function logError(scope: string, err: unknown): void {
  if (err instanceof SourceUnavailableError) return; // e.g. broker not connected — retried next poll
  console.error(`[alertEngine] ${scope}:`, err instanceof Error ? err.message : err);
}

/** Live-stream subscriptions held for instruments with active cross alerts. */
const streamReleases = new Map<string, () => void>();

/** Follow exactly the instruments that have active cross alerts. */
function syncStreams(crossContracts: Set<string>): void {
  for (const id of crossContracts) {
    if (!streamReleases.has(id)) streamReleases.set(id, livePrices.watch(id));
  }
  for (const [id, release] of streamReleases) {
    if (!crossContracts.has(id)) {
      release();
      streamReleases.delete(id);
    }
  }
}

async function tick(): Promise<void> {
  const now = Date.now();
  expireDue(now);

  const tasks: Promise<void>[] = [];
  const crossContracts = new Set<string>();
  const closeKeys = new Set<string>();

  for (const [contractId, byId] of store.getActiveByContract()) {
    const crosses: Alert[] = [];
    const closesByTf = new Map<string, Alert[]>();
    for (const a of byId.values()) {
      if (isCrossCondition(a.conditionType)) crosses.push(a);
      else if (isCloseCondition(a.conditionType)) {
        const list = closesByTf.get(a.timeframe);
        if (list) list.push(a);
        else closesByTf.set(a.timeframe, [a]);
      }
    }
    if (crosses.length) {
      crossContracts.add(contractId);
      tasks.push(checkCrosses(contractId, crosses).catch((err) => logError(`price ${contractId}`, err)));
    }
    for (const [timeframe, alerts] of closesByTf) {
      const key = `${contractId}|${timeframe}`;
      closeKeys.add(key);
      tasks.push(checkCloses(contractId, timeframe, alerts).catch((err) => logError(`bar ${key}`, err)));
    }
  }

  syncStreams(crossContracts);
  await Promise.all(tasks);
  pruneState(crossContracts, closeKeys);
}

/** Drop cached state for instruments that no longer have active alerts. */
function pruneState(crossContracts: Set<string>, closeKeys: Set<string>): void {
  for (const k of lastObservation.keys()) if (!crossContracts.has(k)) lastObservation.delete(k);
  for (const k of lastPollMs.keys()) if (!crossContracts.has(k)) lastPollMs.delete(k);
  for (const k of closeCursors.keys()) if (!closeKeys.has(k)) closeCursors.delete(k);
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
  }, EVAL_MS);
}

export function start(): void {
  if (running) return;
  running = true;
  scheduleNext();
  console.log(`[alertEngine] Started (check every ${EVAL_MS}ms, REST fallback every ${POLL_MS}ms, ${store.countActive()} active alert(s))`);
}

export function stop(): void {
  running = false;
  if (timer) clearTimeout(timer);
  timer = null;
  syncStreams(new Set());
  console.log('[alertEngine] Stopped');
}
