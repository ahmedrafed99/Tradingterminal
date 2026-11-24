/**
 * Public (view-only) market data layer.
 *
 * Works without any login or broker connection — only public exchange endpoints
 * are used. Each exchange is a `PublicProvider`; the route layer and the
 * generic candle engine never reference an exchange directly.
 */

export type MarketKind = 'spot' | 'perpetual';

/** Candle in the same shape the ProjectX path returns (t = ISO timestamp). */
export interface PublicBar {
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

/** Instrument as listed by the exchange, before normalisation. */
export interface RawSymbol {
  /** Native symbol used in REST calls (e.g. BTCUSDT, BTC-USDT, BTC). */
  symbol: string;
  base: string;
  quote: string;
  tickSize: number;
  quantityStep: number;
}

/** A candle interval the exchange serves natively. */
export interface NativeInterval {
  /** Seconds per candle. Week/month use 604800 / 2592000. */
  sec: number;
  /** Value to send in the exchange's interval/granularity parameter. */
  param: string;
  /** Optional: only valid for some markets (e.g. Binance 1s is spot-only). */
  markets?: MarketKind[];
}

export interface PageQuery {
  market: MarketKind;
  symbol: string;
  interval: NativeInterval;
  /** Inclusive window, epoch ms. Provider returns candles whose open time is inside it. */
  startMs: number;
  endMs: number;
}

export interface PublicProvider {
  id: string;
  label: string;
  markets: MarketKind[];
  intervals: NativeInterval[];
  /** Max candles one request returns; also sizes the time windows. */
  pageLimit: number;
  /** Cap on parallel windows per chart load (guards slow / rate-limited exchanges). */
  maxPages: number;
  /** Max simultaneous requests the exchange tolerates. */
  concurrency: number;
  listSymbols(market: MarketKind): Promise<RawSymbol[]>;
  /** Candles inside the window, any order; the engine sorts and dedupes. */
  fetchPage(q: PageQuery): Promise<PublicBar[]>;
}

/** Contract shape sent to the frontend (superset of the ProjectX Contract). */
export interface PublicContract {
  id: string;
  name: string;
  description: string;
  tickSize: number;
  tickValue: number;
  activeContract: boolean;
  marketType: 'crypto';
  ticksPerPoint: number;
  quantityStep: number;
  pricePrecision: number;
  quantityPrecision: number;
  /** View-only instrument — trading is never available. */
  viewOnly: true;
  exchange: string;
  exchangeLabel: string;
  market: MarketKind;
  base: string;
  quote: string;
  /** Native symbol, used by the browser to open the exchange's live feed. */
  nativeSymbol: string;
}
