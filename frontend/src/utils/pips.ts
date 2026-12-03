import type { Contract } from '../services/marketDataService';

/**
 * A price distance (spread, trail offset) in pips, for instruments that define a pip size.
 * Others keep the caller's own price format.
 */
export function formatDistance(
  distance: number,
  contract: Contract | null | undefined,
  asPrice: (distance: number) => string,
): string {
  if (!contract?.pipSize) return asPrice(distance);
  // One pip decimal per price digit finer than a pip (EURUSD: 5 digits, 4th is the pip → 1)
  const decimals = Math.max(0, Math.round(Math.log10(contract.pipSize / contract.tickSize)));
  return (distance / contract.pipSize).toFixed(decimals);
}
