import type { BracketContract } from '../types/bracket';

/** Points to a price offset (same formula as frontend/src/utils/instrument.ts). */
export function pointsToPrice(points: number, contract: BracketContract): number {
  return points * contract.tickSize * contract.ticksPerPoint;
}

/** A price offset back to points. */
export function priceToPoints(priceOffset: number, contract: BracketContract): number {
  return priceOffset / (contract.tickSize * contract.ticksPerPoint);
}

/**
 * Round a price to the nearest valid tick, eliminating IEEE-754 drift.
 */
export function roundToTick(price: number, tickSize: number): number {
  const decimals = (tickSize.toString().split('.')[1] ?? '').length;
  return parseFloat((Math.round(price / tickSize) * tickSize).toFixed(decimals));
}
