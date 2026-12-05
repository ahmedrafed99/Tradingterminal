import type { Trade } from '../services/tradeService';
import { buildEntryMap } from './tradeMatching';

/** IDs of the closing trades that can be drawn: they have a matching entry. */
export function drawableTradeIds(trades: Trade[]): string[] {
  const entries = buildEntryMap(trades);
  return trades
    .filter((t) => t.profitAndLoss != null && !t.voided && entries.has(t.id))
    .map((t) => t.id);
}

export interface ChartTradeMarkers {
  /** Marks of this instrument currently on the chart. */
  shownIds: string[];
  /** Trades of this instrument that can be marked. */
  drawableIds: string[];
}

export function chartTradeMarkers(
  periodTrades: Trade[],
  knownTrades: Trade[],
  visibleTradeIds: string[],
  contractId: string,
): ChartTradeMarkers {
  const onContract = (t: Trade) => String(t.contractId) === contractId;
  const visible = new Set(visibleTradeIds);
  const shown = new Set(knownTrades.filter((t) => onContract(t) && visible.has(t.id)).map((t) => t.id));
  return {
    shownIds: [...shown],
    drawableIds: drawableTradeIds(periodTrades.filter(onContract)),
  };
}
