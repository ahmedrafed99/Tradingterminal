/**
 * Take profits of decimal-sized instruments (CFD lots, coins): each takes a share of the
 * order, in percent, so a bracket preset works with any order size.
 */
import type { Contract } from '../services/marketDataService';
import { brokerOfContract } from '../constants/brokers';
import { MAX_TP_LEVELS } from '../types/bracket';
import { isDecimalSized, roundSize, sizingFor } from './sizing';

/** How many take profits one order can carry. */
export function maxTargets(contract: Contract | null | undefined): number {
  if (!isDecimalSized(contract)) return MAX_TP_LEVELS;
  return brokerOfContract(contract!.id)?.multipleTargets ? MAX_TP_LEVELS : 1;
}

/** Percent of the order per target. Targets without one split what the others leave. */
export function targetShares(tps: { percent?: number }[]): number[] {
  const set = tps.reduce((sum, tp) => sum + (tp.percent ?? 0), 0);
  const unset = tps.filter((tp) => tp.percent == null).length;
  const rest = unset > 0 ? Math.max(0, 100 - set) / unset : 0;
  return tps.map((tp) => tp.percent ?? rest);
}

/**
 * The targets an order of this size really gets, with their sizes. Sizes are whole steps and
 * never add up to more than the order; a share too small for one step is left out.
 */
export function splitTargets<T extends { size: number; percent?: number }>(
  tps: T[],
  orderSize: number,
  contract: Contract,
): T[] {
  const fitting = tps.slice(0, maxTargets(contract));
  if (fitting.length === 0 || orderSize <= 0) return [];
  if (fitting.length === 1) return [{ ...fitting[0], size: orderSize }];

  const { step } = sizingFor(contract);
  const shares = targetShares(fitting);
  let share = 0;
  let used = 0;
  return fitting.flatMap((tp, i) => {
    share = Math.min(100, share + shares[i]);
    // Rounding the running total, so steps lost on one target go to the next
    const upTo = roundSize(Math.floor((orderSize * share) / 100 / step + 1e-6) * step);
    const size = roundSize(upTo - used);
    used = upTo;
    return size > 0 ? [{ ...tp, percent: shares[i], size }] : [];
  });
}
