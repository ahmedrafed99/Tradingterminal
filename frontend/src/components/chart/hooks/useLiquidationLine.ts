import { useEffect } from 'react';
import type { Contract } from '../../../services/marketDataService';
import { useStore } from '../../../store/useStore';
import { PriceLevelPrimitive } from '../primitives/PriceLevelPrimitive';
import { COLOR_LINE_LIQUIDATION, COLOR_TEXT_BRIGHT } from '../../../constants/colors';
import { liquidationPriceOf } from '../../../utils/liquidation';
import type { ChartRefs, ChartId } from './types';

/** Fixed line at the price where the open position would be liquidated. */
export function useLiquidationLine(refs: ChartRefs, contract: Contract | null, chartId: ChartId): void {
  useEffect(() => {
    if (chartId === 'backtest' || !contract) return;
    let line: PriceLevelPrimitive | null = null;
    let shown: number | null = null;

    const detach = () => {
      if (line) refs.series.current?.detachPrimitive(line);
      line = null;
      shown = null;
    };

    const draw = () => {
      const series = refs.series.current;
      if (!series) return;
      const { positions, activeAccountId } = useStore.getState();
      const price = liquidationPriceOf(positions, activeAccountId, contract.id);

      if (price == null) {
        detach();
        return;
      }
      if (price === shown) return;
      shown = price;
      if (line) {
        line.setPrice(price);
        return;
      }

      line = new PriceLevelPrimitive({
        price,
        lineColor: COLOR_LINE_LIQUIDATION,
        lineWidth: 2,
        lineStyle: 'dashed',
        priceLabel: { visible: true, tickSize: contract.tickSize, color: COLOR_LINE_LIQUIDATION, textColor: COLOR_TEXT_BRIGHT },
        labelPosition: 'mid',
        cellOrder: ['lbl'],
        cells: { lbl: { text: '⚠ Liq', bg: COLOR_LINE_LIQUIDATION, color: COLOR_TEXT_BRIGHT } },
      });
      series.attachPrimitive(line);
      line.setCoordinator(refs.drawingsPrimitive.current, 'liquidation');
    };

    draw();
    const unsub = useStore.subscribe(draw);
    return () => {
      unsub();
      detach();
    };
  }, [contract, chartId, refs]);
}
