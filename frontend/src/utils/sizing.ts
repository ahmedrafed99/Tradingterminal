import type { Contract } from '../services/marketDataService';

/**
 * How an instrument's order size is entered: whole futures contracts, or a decimal size —
 * CFD lots or coins — with the symbol's own minimum and step.
 */
export interface Sizing {
  decimal: boolean;
  label: string;
  min: number;
  max: number;
  step: number;
  precision: number;
  /** Size put in the box when the instrument is picked. */
  initial: number;
  quickSizes: number[];
}

const CONTRACTS: Sizing = {
  decimal: false, label: 'Contracts', min: 1, max: Infinity, step: 1, precision: 0, initial: 1, quickSizes: [1, 2, 3, 4, 5],
};

/** Quick-pick buttons, as multiples of the starting size: lots 0.01 → 0.01 … 1, coins 0.001 → 0.001 … 0.05. */
const QUICK_MULTIPLES = { lots: [1, 5, 10, 50, 100], units: [1, 2, 5, 10, 50] };

/** Strips float noise such as 0.060000000000000005. */
export const roundSize = (v: number) => Number(v.toFixed(8));

export const isDecimalSized = (contract: Contract | null | undefined) => !!contract?.quantityUnit;

export function sizingFor(contract: Contract | null | undefined): Sizing {
  const unit = contract?.quantityUnit;
  if (!contract || !unit) return CONTRACTS;
  const step = contract.quantityStep || 0.01;
  const min = contract.minQuantity || step;
  const max = contract.maxQuantity || Infinity;
  const initial = contract.defaultQuantity || min;
  return {
    decimal: true,
    label: unit === 'lots' ? 'Lots' : `Size (${contract.unitName ?? 'units'})`,
    min,
    max,
    step,
    precision: roundSize(step).toFixed(8).replace(/0+$/, '').split('.')[1]?.length ?? 0,
    initial,
    quickSizes: QUICK_MULTIPLES[unit].map((m) => roundSize(initial * m)).filter((v) => v <= max),
  };
}

/** What a decimal size is counted in ("lots", "BTC"); null for whole contracts. */
export const quantityName = (contract: Contract | null | undefined) =>
  !contract?.quantityUnit ? null : contract.quantityUnit === 'lots' ? 'lots' : contract.unitName ?? 'units';

/** Nearest size the instrument accepts. */
export function snapSize(value: number, sizing: Sizing): number {
  if (!sizing.decimal) return Math.max(1, value);
  const stepped = Math.round(value / sizing.step) * sizing.step;
  return roundSize(Math.min(sizing.max, Math.max(sizing.min, stepped)));
}
