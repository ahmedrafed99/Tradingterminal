import { tradeService, type Trade } from './tradeService';
import { getDateRange, type DatePreset } from '../utils/cmeSession';

/** In-memory cache for all trades, keyed by accountId. */
export const allTradesCache = new Map<string, Trade[]>();

export function filterByPreset(allTrades: Trade[], preset: DatePreset): Trade[] {
  if (preset === 'all') return allTrades;
  const { startTimestamp } = getDateRange(preset);
  return allTrades.filter((t) => t.creationTimestamp >= startTimestamp);
}

/** The account's whole trade history: cached, fetched on first use. */
export async function loadAccountTrades(accountId: string): Promise<Trade[]> {
  const cached = allTradesCache.get(accountId);
  if (cached) return cached;
  const trades = await tradeService.searchTrades(accountId, getDateRange('all').startTimestamp);
  allTradesCache.set(accountId, trades);
  return trades;
}
