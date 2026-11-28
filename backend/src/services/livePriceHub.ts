/**
 * Live prices for server-side consumers (price alerts), from streams instead of polling.
 *
 * - Public instruments ("pub:<exchange>:<market>:<symbol>") → the exchange's public trade
 *   websocket, one socket per (exchange, market) shared by every instrument on it.
 * - Broker instruments → trades on the shared broker market hub (realtimeService).
 *
 * Consumers `watch()` an instrument (reference-counted) and periodically `take()` what
 * happened since their last look: the last price and the low / high traded in between,
 * so a spike between two looks is never missed. `take()` returns null whenever the
 * stream can't be trusted (socket down, no trade seen yet) — callers fall back to REST.
 */

import { parseContractId } from '../publicMarket/symbolService';
import { FEED_SPECS } from '../publicMarket/streams/feedSpecs';
import { WsFeed, type FeedState } from '../publicMarket/streams/WsFeed';
import type { MarketKind } from '../publicMarket/types';
import { realtimeService } from './realtimeService';

export interface PriceWindow {
  price: number;
  low: number;
  high: number;
}

interface Watched {
  refs: number;
  /** Last traded price, null until the first trade arrives. */
  price: number | null;
  /** Low / high traded since the last take(). */
  low: number;
  high: number;
  /** Stops the underlying subscription. */
  release: () => void;
  /** Whether the stream behind this instrument is currently connected. */
  live: () => boolean;
}

const watched = new Map<string, Watched>();

// ---------------------------------------------------------------------------
// Public exchange feeds
// ---------------------------------------------------------------------------

const feeds = new Map<string, { feed: WsFeed; state: FeedState }>();

function feedFor(exchange: string, market: MarketKind): { feed: WsFeed; state: FeedState } | null {
  const spec = FEED_SPECS[exchange];
  if (!spec) return null;
  const key = `${exchange}:${market}`;
  let entry = feeds.get(key);
  if (!entry) {
    const created = { feed: new WsFeed(spec, market), state: 'disconnected' as FeedState };
    created.feed.onState((s) => {
      created.state = s;
      // A dropped socket may have missed trades — forget prices so callers re-seed from REST.
      if (s !== 'connected') {
        for (const [id, w] of watched) {
          if (id.startsWith(`pub:${exchange}:${market}:`)) w.price = null;
        }
      }
    });
    feeds.set(key, created);
    entry = created;
  }
  return entry;
}

// ---------------------------------------------------------------------------
// Broker market hub
// ---------------------------------------------------------------------------

let brokerListenerOn = false;

function ensureBrokerListener(): void {
  if (brokerListenerOn) return;
  brokerListenerOn = true;
  realtimeService.on('tick', (contractId: string, trades: Array<{ price?: number; Price?: number }>) => {
    const w = watched.get(contractId);
    if (!w) return;
    for (const t of trades) {
      const price = Number(t?.price ?? t?.Price);
      if (Number.isFinite(price)) record(w, price);
    }
  });
}

// ---------------------------------------------------------------------------
// Bookkeeping
// ---------------------------------------------------------------------------

function record(w: Watched, price: number): void {
  if (w.price == null) {
    w.low = price;
    w.high = price;
  } else {
    if (price < w.low) w.low = price;
    if (price > w.high) w.high = price;
  }
  w.price = price;
}

function subscribe(contractId: string, w: Omit<Watched, 'release' | 'live'>): Pick<Watched, 'release' | 'live'> | null {
  const pub = parseContractId(contractId);
  if (pub) {
    const entry = feedFor(pub.exchange, pub.market);
    if (!entry) return null;
    const unsub = entry.feed.subscribe(pub.symbol, (t) => {
      if (Number.isFinite(t.price)) record(w as Watched, t.price);
    });
    return { release: unsub, live: () => entry.state === 'connected' };
  }
  ensureBrokerListener();
  realtimeService.subscribeQuotes(contractId);
  return {
    release: () => realtimeService.unsubscribeQuotes(contractId),
    live: () => realtimeService.isConnected(),
  };
}

/** Start following an instrument. Returns a function that stops following it. */
export function watch(contractId: string): () => void {
  let w = watched.get(contractId);
  if (!w) {
    const base = { refs: 0, price: null, low: 0, high: 0 };
    const sub = subscribe(contractId, base);
    if (!sub) return () => {};
    w = Object.assign(base, sub) as Watched;
    watched.set(contractId, w);
  }
  w.refs++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const cur = watched.get(contractId);
    if (!cur) return;
    cur.refs--;
    if (cur.refs <= 0) {
      cur.release();
      watched.delete(contractId);
    }
  };
}

/**
 * Last price plus the low / high traded since the previous take(), then starts a new window.
 * Null when the stream is down or hasn't delivered a trade yet.
 */
export function take(contractId: string): PriceWindow | null {
  const w = watched.get(contractId);
  if (!w || w.price == null || !w.live()) return null;
  const out = { price: w.price, low: w.low, high: w.high };
  w.low = w.price;
  w.high = w.price;
  return out;
}

/** Instruments currently followed — for health / monitoring. */
export function watchedCount(): number {
  return watched.size;
}
