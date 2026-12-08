import type { ExchangeMarketData } from '../types';
import { createOkxProvider } from '../../publicMarket/providers/okx';
import type { OkxClient } from './client';
import type { OkxIds } from './ids';
import type { OkxNetwork } from './networks';
import { coinMin, coinStep, decimalsOf, type OkxInstrument, type OkxInstruments } from './instruments';

/** The app's bar unit codes (2=Minute 3=Hour 4=Day 5=Week 6=Month), in seconds. */
const UNIT_SECONDS: Record<number, number> = { 2: 60, 3: 3600, 4: 86_400, 5: 604_800, 6: 2_592_000 };
const intervals = createOkxProvider().intervals;

function toOkxBar(unit: number, unitNumber: number): string {
  const interval = intervals.find((i) => i.sec === (UNIT_SECONDS[unit] ?? 0) * unitNumber);
  if (!interval) throw new Error('OKX does not provide this timeframe');
  return interval.param;
}

const MAX_BARS = 3_000;
/** Smallest order value of the starting size, so it isn't dust. */
const DEFAULT_NOTIONAL_USD = 10;

function defaultQuantity(price: number, i: OkxInstrument): number {
  const min = coinMin(i);
  if (!(price > 0)) return min;
  const rounded = 10 ** Math.ceil(Math.log10(DEFAULT_NOTIONAL_USD / price));
  const steps = Math.round(Math.max(min, rounded) / coinStep(i));
  return Number((steps * coinStep(i)).toFixed(10));
}

export function createMarketData(
  client: OkxClient, network: OkxNetwork, ids: OkxIds, instruments: OkxInstruments,
): ExchangeMarketData {
  /** Last price and day's value traded, for ordering the search and the starting size. */
  async function tickers(instId?: string) {
    const rows = await client.public<{ instId: string; last: string; volCcy24h: string }[]>(
      instId ? '/api/v5/market/ticker' : '/api/v5/market/tickers',
      instId ? { instId } : { instType: 'SWAP' },
    );
    return new Map(rows.map((r) => [r.instId, { last: Number(r.last), traded: Number(r.volCcy24h) * Number(r.last) }]));
  }

  function toContract(i: OkxInstrument, price: number) {
    const [base, quote] = i.instId.split('-');
    const tickSize = Number(i.tickSz);
    const step = coinStep(i);
    return {
      id: ids.contract(i.instId),
      name: `${base}${quote}`,
      description: `${base}/${quote} perpetual`,
      tickSize,
      tickValue: tickSize,                     // one coin: P&L = price difference × size
      ticksPerPoint: Math.round(1 / tickSize), // a "point" is one dollar of price
      activeContract: true,
      marketType: 'crypto' as const,
      pricePrecision: decimalsOf(i.tickSz),
      quantityPrecision: decimalsOf(String(step)),
      quantityUnit: 'units' as const,
      quantityStep: step,
      minQuantity: coinMin(i),
      defaultQuantity: defaultQuantity(price, i),
      unitName: base,
      base,
      midPrice: price,
      maxLeverage: Number(i.lever ?? 0) || undefined,
      exchange: network.id,
      exchangeLabel: network.label,
    };
  }

  async function listContracts(query = '') {
    const q = query.trim().toUpperCase().replace(/[-/]/g, '');
    const [list, prices] = await Promise.all([instruments.all(), tickers()]);
    const nameOf = (i: OkxInstrument) => i.instId.split('-').slice(0, 2).join('');
    return [...list.values()]
      .filter((i) => nameOf(i).includes(q))
      // Names starting with what was typed come first, then the most traded
      .sort((a, b) =>
        Number(!nameOf(a).startsWith(q)) - Number(!nameOf(b).startsWith(q))
        || (prices.get(b.instId)?.traded ?? 0) - (prices.get(a.instId)?.traded ?? 0))
      .map((i) => toContract(i, prices.get(i.instId)?.last ?? 0));
  }

  return {
    async searchContracts(searchText) {
      return { success: true, contracts: await listContracts(searchText) };
    },

    async availableContracts() {
      return { success: true, contracts: await listContracts() };
    },

    async searchContractById(contractId) {
      const instId = ids.instId(contractId);
      const [instrument, prices] = await Promise.all([instruments.get(instId), tickers(instId)]);
      return { success: true, contract: toContract(instrument, prices.get(instId)?.last ?? 0) };
    },

    async retrieveBars(params) {
      const { contractId, unit, unitNumber, startTime, endTime, limit, includePartialBar } = params as {
        contractId: string;
        unit: number;
        unitNumber: number;
        startTime: string;
        endTime?: string;
        limit?: number;
        includePartialBar?: boolean;
      };
      const instId = ids.instId(contractId);
      const bar = toOkxBar(unit, unitNumber);
      const instrument = await instruments.get(instId);
      const start = new Date(startTime).getTime();
      const wanted = Math.min(limit ?? MAX_BARS, MAX_BARS);

      // Rows are newest first: [time, o, h, l, c, contracts, coins, quoteValue, closed]
      const rows: string[][] = [];
      let after = endTime ? new Date(endTime).getTime() + 1 : undefined;
      // The recent-candles list ends after a while; the history list continues from there
      let path = '/api/v5/market/candles';
      while (rows.length < wanted) {
        const page = await client.public<string[][]>(path, {
          instId, bar, limit: '100', after: after == null ? undefined : String(after),
        });
        if (page.length === 0) {
          if (path.endsWith('history-candles')) break;
          path = '/api/v5/market/history-candles';
          continue;
        }
        rows.push(...page);
        after = Number(page[page.length - 1][0]);
        if (after <= start) break;
      }

      const bars = rows
        .filter((r) => Number(r[0]) >= start && (includePartialBar || r[8] === '1'))
        .map((r) => ({
          t: new Date(Number(r[0])).toISOString(),
          o: Number(r[1]),
          h: Number(r[2]),
          l: Number(r[3]),
          c: Number(r[4]),
          v: Number(r[6] || Number(r[5]) * Number(instrument.ctVal)),
        }));
      return { success: true, bars: bars.slice(0, wanted) };
    },
  };
}
