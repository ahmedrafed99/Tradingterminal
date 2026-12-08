/**
 * The perpetuals this account may trade. OKX sizes them in contracts of a fixed coin amount;
 * the app sizes in coins, so every size is converted here.
 */
import type { OkxClient } from './client';

export interface OkxInstrument {
  instId: string;
  /** Coin amount of one contract (`ctVal`, in `ctValCcy`). */
  ctVal: string;
  ctValCcy: string;
  settleCcy: string;
  ctType: string;
  tickSz: string;
  /** Size step and minimum, in contracts. */
  lotSz: string;
  minSz: string;
  lever?: string;
  state: string;
}

const REFRESH_MS = 5 * 60_000;

export const decimalsOf = (step: string): number => {
  const [mantissa, exponent] = step.toLowerCase().split('e');
  const places = mantissa.split('.')[1]?.replace(/0+$/, '').length ?? 0;
  return Math.max(0, places - Number(exponent ?? 0));
};

const round = (n: number) => Number(n.toFixed(10));

export const coinStep = (i: OkxInstrument) => round(Number(i.lotSz) * Number(i.ctVal));
export const coinMin = (i: OkxInstrument) => round(Number(i.minSz) * Number(i.ctVal));
export const toCoins = (i: OkxInstrument, contracts: number) => round(contracts * Number(i.ctVal));

/** A coin size as OKX's contract count, rounded to its step. */
export function toContracts(i: OkxInstrument, coins: number): string {
  const lot = Number(i.lotSz);
  const contracts = Math.round(coins / Number(i.ctVal) / lot) * lot;
  if (contracts < Number(i.minSz) - 1e-9) {
    throw new Error(`The smallest ${i.ctValCcy} order on OKX is ${coinMin(i)}`);
  }
  return contracts.toFixed(decimalsOf(i.lotSz));
}

/** A price on the instrument's tick, as OKX expects it. */
export function toPrice(i: OkxInstrument, price: number): string {
  const tick = Number(i.tickSz);
  return (Math.round(price / tick) * tick).toFixed(decimalsOf(i.tickSz));
}

export function createInstruments(client: OkxClient) {
  let cache: { at: number; list: Promise<Map<string, OkxInstrument>> } | null = null;

  async function load(): Promise<Map<string, OkxInstrument>> {
    // Signed in: what this account may trade. Otherwise: everything listed, for viewing.
    const all = client.hasKey()
      ? await client.get<OkxInstrument[]>('/api/v5/account/instruments', { instType: 'SWAP' })
      : await client.public<OkxInstrument[]>('/api/v5/public/instruments', { instType: 'SWAP' });
    // Linear contracts only: one contract is an amount of coin, so P&L = price move × size
    return new Map(all.filter((i) => i.ctType === 'linear' && i.state === 'live').map((i) => [i.instId, i]));
  }

  function all(): Promise<Map<string, OkxInstrument>> {
    if (cache && Date.now() - cache.at < REFRESH_MS) return cache.list;
    const entry = { at: Date.now(), list: load() };
    entry.list.catch(() => { if (cache === entry) cache = null; });
    cache = entry;
    return entry.list;
  }

  return {
    all,
    async get(instId: string): Promise<OkxInstrument> {
      const found = (await all()).get(instId);
      if (!found) throw new Error(`OKX doesn't offer ${instId} to this account`);
      return found;
    },
    clear() { cache = null; },
  };
}

export type OkxInstruments = ReturnType<typeof createInstruments>;
