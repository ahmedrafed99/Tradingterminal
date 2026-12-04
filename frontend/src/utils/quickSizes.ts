import type { Contract } from '../services/marketDataService';
import { sizingFor, snapSize } from './sizing';

/**
 * The quick-pick buttons under the order size. The user can replace the defaults; the lists are
 * saved separately for money, for whole contracts and for each decimal-sized symbol (the same
 * number means a very different order from one coin to another).
 */
export const MAX_QUICK_SIZES = 6;

const DEFAULT_QUICK_AMOUNTS = [25, 50, 100, 500, 1000];

export function quickSizesKey(contract: Contract | null | undefined, byAmount: boolean): string {
  if (byAmount) return 'currency';
  return sizingFor(contract).decimal ? contract!.id : 'contracts';
}

export const defaultQuickSizes = (contract: Contract | null | undefined, byAmount: boolean) =>
  byAmount ? DEFAULT_QUICK_AMOUNTS : sizingFor(contract).quickSizes;

/** Typed values turned into a usable list: valid for the instrument, unique, smallest first. */
export function cleanQuickSizes(values: string[], contract: Contract | null | undefined, byAmount: boolean): number[] {
  const sizing = sizingFor(contract);
  const numbers = values
    .map((v) => Number(v.trim().replace(',', '.')))
    .filter((v) => Number.isFinite(v) && v > 0)
    .map((v) => {
      if (byAmount) return Number(v.toFixed(2));
      return snapSize(sizing.decimal ? v : Math.round(v), sizing);
    })
    .filter((v) => v > 0);
  return [...new Set(numbers)].sort((a, b) => a - b).slice(0, MAX_QUICK_SIZES);
}
