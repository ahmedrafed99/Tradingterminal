import type { Contract } from '../services/marketDataService';
import { isDecimalSized, quantityName, roundSize, sizingFor } from './sizing';

/**
 * Sizing an order by money: the user types the value to buy or sell in the account's currency
 * and the quantity follows the price. For instruments with decimal sizes (CFD lots, coins);
 * whole futures contracts are sized by quantity only.
 */
export type SizeUnit = 'quantity' | 'currency';

/** How much the + / − controls change an amount by. */
export const AMOUNT_STEP = 10;

interface SizeState {
  orderContract: Contract | null;
  orderType: 'market' | 'limit';
  limitPrice: number | null;
  lastPrice: number | null;
  orderSize: number;
  sizeUnit: SizeUnit;
  orderAmount: number | null;
}

/** A tick value of 0 means the broker's currency couldn't be converted, so money can't be worked out. */
export const canSizeByAmount = (contract: Contract | null | undefined) =>
  isDecimalSized(contract) && contract!.tickValue > 0;

export const isAmountSized = (s: Pick<SizeState, 'sizeUnit' | 'orderContract'>) =>
  s.sizeUnit === 'currency' && canSizeByAmount(s.orderContract);

/** The price the order is expected at: the limit price, or the last trade for a market order. */
const orderPrice = (s: SizeState) => (s.orderType === 'limit' ? s.limitPrice : s.lastPrice);

/** Value of one coin / one lot at a price, in the account's currency. */
export const valueOfOne = (contract: Contract, price: number) => (price * contract.tickValue) / contract.tickSize;

/** What a size is worth now (2 decimals), or null without a price. */
export function amountForSize(s: SizeState, size: number): number | null {
  const price = orderPrice(s);
  if (!price || !canSizeByAmount(s.orderContract)) return null;
  return Number((size * valueOfOne(s.orderContract!, price)).toFixed(2));
}

/** The largest size the amount pays for — rounded down to the step, so it never costs more. */
function sizeForAmount(contract: Contract, amount: number, price: number): number {
  const { step } = sizingFor(contract);
  const steps = Math.floor(amount / valueOfOne(contract, price) / step + 1e-9);
  return roundSize(steps * step);
}

/** Why an order sized by money can't be sent, or null when it can. */
export function amountProblem(s: SizeState): string | null {
  if (!isAmountSized(s)) return null;
  if (!s.orderAmount) return 'Enter an amount';
  const price = orderPrice(s);
  if (!price) return s.orderType === 'limit' ? 'Enter a limit price' : 'Waiting for a price';
  const { min, max } = sizingFor(s.orderContract);
  const size = sizeForAmount(s.orderContract!, s.orderAmount, price);
  if (size < min) return `Amount is below the smallest size (${min})`;
  if (size > max) return `Amount is above the largest size (${max})`;
  return null;
}

/** The state as a limit order at `price`, its size following the amount when sizing by money. */
export function atLimitPrice<S extends SizeState>(state: S, price: number): S {
  const patch: Partial<SizeState> = { orderType: 'limit', limitPrice: price };
  return { ...state, ...withAmountSize<SizeState, Partial<SizeState>>(state, patch) };
}

/** The order size as the user is entering it, with its unit: "0.00034 BTC", "$18.41", or "2" contracts. */
export function orderSizeLabel(s: SizeState, currencySign: string): string {
  if (isAmountSized(s)) {
    return `${currencySign}${(s.orderAmount ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  }
  const unit = quantityName(s.orderContract);
  return unit ? `${s.orderSize} ${unit}` : String(s.orderSize);
}

/** A store update with the order size brought in line with the amount, when sizing by money. */
export function withAmountSize<S extends SizeState, P extends Partial<S>>(state: S, patch: P): P {
  const next = { ...state, ...patch };
  if (!isAmountSized(next) || amountProblem(next)) return patch;
  return { ...patch, orderSize: sizeForAmount(next.orderContract!, next.orderAmount!, orderPrice(next)!) };
}
