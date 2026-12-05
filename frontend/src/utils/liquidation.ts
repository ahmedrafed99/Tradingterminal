import type { RealtimePosition } from '../adapters/types';

/** Where the account's open position on this contract would be liquidated, if the broker says. */
export function liquidationPriceOf(
  positions: RealtimePosition[],
  accountId: string | null,
  contractId: string,
): number | null {
  const pos = positions.find(
    (p) => p.accountId === accountId && String(p.contractId) === String(contractId) && p.size > 0,
  );
  return pos?.liquidationPrice && pos.liquidationPrice > 0 ? pos.liquidationPrice : null;
}

/** An update in which the position itself is untouched and only the liquidation price differs. */
export function isLiquidationOnlyUpdate(prev: RealtimePosition | undefined, next: RealtimePosition): boolean {
  return !!prev && prev.size === next.size && prev.type === next.type
    && prev.averagePrice === next.averagePrice && prev.liquidationPrice !== next.liquidationPrice;
}
