import api from './api';
import { metricCollector } from './monitor/metricCollector';
import { isViewOnlyId } from '../utils/viewOnly';
import { PROJECTX_ID, brokerOfContract } from '../constants/brokers';
import { readInstrumentList, writeInstrumentList } from './instrumentListStore';

export interface Bar {
  t: string;  // ISO timestamp
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  tv?: number; // tick count — only present for tick-resolution bars (unit=7); tv=100 means bar is complete
}

export interface Contract {
  id: string;
  name: string;
  description: string;
  tickSize: number;
  tickValue: number;
  activeContract: boolean;
  // Phase 4: instrument generalization (computed during normalization)
  marketType?: 'futures' | 'crypto'; // drives sizing and display
  /** The instrument's own weekly hours: seconds from Sunday 00:00 in `timeZone` (utils/marketHours). */
  sessions?: { timeZone: string; intervals: [number, number][] };
  ticksPerPoint?: number;       // Math.round(1 / tickSize) for futures, 1 for crypto
  quantityStep?: number;        // 1 for futures, 0.001 etc. for crypto
  pricePrecision?: number;      // decimal places for prices (derived from tickSize)
  quantityPrecision?: number;   // decimal places for quantities (0 for futures)
  // Decimal sizing (see utils/sizing.ts): CFD lots or coin units; absent = whole contracts
  quantityUnit?: 'lots' | 'units';
  defaultQuantity?: number;     // starting size for coin units, e.g. 0.001 BTC
  minQuantity?: number;
  maxQuantity?: number;
  unitsPerLot?: number;         // e.g. 100000 for most forex pairs, 100 for gold
  unitName?: string;            // what one unit is, e.g. EUR or Oz
  pipSize?: number;             // price of one pip, e.g. 0.0001; spread and trail offset show in pips (utils/pips.ts)
  takerFee?: number;            // backtest-only: per-side taker fee rate (e.g. 0.00055 = 0.055%)
  // View-only instruments (public exchange data, no trading) — see utils/viewOnly.ts
  viewOnly?: boolean;
  exchange?: string;            // 'binance' | 'bybit' | …
  exchangeLabel?: string;       // 'Binance' | 'Bybit' | …
  market?: 'spot' | 'perpetual';
  base?: string;                // base asset, e.g. BTC (used for the coin logo)
  quote?: string;
}

/** One exchange the symbol picker can list view-only instruments for. */
export interface ViewOnlyExchange {
  id: string;
  label: string;
  markets: Array<'spot' | 'perpetual'>;
}

function normalizeContract(raw: Contract): Contract {
  return {
    ...raw,
    marketType: raw.marketType ?? 'futures',
    ticksPerPoint: raw.ticksPerPoint ?? Math.round(1 / raw.tickSize),
    quantityStep: raw.quantityStep ?? 1,
    pricePrecision: raw.pricePrecision ?? (raw.tickSize.toString().split('.')[1]?.length ?? 0),
    quantityPrecision: raw.quantityPrecision ?? 0,
  };
}

export interface WatchlistImportResult {
  /** List name from a share link; null for uploaded text. */
  name: string | null;
  /** source = the TradingView symbol; substituted = same pair taken from another exchange. */
  imported: Array<{ source: string; contract: Contract; substituted: boolean }>;
  /** TradingView symbols no supported exchange lists (forex, indices, stocks…). */
  skipped: string[];
}

export type BarUnit =1 | 2 | 3 | 4 | 5 | 6 | 7; // Second|Minute|Hour|Day|Week|Month|Tick

export interface RetrieveBarsParams {
  contractId: string;
  live?: boolean;
  unit: BarUnit;
  unitNumber: number;
  startTime: string;
  endTime: string;
  limit?: number;
  includePartialBar?: boolean;
}

// In-memory bars cache — avoids re-fetching when toggling dual chart or switching back to a contract
const barsCache = new Map<string, { bars: Bar[]; ts: number }>();
const BARS_CACHE_TTL = 60_000; // 60 seconds

// In-flight request dedup — concurrent calls with the same key share one network request
const inflight = new Map<string, Promise<Bar[]>>();

// searchContracts cache + dedup — avoids redundant network calls for the same query
const searchCache = new Map<string, { contracts: Contract[]; ts: number }>();
const SEARCH_CACHE_TTL = 120_000; // 2 minutes
const searchInflight = new Map<string, Promise<Contract[]>>();

type ViewOnlyFilter = { exchange?: string; market?: 'spot' | 'perpetual' };

/** Which broker to search; `accountId` narrows it to one account's symbols. */
export interface BrokerSearchTarget { exchange?: string; accountId?: string }

