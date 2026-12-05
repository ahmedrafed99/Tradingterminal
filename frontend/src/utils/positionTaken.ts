import type { Trade } from '../services/tradeService';
import { roundSize } from './sizing';

/** What the partial closes have taken: avg price move per closed contract, size closed, and money realized. */
export function calcTaken(closes: Trade[], averagePrice: number, isLong: boolean): { pts: number; contracts: number; pnl: number } {
  const dir = isLong ? 1 : -1;
  let weightedPts = 0;
  let contracts = 0;
  let pnl = 0;
  for (const c of closes) {
    const pts = (c.price - averagePrice) * dir;
    weightedPts += pts * c.size;
    contracts += c.size;
    pnl += c.profitAndLoss ?? 0;
  }
  return { pts: contracts > 0 ? weightedPts / contracts : 0, contracts: roundSize(contracts), pnl };
}
