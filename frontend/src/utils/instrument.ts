import type { Contract } from '../services/marketDataService';

/**
 * Get ticks-per-point for an instrument.
 * Futures: Math.round(1 / tickSize) → 4 for tickSize=0.25.
 * Crypto: 1 (a "point" equals one tick).
 */
export function getTicksPerPoint(contract: Contract): number {
  return contract.ticksPerPoint ?? Math.round(1 / contract.tickSize);
}

/**
 * Convert a "points" offset to an absolute price offset.
 * Futures: 10 points * 0.25 * 4 = 10.00
 */
export function pointsToPrice(points: number, contract: Contract): number {
  return points * contract.tickSize * getTicksPerPoint(contract);
}

/**
 * Convert an absolute price offset back to points.
 */
export function priceToPoints(priceOffset: number, contract: Contract): number {
  return priceOffset / (contract.tickSize * getTicksPerPoint(contract));
}

/**
 * Convert points to ticks (gateway bracket API expects ticks).
 */
export function pointsToTicks(points: number, contract: Contract): number {
  return points * getTicksPerPoint(contract);
}

/**
 * Smallest stop / target distance in points. Whole contracts keep a one-point floor;
 * coins can sit well under a dollar, so their floor is one tick.
 */
export function minPoints(contract: Contract | null | undefined): number {
  return contract?.quantityUnit === 'units' ? 1 / getTicksPerPoint(contract) : 1;
}

/** Share of the price a coin's first +SL / +TP starts away from the entry. */
const COIN_BRACKET_SHARE = 0.005;
const FUTURES_BRACKET_POINTS = { sl: 10, tp: 20 };

/** Starting distance, in points, of a stop or target added from the chart. */
export function defaultBracketPoints(contract: Contract | null | undefined, kind: 'sl' | 'tp', price: number | null): number {
  if (contract?.quantityUnit !== 'units' || !price) return FUTURES_BRACKET_POINTS[kind];
  const share = COIN_BRACKET_SHARE * (kind === 'tp' ? 2 : 1);
  const ticks = Math.max(1, Math.round((price * share) / contract.tickSize));
  return ticks / getTicksPerPoint(contract);
}

/**
 * Round a price to the nearest valid tick.
 * Handles floating-point drift (e.g. 21150.250000000003 → 21150.25)
 * and genuinely misaligned prices (e.g. average price 21150.375 → 21150.50 or 21150.25).
 * Uses toFixed to eliminate IEEE 754 drift after the multiply (e.g. 0.1 * 33251 = 3325.1000000000002).
 */
export function roundToTick(price: number, tickSize: number): number {
  const s = tickSize.toString();
  const dot = s.indexOf('.');
  const decimals = dot < 0 ? 0 : s.length - dot - 1;
  return parseFloat((Math.round(price / tickSize) * tickSize).toFixed(decimals));
}

/**
 * Calculate P&L for a price difference, instrument, and position size.
 * The formula (priceDiff / tickSize) * tickValue * size is universal:
 *   Futures: (10 / 0.25) * 0.50 * 2 = $40
 *   Crypto:  tickValue === tickSize → reduces to priceDiff * size
 */
export function calcPnl(priceDiff: number, contract: Contract, size: number): number {
  return (priceDiff / contract.tickSize) * contract.tickValue * size;
}