// ProjectX keys carry no broker suffix, so lists saved earlier are still found
const searchKey = (query: string, live: boolean, target: BrokerSearchTarget = {}) => {
  const exchange = target.exchange ?? PROJECTX_ID;
  const suffix = exchange === PROJECTX_ID ? '' : `:${exchange}:${target.accountId ?? ''}`;
  return `${query.toUpperCase()}:${live}${suffix}`;
};
const contractCache = new Map<string, Contract>();
const viewOnlySearchKey = (query: string, filter: ViewOnlyFilter) =>
  `pub:${query.toUpperCase()}:${filter.exchange ?? ''}:${filter.market ?? ''}`;
const EXCHANGES_KEY = 'pub-exchanges';

// sessionStorage cache — survives page refreshes so the chart renders instantly
const SS_PREFIX = 'bars:';
const SS_TTL = 60_000; // 60 seconds

function ssGet(key: string): Bar[] | null {
  try {
    const raw = sessionStorage.getItem(SS_PREFIX + key);
    if (!raw) return null;
    const { bars, ts } = JSON.parse(raw) as { bars: Bar[]; ts: number };
    if (Date.now() - ts > SS_TTL) {
      sessionStorage.removeItem(SS_PREFIX + key);
      return null;
    }
    return bars;
  } catch { return null; }
}

function ssSet(key: string, bars: Bar[]): void {
  try {
    sessionStorage.setItem(SS_PREFIX + key, JSON.stringify({ bars, ts: Date.now() }));
  } catch { /* quota exceeded — ignore */ }
}

function barsCacheKey(p: RetrieveBarsParams): string {
  const startDay = Math.floor(new Date(p.startTime).getTime() / 86_400_000);
  const partial = p.includePartialBar ? 1 : 0;
  return `${p.contractId}:${p.unit}:${p.unitNumber}:${p.limit ?? 0}:${startDay}:${partial}`;
}

