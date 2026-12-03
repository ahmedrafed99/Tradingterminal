import type { Contract } from '../services/marketDataService';

/**
 * How an instrument's order size is entered: whole futures contracts, or CFD lots
 * (decimal, with the broker's own minimum / step per symbol).
 */
export interface Sizing {
  lots: boolean;
  label: 'Contracts' | 'Lots';
  min: number;
  max: number;
  step: number;
  precision: number;
  quickSizes: number[];
}

const CONTRACTS: Sizing = {
  lots: false, label: 'Contracts', min: 1, max: Infinity, step: 1, precision: 0, quickSizes: [1, 2, 3, 4, 5],
};

/** Quick-pick buttons for lots, as multiples of the symbol's minimum (0.01 → 0.01 … 1). */
const LOT_MULTIPLES = [1, 5, 10, 50, 100];

/** Strips float noise such as 0.060000000000000005. */
export const roundSize = (v: number) => Number(v.toFixed(8));

export const isLotSized = (contract: Contract | null | undefined) => contract?.quantityUnit === 'lots';

export function sizingFor(contract: Contract | null | undefined): Sizing {
  if (!contract || !isLotSized(contract)) return CONTRACTS;
  const step = contract.quantityStep || 0.01;
  const min = contract.minQuantity || step;
  const max = contract.maxQuantity || Infinity;
  return {
    lots: true,
    label: 'Lots',
    min,
    max,
    step,
    precision: roundSize(step).toString().split('.')[1]?.length ?? 0,
    quickSizes: LOT_MULTIPLES.map((m) => roundSize(min * m)).filter((v) => v <= max),
  };
}

/** Nearest size the instrument accepts. */
export function snapSize(value: number, sizing: Sizing): number {
  if (!sizing.lots) return Math.max(1, value);
  const stepped = Math.round(value / sizing.step) * sizing.step;
  return roundSize(Math.min(sizing.max, Math.max(sizing.min, stepped)));
}
