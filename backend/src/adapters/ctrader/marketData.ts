import type { ExchangeMarketData } from '../types';
import { PT, PRICE_SCALE, TRENDBAR_PERIOD } from './protocol';
import { makeContractId, parseContractId, type CtAccount, type CtSession, type CtSymbol } from './session';

const SEARCH_LIMIT = 200;
const RATE_TTL_MS = 10 * 60_000;

/** Contract shape the frontend already understands (same as ProjectX). */
function toContract(account: CtAccount, s: CtSymbol, quoteToDeposit: number) {
  // Rounded: 10 ** -5 is 0.000009999…, which the chart can't format
  const tickSize = Number((10 ** -s.digits).toFixed(s.digits));
  return {
    id: makeContractId(account.id, s.symbolId),
    name: s.name,
    description: s.description || s.name,
    tickSize,
    // Value of one tick for one lot, in the account's currency (lotSize is in 1/100 units)
    tickValue: tickSize * (s.lotSize / 100) * quoteToDeposit,
    activeContract: true,
    marketType: 'crypto' as const,  // quantities are decimal lots; hours come from `sessions`
    sessions: s.sessions,
    ticksPerPoint: 1,
    pipSize: Number((10 ** -s.pipPosition).toFixed(Math.max(0, s.pipPosition))),
    quantityUnit: 'lots' as const,
    quantityStep: s.stepVolume / s.lotSize,
    minQuantity: s.minVolume / s.lotSize,
    maxQuantity: s.maxVolume / s.lotSize,
    unitsPerLot: s.lotSize / 100,
    unitName: s.unitName || undefined,
    pricePrecision: s.digits,
    quantityPrecision: 2,
    exchange: 'ctrader',
    exchangeLabel: `${account.broker || 'cTrader'}${account.isLive ? '' : ' demo'}`,
  };
}

/** unit: 1=Second 2=Minute 3=Hour 4=Day 5=Week 6=Month (same codes as ProjectX). */
function toPeriod(unit: number, n: number): number | null {
  const table: Record<string, number> = {
    '2:1': TRENDBAR_PERIOD.M1, '2:2': TRENDBAR_PERIOD.M2, '2:3': TRENDBAR_PERIOD.M3,
    '2:4': TRENDBAR_PERIOD.M4, '2:5': TRENDBAR_PERIOD.M5, '2:10': TRENDBAR_PERIOD.M10,
    '2:15': TRENDBAR_PERIOD.M15, '2:30': TRENDBAR_PERIOD.M30,
    '3:1': TRENDBAR_PERIOD.H1, '3:4': TRENDBAR_PERIOD.H4, '3:12': TRENDBAR_PERIOD.H12,
    '4:1': TRENDBAR_PERIOD.D1, '5:1': TRENDBAR_PERIOD.W1, '6:1': TRENDBAR_PERIOD.MN1,
  };
  return table[`${unit}:${n}`] ?? null;
}

