/**
 * Units a bracket distance (stored in points) can be read in on the order panel: money,
 * points or percent of the price. The default depends on how the instrument is sized, and
 * the user's pick is remembered for each of those kinds.
 */
import type { Contract } from '../services/marketDataService';
import { getTicksPerPoint } from './instrument';

export type DistanceUnit = 'money' | 'pts' | 'pct';
export type SizingKind = 'contracts' | 'lots' | 'units';

export const DISTANCE_UNITS: DistanceUnit[] = ['money', 'pts', 'pct'];

/** Coins are thought of in money; futures and lots in points. */
const DEFAULT_UNIT: Record<SizingKind, DistanceUnit> = { contracts: 'pts', lots: 'pts', units: 'money' };

export const sizingKind = (contract: Contract | null | undefined): SizingKind => contract?.quantityUnit ?? 'contracts';

export interface DistanceContext {
  contract: Contract | null;
  /** Price a percentage is taken of. */
  price: number | null;
  currencySign: string;
}

/** What a distance reads as in a unit, for a size; null when it can't be worked out. */
export function formatDistance(points: number, unit: DistanceUnit, size: number, ctx: DistanceContext): string | null {
  if (unit === 'pts') return `${+points.toFixed(8)}pt`;
  if (unit === 'pct') return ctx.price ? `${((points / ctx.price) * 100).toFixed(2)}%` : null;
  // A tick value of 0 means the broker's currency couldn't be converted
  if (!ctx.contract || ctx.contract.tickValue <= 0) return null;
  const amount = points * getTicksPerPoint(ctx.contract) * ctx.contract.tickValue * size;
  return `${ctx.currencySign}${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** The unit to show: the user's pick for this kind of instrument, else its default. */
export const chosenUnit = (picks: Partial<Record<SizingKind, DistanceUnit>>, contract: Contract | null) =>
  picks[sizingKind(contract)] ?? DEFAULT_UNIT[sizingKind(contract)];
