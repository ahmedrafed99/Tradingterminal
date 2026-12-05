import { useState, useRef, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/useStore';
import { RESULT_HOVER_CELL, RESULT_HOVER_VALUE, SECTION_LABEL } from '../../constants/styles';
import { orderService } from '../../services/orderService';
import { positionService } from '../../services/positionService';
import { bracketEngine } from '../../services/bracketEngine';
import { OrderType, OrderSide, PositionType } from '../../types/enums';
import { markAsManualClose } from '../../services/manualCloseTracker';
import { showToast, errorMessage } from '../../utils/toast';
import { calcPnl, roundToTick } from '../../utils/instrument';
import { formatPrice, priceDigits } from '../../utils/formatters';
import { useCurrencySymbol } from '../../utils/money';
import { movePercent } from '../../utils/priceMove';
import { PnlPercent } from '../shared/PnlPercent';

export function PositionDisplay() {
  const { positions, orderContract, lastPrice, activeAccountId, pnlMode, setPnlMode } = useStore(useShallow((s) => ({
    positions: s.positions,
    orderContract: s.orderContract,
    lastPrice: s.lastPrice,
    activeAccountId: s.activeAccountId,
    pnlMode: s.pnlMode,
    setPnlMode: s.setPnlMode,
  })));
  const cur = useCurrencySymbol();
  const pnlRef = useRef<number>(0);
  const priceDiffRef = useRef<number>(0);
  const togglePnlMode = useCallback(() => setPnlMode(pnlMode === '$' ? 'points' : '$'), [pnlMode, setPnlMode]);

  const pos = orderContract ? positions.find((p) => p.accountId === activeAccountId && String(p.contractId) === String(orderContract.id)) : undefined;
  const hasPos = pos != null && pos.size !== 0;

  if (!orderContract || !hasPos) {
    return (
      <div className="border-t border-(--color-border) mt-2 pt-3">
        <div className={`${SECTION_LABEL} mb-1 text-center`}>Position</div>
        <div className="text-xs text-(--color-text-dim) text-center">No position</div>
      </div>
    );
  }

  const isLong = pos.type === PositionType.Long;
  const sign = isLong ? '+' : '-';

  if (lastPrice != null) {
    const rawDiff = isLong
      ? lastPrice - pos.averagePrice
      : pos.averagePrice - lastPrice;
    priceDiffRef.current = roundToTick(rawDiff, orderContract.tickSize);
    pnlRef.current = calcPnl(rawDiff, orderContract, pos.size);
  }
  const pnl = pnlRef.current;
  const priceDiff = priceDiffRef.current;

  const inProfit = pnl > 0;

  const pnlColor = pnl > 0 ? 'var(--color-buy)' : pnl < 0 ? 'var(--color-sell)' : 'var(--color-text-muted)';
  const dirColor = isLong ? 'var(--color-buy)' : 'var(--color-sell)';
  // Subtle tinted glow behind P&L
  const pnlBg = pnl > 0
    ? 'color-mix(in srgb, var(--color-buy) 8%, transparent)'
    : pnl < 0 ? 'color-mix(in srgb, var(--color-sell) 8%, transparent)' : 'transparent';

  return (
    <div className="border-t border-(--color-border) mt-2" style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 16 }}>
      <div className={`${SECTION_LABEL} text-center`}>Position</div>
      {/* Position card — left accent bar indicates direction */}
      <div
        className="rounded overflow-hidden"
        style={{
          background: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderLeftWidth: 3,
          borderLeftColor: dirColor,
        }}
      >
        {/* Top section: direction badge + size + entry */}
        <div style={{ padding: '10px 12px 8px' }}>
          <div className="flex items-center justify-center">
            <div className="flex items-center" style={{ gap: 6 }}>
              <span
                className="text-xs uppercase"
                style={{
                  color: dirColor,
                  letterSpacing: '0.04em',
                }}
              >
                {isLong ? 'Long' : 'Short'}
              </span>
              <span className="text-xs text-(--color-text)">
                {sign}{pos.size} @ {formatPrice(pos.averagePrice, priceDigits(orderContract))}
              </span>
            </div>
          </div>
        </div>

        {/* P&L section — hero element, click to toggle $ / points */}
        <div
          className={`${RESULT_HOVER_CELL} transition-colors`}
          style={{ background: pnlBg, padding: '8px 12px', textAlign: 'center' }}
          onClick={togglePnlMode}
          title={pnlMode === '$' ? 'Switch to points' : `Switch to ${cur}`}
        >
          <div
            className="tabular-nums"
            style={{ color: pnlColor, fontSize: 18, lineHeight: 1.1, letterSpacing: '-0.02em' }}
          >
            <span className={RESULT_HOVER_VALUE}>
              {pnlMode === '$'
                ? `${pnl >= 0 ? '+' : ''}${pnl.toFixed(2)} ${cur}`
                : `${priceDiff >= 0 ? '+' : ''}${priceDiff.toFixed(priceDigits(orderContract))} pts`}
            </span>
            <PnlPercent value={movePercent(pos.averagePrice, priceDiff)} className="ml-1.5 text-xs" />
          </div>
        </div>
      </div>

      {/* Action buttons */}
      <div className="flex gap-1.5">
        <MoveToBEButton
          accountId={activeAccountId}
          contractId={orderContract.id}
          positionSide={isLong ? 'long' : 'short'}
          size={pos.size}
          entryPrice={pos.averagePrice}
          tickSize={orderContract.tickSize}
          disabled={!inProfit}
        />
        <ClosePositionButton
          accountId={activeAccountId}
          contractId={orderContract.id}
        />
      </div>
    </div>
  );
}

