import type { Contract } from '../../../services/marketDataService';
import { useStore } from '../../../store/useStore';
import { canSizeByAmount, valueOfOne } from '../../../utils/amountSizing';
import { currencySymbol } from '../../../utils/money';
import type { PriceLevelCell } from '../primitives/PriceLevelPrimitive';

const toggleSizeDisplay = () => {
  const s = useStore.getState();
  s.setSizeDisplay(s.sizeDisplay === 'quantity' ? 'value' : 'quantity');
};

/**
 * Content of a chart label's quantity cell. Where a quantity can be worth money (coins, lots),
 * a click switches every label between quantity and value; whole contracts stay as they are.
 * The value is taken at the line's own price, unless `priceOf` gives another one.
 */
export function sizeCell(
  contract: Contract | null | undefined,
  size: number,
  priceOf?: () => number | null,
): Partial<PriceLevelCell> & { text: string } {
  const text = String(size);
  if (!canSizeByAmount(contract)) return { text, hoverOnlyIfClickable: true };
  return {
    text,
    hoverOnlyIfClickable: true,
    onClick: toggleSizeDisplay,
    liveText: (linePrice) => {
      const price = priceOf?.() ?? linePrice;
      if (useStore.getState().sizeDisplay === 'quantity' || !price) return text;
      const value = size * valueOfOne(contract!, price);
      return `${currencySymbol()}${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    },
  };
}
