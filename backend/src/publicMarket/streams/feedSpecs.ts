import type { FeedSpec, ParsedTrade } from './WsFeed';

/**
 * Public trade-stream protocol for each exchange. Adding an exchange = add one entry.
 * Server-side copy of frontend/src/adapters/public/feedSpecs.ts — keep the two in step.
 */

const binance: FeedSpec = {
  url: (m) => (m === 'spot' ? 'wss://stream.binance.com:9443/ws' : 'wss://fstream.binance.com/ws'),
  subscribeKey: (s) => s.toUpperCase(),
  subscribeMessage: (k) => ({ method: 'SUBSCRIBE', params: [`${k.toLowerCase()}@trade`], id: 1 }),
  unsubscribeMessage: (k) => ({ method: 'UNSUBSCRIBE', params: [`${k.toLowerCase()}@trade`], id: 2 }),
  // Spot drops the socket past 5 incoming messages/s (futures: 10/s) — subscribe many symbols at once.
  batch: {
    maxKeys: 200,
    subscribe: (keys) => ({ method: 'SUBSCRIBE', params: keys.map((k) => `${k.toLowerCase()}@trade`), id: 1 }),
    unsubscribe: (keys) => ({ method: 'UNSUBSCRIBE', params: keys.map((k) => `${k.toLowerCase()}@trade`), id: 2 }),
  },
  maxMessagesPerSec: 4,
  parse(raw) {
    const m = JSON.parse(raw) as { e?: string; s?: string; p?: string; q?: string; T?: number };
    if (m.e !== 'trade' || !m.s) return [];
    return [{ key: m.s, trade: { price: Number(m.p), size: Number(m.q), timestampMs: Number(m.T) } }];
  },
};

const bybit: FeedSpec = {
  url: (m) => (m === 'spot' ? 'wss://stream.bybit.com/v5/public/spot' : 'wss://stream.bybit.com/v5/public/linear'),
  subscribeMessage: (k) => ({ op: 'subscribe', args: [`publicTrade.${k}`] }),
  unsubscribeMessage: (k) => ({ op: 'unsubscribe', args: [`publicTrade.${k}`] }),
  // Spot accepts at most 10 topics per request.
  batch: {
    maxKeys: 10,
    subscribe: (keys) => ({ op: 'subscribe', args: keys.map((k) => `publicTrade.${k}`) }),
    unsubscribe: (keys) => ({ op: 'unsubscribe', args: keys.map((k) => `publicTrade.${k}`) }),
  },
  heartbeat: { intervalMs: 20_000, message: () => ({ op: 'ping' }) },
  parse(raw) {
    const m = JSON.parse(raw) as { topic?: string; data?: Array<{ s: string; p: string; v: string; T: number }> };
    if (!m.topic?.startsWith('publicTrade.') || !m.data) return [];
    return m.data.map((d) => ({ key: d.s, trade: { price: Number(d.p), size: Number(d.v), timestampMs: d.T } }));
  },
};

const okx: FeedSpec = {
  url: () => 'wss://ws.okx.com:8443/ws/v5/public',
  subscribeMessage: (k) => ({ op: 'subscribe', args: [{ channel: 'trades', instId: k }] }),
  unsubscribeMessage: (k) => ({ op: 'unsubscribe', args: [{ channel: 'trades', instId: k }] }),
  batch: {
    maxKeys: 50,
    subscribe: (keys) => ({ op: 'subscribe', args: keys.map((k) => ({ channel: 'trades', instId: k })) }),
    unsubscribe: (keys) => ({ op: 'unsubscribe', args: keys.map((k) => ({ channel: 'trades', instId: k })) }),
  },
  heartbeat: { intervalMs: 25_000, message: () => 'ping' },
  parse(raw) {
    if (raw === 'pong') return [];
    const m = JSON.parse(raw) as { arg?: { channel?: string }; data?: Array<{ instId: string; px: string; sz: string; ts: string }> };
    if (m.arg?.channel !== 'trades' || !m.data) return [];
    return m.data.map((d) => ({ key: d.instId, trade: { price: Number(d.px), size: Number(d.sz), timestampMs: Number(d.ts) } }));
  },
};

const coinbase: FeedSpec = {
  url: () => 'wss://ws-feed.exchange.coinbase.com',
  subscribeMessage: (k) => ({ type: 'subscribe', product_ids: [k], channels: ['matches'] }),
  unsubscribeMessage: (k) => ({ type: 'unsubscribe', product_ids: [k], channels: ['matches'] }),
  batch: {
    maxKeys: 100,
    subscribe: (keys) => ({ type: 'subscribe', product_ids: keys, channels: ['matches'] }),
    unsubscribe: (keys) => ({ type: 'unsubscribe', product_ids: keys, channels: ['matches'] }),
  },
  parse(raw) {
    const m = JSON.parse(raw) as { type?: string; product_id?: string; price?: string; size?: string; time?: string };
    if ((m.type !== 'match' && m.type !== 'last_match') || !m.product_id) return [];
    return [{ key: m.product_id, trade: { price: Number(m.price), size: Number(m.size), timestampMs: new Date(m.time ?? Date.now()).getTime() } }];
  },
};

// Kraken's v2 socket addresses pairs as "BTC/USD" — the same form the backend uses as the symbol.
const kraken: FeedSpec = {
  url: () => 'wss://ws.kraken.com/v2',
  subscribeMessage: (k) => ({ method: 'subscribe', params: { channel: 'trade', symbol: [k], snapshot: false } }),
  unsubscribeMessage: (k) => ({ method: 'unsubscribe', params: { channel: 'trade', symbol: [k] } }),
  batch: {
    maxKeys: 100,
    subscribe: (keys) => ({ method: 'subscribe', params: { channel: 'trade', symbol: keys, snapshot: false } }),
    unsubscribe: (keys) => ({ method: 'unsubscribe', params: { channel: 'trade', symbol: keys } }),
  },
  parse(raw) {
    const m = JSON.parse(raw) as { channel?: string; type?: string; data?: Array<{ symbol: string; price: number; qty: number; timestamp: string }> };
    if (m.channel !== 'trade' || m.type !== 'update' || !m.data) return [];
    return m.data.map((d): ParsedTrade => ({
      key: d.symbol,
      trade: { price: d.price, size: d.qty, timestampMs: new Date(d.timestamp).getTime() },
    }));
  },
};

const hyperliquid: FeedSpec = {
  url: () => 'wss://api.hyperliquid.xyz/ws',
  subscribeMessage: (k) => ({ method: 'subscribe', subscription: { type: 'trades', coin: k } }),
  unsubscribeMessage: (k) => ({ method: 'unsubscribe', subscription: { type: 'trades', coin: k } }),
  heartbeat: { intervalMs: 45_000, message: () => ({ method: 'ping' }) },
  parse(raw) {
    const m = JSON.parse(raw) as { channel?: string; data?: Array<{ coin: string; px: string; sz: string; time: number }> };
    if (m.channel !== 'trades' || !Array.isArray(m.data)) return [];
    return m.data.map((d) => ({ key: d.coin, trade: { price: Number(d.px), size: Number(d.sz), timestampMs: d.time } }));
  },
};

export const FEED_SPECS: Record<string, FeedSpec> = { binance, bybit, okx, coinbase, kraken, hyperliquid };