export function createMarketData(session: CtSession): ExchangeMarketData {
  const depositAssets = new Map<number, number>();
  const rates = new Map<string, { rate: Promise<number>; ts: number }>();

  /** Bars for one symbol, newest first. */
  async function fetchBars(accountId: number, symbol: CtSymbol, period: number, from: number, to: number, count?: number) {
    const res = await session.request(accountId, PT.GET_TRENDBARS_REQ, {
      symbolId: symbol.symbolId,
      period,
      fromTimestamp: from,
      toTimestamp: to,
      ...(count ? { count } : {}),
    });
    const raw = (res['trendbar'] as Record<string, unknown>[] | undefined) ?? [];
    const bars = raw.map((b) => {
      const low = Number(b['low']);
      const r = (p: number) => Number((p / PRICE_SCALE).toFixed(symbol.digits));
      return {
        t: new Date(Number(b['utcTimestampInMinutes']) * 60_000).toISOString(),
        o: r(low + Number(b['deltaOpen'] ?? 0)),
        h: r(low + Number(b['deltaHigh'] ?? 0)),
        l: r(low),
        c: r(low + Number(b['deltaClose'] ?? 0)),
        v: Number(b['volume'] ?? 0),
      };
    });
    return bars.sort((a, b) => new Date(b.t).getTime() - new Date(a.t).getTime());
  }

  async function depositAsset(accountId: number): Promise<number> {
    let id = depositAssets.get(accountId);
    if (id === undefined) {
      const res = await session.request(accountId, PT.TRADER_REQ, {});
      id = Number(((res['trader'] ?? {}) as Record<string, unknown>)['depositAssetId'] ?? 0);
      depositAssets.set(accountId, id);
    }
    return id;
  }

  async function lookUpRate(accountId: number, quoteAssetId: number): Promise<number> {
    const deposit = await depositAsset(accountId);
    if (quoteAssetId === deposit) return 1;
    const symbols = [...(await session.symbolsFor(accountId)).values()];
    const direct = symbols.find((s) => s.baseAssetId === quoteAssetId && s.quoteAssetId === deposit);
    const pair = direct ?? symbols.find((s) => s.baseAssetId === deposit && s.quoteAssetId === quoteAssetId);
    if (!pair) return 0;
    const now = Date.now();
    const [last] = await fetchBars(accountId, pair, TRENDBAR_PERIOD.H1, now - 7 * 86_400_000, now);
    if (!last?.c) return 0;
    return direct ? last.c : 1 / last.c;
  }

  /** Rate from a symbol's quote currency to the account currency; 0 when it can't be worked out. */
  function conversionRate(accountId: number, quoteAssetId: number): Promise<number> {
    const key = `${accountId}:${quoteAssetId}`;
    const cached = rates.get(key);
    if (cached && Date.now() - cached.ts < RATE_TTL_MS) return cached.rate;
    // The promise is cached, so symbols sharing a currency share one lookup
    const rate = lookUpRate(accountId, quoteAssetId).catch((err) => {
      rates.delete(key);
      console.warn('[cTrader] currency conversion failed:', err instanceof Error ? err.message : err);
      return 0;
    });
    rates.set(key, { rate, ts: Date.now() });
    return rate;
  }

  function contractsFor(items: { account: CtAccount; symbol: CtSymbol }[]) {
    return Promise.all(items.map(async ({ account, symbol }) =>
      toContract(account, symbol, await conversionRate(account.id, symbol.quoteAssetId))));
  }

  /** Symbols of one account, or of every account when none is given. */
  async function listSymbols(accountId?: string) {
    const accounts = accountId ? [session.accountOf(accountId)] : session.accounts;
    const out: { account: CtAccount; symbol: CtSymbol }[] = [];
    for (const account of accounts) {
      for (const symbol of (await session.symbolsFor(account.id)).values()) out.push({ account, symbol });
    }
    return out;
  }

  return {
    async retrieveBars(params) {
      const { accountId, symbolId } = parseContractId(params['contractId'] as string);
      const period = toPeriod(params['unit'] as number, params['unitNumber'] as number);
      if (!period) throw new Error('cTrader does not provide this timeframe');
      const bars = await fetchBars(
        accountId,
        await session.symbol(accountId, symbolId),
        period,
        new Date(params['startTime'] as string).getTime(),
        new Date(params['endTime'] as string).getTime(),
        params['limit'] as number | undefined,
      );
      return { success: true, bars };
    },

    async searchContracts(searchText, _live, accountId) {
      const q = searchText.trim().toLowerCase();
      const all = await listSymbols(accountId);
      const matches = q
        ? all.filter(({ symbol: s }) => s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q))
        : all;
      // Names that start with what was typed come first, then the broker's oldest ids (the major pairs)
      const rank = (s: CtSymbol) => (s.name.toLowerCase().startsWith(q) ? 0 : 1);
      matches.sort((a, b) => rank(a.symbol) - rank(b.symbol) || a.symbol.symbolId - b.symbol.symbolId);
      return { success: true, contracts: await contractsFor(matches.slice(0, SEARCH_LIMIT)) };
    },

    async availableContracts() {
      return { success: true, contracts: await contractsFor(await listSymbols()) };
    },

    async searchContractById(contractId) {
      const { accountId, symbolId } = parseContractId(contractId);
      const [contract] = await contractsFor([
        { account: session.accountOf(accountId), symbol: await session.symbol(accountId, symbolId) },
      ]);
      return { success: true, contract };
    },
  };
}
