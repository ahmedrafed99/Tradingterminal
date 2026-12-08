import type { Contract } from '../services/marketDataService';
import type { BracketConfig } from '../types/bracket';
import { OrderSide } from '../types/enums';
import { pointsToPrice } from './instrument';

/** The part of a bracket whose price would be zero or less from this entry, or null. */
export function bracketBelowZero(
  config: BracketConfig, side: OrderSide, entry: number, contract: Contract,
): 'stop loss' | 'take profit' | null {
  const reaches = (points: number) => entry - pointsToPrice(points, contract) <= 0;
  // Only what sits under the entry can get there: a long's stop, a short's targets
  if (side === OrderSide.Buy) return reaches(config.stopLoss.points) ? 'stop loss' : null;
  return config.takeProfits.some((tp) => reaches(tp.points)) ? 'take profit' : null;
}