export const marketDataService = {
  async retrieveBars(params: RetrieveBarsParams): Promise<Bar[]> {
    const key = barsCacheKey(params);
    // Responses that include the partial (currently-forming) bar are stale the
    // moment the next tick fires — and any later cache hit can return a once-partial
    // bar as if it were a closed historical bar, freezing its incomplete OHLC.
    // Skip persistent cache for those; keep in-flight dedup so concurrent identical
    // fetches still share one network call.
    const skipCache = !!params.includePartialBar;

    if (!skipCache) {
      // 1. In-memory cache (fastest)
      const cached = barsCache.get(key);
      if (cached && Date.now() - cached.ts < BARS_CACHE_TTL) {
        return cached.bars;
      }

      // 2. sessionStorage cache (survives refresh)
      const ssCached = ssGet(key);
      if (ssCached) {
        barsCache.set(key, { bars: ssCached, ts: Date.now() });
        return ssCached;
      }
    }

    // 3. In-flight dedup
    const existing = inflight.get(key);
    if (existing) return existing;

    // 4. Network fetch
    const fetchStart = performance.now();
    // View-only instruments are served from public exchange data, not the broker gateway.
    const path = isViewOnlyId(params.contractId) ? '/public/bars' : '/market/bars';
    const promise = api
      .post<{ bars: Bar[]; success: boolean }>(path, params)
      .then((res) => {
        metricCollector.onApiCall('POST', path, performance.now() - fetchStart, true);
        const bars = res.data.bars ?? [];
        if (!skipCache) {
          barsCache.set(key, { bars, ts: Date.now() });
          ssSet(key, bars);
        }
        return bars;
      })
      .catch((err) => {
        metricCollector.onApiCall('POST', path, performance.now() - fetchStart, false);
        // Surface the server's reason (e.g. "timeframe not available on this exchange").
        const reason = (err as { response?: { data?: { errorMessage?: string } } })?.response?.data?.errorMessage;
        throw reason ? new Error(reason) : err;
      })
      .finally(() => {
        inflight.delete(key);
      });

    inflight.set(key, promise);
    return promise;
  },

  async searchContracts(query: string, live = false, target: BrokerSearchTarget = {}): Promise<Contract[]> {
    const key = searchKey(query, live, target);

    // 1. Cache hit
    const cached = searchCache.get(key);
    if (cached && Date.now() - cached.ts < SEARCH_CACHE_TTL) return cached.contracts;

    // 2. In-flight dedup
    const existing = searchInflight.get(key);
    if (existing) return existing;

    // 3. Network fetch
    const searchStart = performance.now();
    const params = new URLSearchParams({ q: query, live: String(live), exchange: target.exchange ?? PROJECTX_ID });
    if (target.accountId) params.set('accountId', target.accountId);
    const promise = api
      .get<{ contracts: Contract[]; success: boolean }>(`/market/contracts/search?${params.toString()}`)
      .then((res) => {
        metricCollector.onApiCall('GET', '/market/contracts/search', performance.now() - searchStart, true);
        const contracts = (res.data.contracts ?? []).map(normalizeContract);
        searchCache.set(key, { contracts, ts: Date.now() });
        writeInstrumentList(key, contracts);
        return contracts;
      })
      .catch((err) => {
        metricCollector.onApiCall('GET', '/market/contracts/search', performance.now() - searchStart, false);
        throw err;
      })
      .finally(() => {
        searchInflight.delete(key);
      });

    searchInflight.set(key, promise);
    return promise;
  },

  /** Last known result of `searchContracts`, however old — for instant rendering before the refresh. */
  peekContracts(query: string, live = false, target: BrokerSearchTarget = {}): Contract[] | null {
    return readInstrumentList<Contract[]>(searchKey(query, live, target));
  },

  /** A contract `findContract` has already loaded, without a request. */
  peekContract(contractId: string): Contract | null {
    return contractCache.get(contractId) ?? null;
  },

  /** The details of one broker contract by its id (position rows, P&L). */
  async findContract(contractId: string): Promise<Contract | null> {
    const cached = contractCache.get(contractId);
    if (cached) return cached;
    let found: Contract | undefined;
    if (brokerOfContract(contractId)) {
      const res = await api.get<{ contract?: Contract }>(`/market/contracts/${encodeURIComponent(contractId)}`);
      found = res.data.contract && normalizeContract(res.data.contract);
    } else {
      // Futures ids look like CON.F.US.<SYMBOL>.<MONTH>
      const symbol = contractId.split('.')[3] ?? contractId;
      found = (await this.searchContracts(symbol)).find((c) => String(c.id) === contractId);
    }
    if (found) contractCache.set(contractId, found);
    return found ?? null;
  },

  /** Last known result of `searchViewOnlyContracts`, however old. */
  peekViewOnlyContracts(query: string, filter: ViewOnlyFilter = {}): Contract[] | null {
    return readInstrumentList<Contract[]>(viewOnlySearchKey(query, filter));
  },

  /** Search view-only instruments across public exchanges. Works without any login. */
  async searchViewOnlyContracts(
    query: string,
    filter: ViewOnlyFilter = {},
  ): Promise<Contract[]> {
    const key = viewOnlySearchKey(query, filter);
    const cached = searchCache.get(key);
    if (cached && Date.now() - cached.ts < SEARCH_CACHE_TTL) return cached.contracts;
    const existing = searchInflight.get(key);
    if (existing) return existing;

    const params = new URLSearchParams({ q: query });
    if (filter.exchange) params.set('exchange', filter.exchange);
    if (filter.market) params.set('market', filter.market);

    const promise = api
      .get<{ contracts: Contract[] }>(`/public/symbols?${params.toString()}`)
      .then((res) => {
        const contracts = (res.data.contracts ?? []).map(normalizeContract);
        // The unfiltered list is never legitimately empty — that means the exchange was unreachable.
        if (!query && contracts.length === 0) return readInstrumentList<Contract[]>(key) ?? contracts;
        searchCache.set(key, { contracts, ts: Date.now() });
        writeInstrumentList(key, contracts);
        return contracts;
      })
      .finally(() => { searchInflight.delete(key); });
    searchInflight.set(key, promise);
    return promise;
  },

  async getViewOnlyContract(id: string): Promise<Contract | null> {
    try {
      const res = await api.get<{ contract: Contract }>(`/public/contract?id=${encodeURIComponent(id)}`);
      return res.data.contract ? normalizeContract(res.data.contract) : null;
    } catch {
      return null;
    }
  },

  /** Resolve a TradingView watchlist (share link or exported list text) to view-only contracts. */
  async importTradingViewWatchlist(source: string): Promise<WatchlistImportResult> {
    const res = await api.post<WatchlistImportResult>('/public/watchlist-import', { source });
    return {
      name: res.data.name ?? null,
      imported: (res.data.imported ?? []).map((i) => ({ ...i, contract: normalizeContract(i.contract) })),
      skipped: res.data.skipped ?? [],
    };
  },

  async listViewOnlyExchanges(): Promise<ViewOnlyExchange[]> {
    const res = await api.get<{ exchanges: ViewOnlyExchange[] }>('/public/exchanges');
    const exchanges = res.data.exchanges ?? [];
    writeInstrumentList(EXCHANGES_KEY, exchanges);
    return exchanges;
  },

  peekViewOnlyExchanges(): ViewOnlyExchange[] | null {
    return readInstrumentList<ViewOnlyExchange[]>(EXCHANGES_KEY);
  },

  async listAvailableContracts(): Promise<Contract[]> {
    const startTime = performance.now();
    let ok = true;
    try {
      const res = await api.get<{ contracts: Contract[]; success: boolean }>('/market/contracts/available');
      return (res.data.contracts ?? []).map(normalizeContract);
    } catch (e) { ok = false; throw e; }
    finally { metricCollector.onApiCall('GET', '/market/contracts/available', performance.now() - startTime, ok); }
  },
};
