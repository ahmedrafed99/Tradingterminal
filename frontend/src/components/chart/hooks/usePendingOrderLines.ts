import { useEffect, useRef } from 'react';
import type { Contract } from '../../../services/marketDataService';
import { useStore } from '../../../store/useStore';
import { usePendingOrders } from '../../../services/pendingOrders';
import { OrderType, OrderSide, OrderStatus } from '../../../types/enums';
import { PriceLevelPrimitive } from '../primitives/PriceLevelPrimitive';
import { isBracketLegPrice } from '../../../utils/bracketUtils';
import { BUY_COLOR, SELL_COLOR, LABEL_BG, CLOSE_BG, LABEL_TEXT, contrastText } from './labelUtils';
import { sizeCell } from './sizeCell';
import type { ChartRefs } from './types';

/**
 * Draws what the broker hasn't confirmed yet: fades the lines of orders being changed,
 * and shows a line for each new order that hasn't arrived. Run after the line hooks.
 */
export function usePendingOrderLines(refs: ChartRefs, contract: Contract | null, isOrderChart: boolean): void {
  const changes = usePendingOrders((s) => s.changes);
  const placements = usePendingOrders((s) => s.placements);
  const openOrders = useStore((s) => s.openOrders);
  const activeAccountId = useStore((s) => s.activeAccountId);
  const pendingBracketInfo = useStore((s) => s.pendingBracketInfo);
  const previewHideEntry = useStore((s) => s.previewHideEntry);
  const placed = useRef(new Map<string, PriceLevelPrimitive>());

  // Changes to existing orders. No deps array: line hooks may recreate primitives on any render.
  useEffect(() => {
    for (const entry of refs.orderEntries.current) {
      if (entry.meta.kind !== 'order') continue;
      const change = changes[entry.meta.order.id];
      entry.line.setPending(!!change, !!change?.visible);
    }

    // Stop / targets of an unfilled entry are drawn by the preview lines
    if (!contract || !pendingBracketInfo) return;
    refs.previewRoles.current.forEach((role, i) => {
      if (role.kind !== 'sl' && role.kind !== 'tp') return;
      const price = refs.previewPrices.current[i];
      const leg = openOrders.find((o) => o.status === OrderStatus.Suspended
        && String(o.contractId) === String(contract.id) && changes[o.id]
        && isBracketLegPrice(price, contract.tickSize, pendingBracketInfo)
        && Math.round((o.stopPrice ?? o.limitPrice ?? 0) / contract.tickSize) === Math.round(price / contract.tickSize));
      const change = leg && changes[leg.id];
      refs.previewLines.current[i]?.setPending(!!change, !!change?.visible);
    });
  });

  // New orders
  useEffect(() => {
    const series = refs.series.current;
    const lines = placed.current;
    if (!series) return;
    const wanted = isOrderChart && contract
      ? placements.filter((p) => p.visible && p.accountId === activeAccountId && String(p.contractId) === String(contract.id))
      : [];

    for (const [key, line] of lines) {
      if (wanted.some((p) => p.key === key)) continue;
      series.detachPrimitive(line);
      lines.delete(key);
    }

    for (const p of wanted) {
      if (lines.has(p.key)) continue;
      const isBuy = p.side === OrderSide.Buy;
      const sideColor = isBuy ? BUY_COLOR : SELL_COLOR;
      const isStop = p.type === OrderType.Stop;
      const labelBg = isStop ? SELL_COLOR : LABEL_BG;
      const line = new PriceLevelPrimitive({
        price: p.price,
        cellOrder: ['pnl', 'size', 'close'],
        cells: {
          pnl: { text: `${isBuy ? 'Buy' : 'Sell'} ${isStop ? 'Stop' : 'Limit'}`, bg: labelBg, color: contrastText(labelBg) },
          size: { ...sizeCell(contract, p.size), text: String(p.size), bg: sideColor, color: contrastText(sideColor) },
          close: { text: '✕', bg: CLOSE_BG, color: LABEL_TEXT },
        },
        labelPosition: 'right',
        lineColor: sideColor,
        priceLabel: { visible: true, tickSize: contract!.tickSize },
      });
      series.attachPrimitive(line);
      if (refs.container.current) line.setChartElement(refs.container.current);
      line.setPending(true, true);
      lines.set(p.key, line);
    }
  }, [placements, isOrderChart, contract, activeAccountId, previewHideEntry]);

  useEffect(() => () => {
    for (const line of placed.current.values()) refs.series.current?.detachPrimitive(line);
    placed.current.clear();
  }, []);
}
