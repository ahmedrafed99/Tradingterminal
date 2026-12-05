/**
 * How far price moved in a trade's favour: in points and in percent of the entry price.
 * Pure — used wherever a P&L is shown.
 */

import { brokerOfContract } from '../constants/brokers';

interface Exit {
  price: number;
  size: number;
}

/** Price move per unit from the entry, averaged over the exits by size. Positive = in favour. */
export function averageMove(entryPrice: number, exits: Exit[], isLong: boolean): number {
  const size = exits.reduce((s, e) => s + e.size, 0);
  if (size <= 0) return 0;
  const moved = exits.reduce((s, e) => s + (e.price - entryPrice) * e.size, 0);
  return (isLong ? moved : -moved) / size;
}

/**
 * A per-unit move as the points shown for a trade. Futures add up every contract's points;
 * where sizes are amounts of a coin that sum would just repeat the P&L, so the move stays as is.
 */
function pointsOf(contractId: string, move: number, size: number): number {
  return brokerOfContract(contractId)?.pointsPerUnit ? move : move * size;
}

export function tradePoints(contractId: string, entryPrice: number, exits: Exit[], isLong: boolean): number {
  const size = exits.reduce((s, e) => s + e.size, 0);
  return pointsOf(contractId, averageMove(entryPrice, exits, isLong), size);
}

/**
 * Net result (after fees and commissions) as points and percent: the price move that would
 * have made that money without costs. Null when what a point is worth isn't known yet.
 */
export function netResult(
  contractId: string,
  contract: { tickSize: number; tickValue: number } | null | undefined,
  entryPrice: number,
  size: number,
  net: number,
): { points: number; percent: number | null } | null {
  const pointValue = brokerOfContract(contractId)?.pointsPerUnit
    ? 1
    : contract ? contract.tickValue / contract.tickSize : 0;
  if (!(pointValue > 0) || size <= 0) return null;
  const move = net / (pointValue * size);
  return { points: pointsOf(contractId, move, size), percent: movePercent(entryPrice, move) };
}

/** A price move as a percentage of the entry price (leverage not counted). */
export function movePercent(entryPrice: number, move: number): number | null {
  return entryPrice > 0 ? (move / entryPrice) * 100 : null;
}