function MoveToBEButton({
  accountId,
  contractId,
  positionSide,
  size,
  entryPrice,
  tickSize,
  disabled,
}: {
  accountId: string | null;
  contractId: string;
  positionSide: 'long' | 'short';
  size: number;
  entryPrice: number;
  tickSize: number;
  disabled: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const openOrders = useStore((s) => s.openOrders);

  async function handleClick() {
    if (!accountId) return;
    setBusy(true);
    try {
      // If bracket engine has an active session with an SL, use it
      if (bracketEngine.hasActiveSession()) {
        await bracketEngine.moveSLToBreakeven();
        return;
      }

      // Naked position: find existing SL order for this contract to modify, or place a new one
      const existingSL = openOrders.find(
        (o) =>
          String(o.contractId) === String(contractId) &&
          (o.type === OrderType.Stop || o.type === OrderType.TrailingStop),
      );

      const bePrice = roundToTick(entryPrice, tickSize);
      if (existingSL) {
        await orderService.modifyOrder({
          accountId,
          orderId: existingSL.id,
          stopPrice: bePrice,
        });
      } else {
        // Place a new stop order at breakeven — SL side is opposite of position
        await orderService.placeOrder({
          accountId,
          contractId,
          type: OrderType.Stop,
          side: positionSide === 'long' ? OrderSide.Sell : OrderSide.Buy,
          size,
          stopPrice: bePrice,
        });
      }
    } catch (err) {
      showToast('error', 'Failed to move SL to breakeven', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      onClick={handleClick}
      disabled={busy || disabled}
      className="flex-1 py-2.5 rounded text-xs transition-colors
                 bg-(--color-input) border border-(--color-border) text-(--color-text-bright) cursor-pointer disabled:text-(--color-text-muted) disabled:cursor-not-allowed"
    >
      {busy ? '...' : 'SL to BE'}
    </button>
  );
}

function ClosePositionButton({
  accountId,
  contractId,
}: {
  accountId: string | null;
  contractId: string;
}) {
  const [busy, setBusy] = useState(false);

  async function handleClick() {
    if (!accountId) return;
    setBusy(true);
    try {
      markAsManualClose(contractId);
      await positionService.closePosition(accountId, contractId);
    } catch (err) {
      showToast('error', 'Failed to close position', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      onClick={handleClick}
      disabled={busy}
      className="flex-1 py-2.5 rounded text-xs text-(--color-text-bright) transition-colors
                 bg-(--color-btn-sell) hover:bg-(--color-btn-sell-hover) cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
    >
      {busy ? 'Closing...' : 'Close'}
    </button>
  );
}
