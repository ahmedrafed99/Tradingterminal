import { memo, useState, useCallback } from 'react';
import { Z } from '../../constants/layout';
import { TABLE_ROW_STRIPE } from '../../constants/styles';
import { orderService } from '../../services/orderService';
import type { Contract } from '../../services/marketDataService';
import { useStore } from '../../store/useStore';
import { OrderType, OrderSide } from '../../types/enums';
import { useContracts } from '../../hooks/useContracts';
import { ContractSymbol } from '../shared/ContractSymbol';
import { priceDigits } from '../../utils/formatters';

const TYPE_LABELS: Record<number, string> = {
  [OrderType.Limit]: 'Limit',
  [OrderType.Market]: 'Market',
  [OrderType.Stop]: 'Stop',
  [OrderType.TrailingStop]: 'Trail',
};

const cols = 'grid-cols-[0.7fr_0.8fr_1fr_0.5fr_1fr_0.4fr]';

interface OrderRowProps {
  order: { id: string; side: number; type: number; contractId: string; size: number; limitPrice?: number | null; stopPrice?: number | null };
  contract: Contract | null;
  index: number;
  cancelling: boolean;
  onCancel: (orderId: string) => void;
}

const OrderRow = memo(function OrderRow({ order, contract, index, cancelling, onCancel }: OrderRowProps) {
  const isBuy = order.side === OrderSide.Buy;
  const price = order.type === OrderType.Stop || order.type === OrderType.TrailingStop
    ? order.stopPrice
    : order.limitPrice;
  const stripe = index % 2 === 1 ? TABLE_ROW_STRIPE : '';

  return (
    <div className={`${stripe} row-hover`}>
      <div className={`grid ${cols} items-center h-7 pl-4`} style={{ width: '70%' }}>
        <div className="px-3 text-center whitespace-nowrap">
          <span className={isBuy ? 'text-(--color-buy)' : 'text-(--color-sell)'}>
            {isBuy ? 'Buy' : 'Sell'}
          </span>
        </div>
        <div className="px-3 text-center text-(--color-text) whitespace-nowrap">
          {TYPE_LABELS[order.type] ?? order.type}
        </div>
        <div className="px-3 text-center text-(--color-text) whitespace-nowrap">
          <ContractSymbol contract={contract} contractId={order.contractId} />
        </div>
        <div className="px-3 text-center text-(--color-text)">{order.size}</div>
        <div className="px-3 text-center text-(--color-text) whitespace-nowrap">
          {price != null ? price.toFixed(priceDigits(contract)) : '\u2014'}
        </div>
        <div className="px-3 flex items-center justify-center">
          <button
            onClick={() => onCancel(order.id)}
            disabled={cancelling}
            className="flex items-center justify-center rounded-full text-(--color-sell) opacity-60 hover:opacity-100 hover:bg-(--color-border)/30 transition-all disabled:opacity-50"
            style={{ width: 22, height: 22 }}
            title="Cancel order"
          >
            {cancelling ? '...' : '\u2715'}
          </button>
        </div>
      </div>
    </div>
  );
});

export function OrdersTab() {
  const openOrders = useStore((s) => s.openOrders);
  const activeAccountId = useStore((s) => s.activeAccountId);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const contractOf = useContracts(openOrders.map((o) => o.contractId));

  const handleCancel = useCallback(async (orderId: string) => {
    if (activeAccountId == null) return;
    setCancellingId(orderId);
    try {
      await orderService.cancelOrder(activeAccountId, orderId);
    } catch {
      // Failure is visible — order stays in the list
    } finally {
      setCancellingId(null);
    }
  }, [activeAccountId]);

  return (
    <div className="text-xs" style={{ fontFeatureSettings: '"tnum"' }}>
      {/* Header */}
      <div className="sticky top-0 bg-(--color-panel) border-b border-(--color-border)" style={{ zIndex: Z.HEADER }}>
        <div className={`grid ${cols} items-center h-8 text-(--color-text-muted) pl-4`} style={{ width: '70%' }}>
          <div className="px-3 text-center">Side</div>
          <div className="px-3 text-center">Type</div>
          <div className="px-3 text-center">Symbol</div>
          <div className="px-3 text-center">Qty</div>
          <div className="px-3 text-center">Price</div>
          <div className="px-3 text-center"></div>
        </div>
      </div>

      {/* Rows */}
      {openOrders.length === 0 ? (
        <div className="flex items-center justify-center text-(--color-text-dim) text-xs" style={{ height: 120 }}>
          No open orders
        </div>
      ) : (
        openOrders.map((order, i) => (
          <OrderRow
            key={order.id}
            order={order}
            contract={contractOf(order.contractId)}
            index={i}
            cancelling={cancellingId === order.id}
            onCancel={handleCancel}
          />
        ))
      )}
    </div>
  );
}
