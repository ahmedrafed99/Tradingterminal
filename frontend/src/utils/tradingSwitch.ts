/**
 * Rules of the trading switch. While it is off, only orders that shrink an open
 * position go through. Check at the places where the user starts a trade, never on
 * the paths that manage an existing one (stop/target drags, close).
 */
import { useStore } from '../store/useStore';
import { OrderSide, PositionType } from '../types/enums';
import { showToast } from './toast';
import type { RealtimePosition } from '../services/realtimeService';

export const NEW_TRADES_OFF_TITLE = 'Trading is disabled';
export const NEW_TRADES_OFF_MESSAGE = 'Trading is disabled. Enable it in the order panel to place this order.';

/** Turns the switch back off. An unsent preview goes with it, as its checkbox gets locked. */
export function disableTrading(): void {
  const { previewEnabled, previewHideEntry, togglePreview, setNewTradesOff } = useStore.getState();
  // previewHideEntry: the lines belong to a limit order already resting, so they stay
  if (previewEnabled && !previewHideEntry) togglePreview();
  setNewTradesOff(true);
}

export interface TradeIntent {
  accountId: string;
  contractId: string;
  side: OrderSide;
  size: number;
}

/** True when the order only closes part or all of an open position. */
export function reducesPosition(positions: RealtimePosition[], order: TradeIntent): boolean {
  const position = positions.find(
    (p) => p.accountId === order.accountId && String(p.contractId) === String(order.contractId) && p.size > 0,
  );
  if (!position) return false;
  const closingSide = position.type === PositionType.Long ? OrderSide.Sell : OrderSide.Buy;
  return order.side === closingSide && order.size <= position.size;
}

export function isNewTradeRefused(order: TradeIntent): boolean {
  const { newTradesOff, positions } = useStore.getState();
  return newTradesOff && !reducesPosition(positions, order);
}

function notifyBlocked(): void {
  useStore.getState().noteBlockedAttempt();
  showToast('warning', NEW_TRADES_OFF_TITLE, 'Nothing was placed. Click and hold Enable trading in the order panel.');
}

/** For a click that would place an order: true (and tells the user) when it must not go out. */
export function blockNewTrade(order: TradeIntent): boolean {
  if (!isNewTradeRefused(order)) return false;
  notifyBlocked();
  return true;
}

/** For setting up something that trades later (arming a condition, starting a strategy). */
export function blockNewSetup(): boolean {
  if (!useStore.getState().newTradesOff) return false;
  notifyBlocked();
  return true;
}
