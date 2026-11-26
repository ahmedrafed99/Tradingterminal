import type { AlertConditionType, AlertRepeat, AlertStatus, PriceAlert } from '../services/alertService';
import { parseViewOnlyId } from './viewOnly';
import { shortSymbol } from './formatters';

/** Broker (non view-only) instruments all come from this gateway. */
export const BROKER_EXCHANGE_LABEL = 'ProjectX';

export const ALERT_CONDITION_LABELS: Record<AlertConditionType, string> = {
  crosses_above: 'Cross Above',
  crosses_below: 'Cross Below',
  closes_above: 'Close Above',
  closes_below: 'Close Below',
};

export const ALERT_REPEAT_LABELS: Record<AlertRepeat, string> = {
  once: 'Once',
  every_time: 'Every time',
};

export const ALERT_STATUS_LABELS: Record<AlertStatus, string> = {
  active: 'Active',
  paused: 'Paused',
  triggered: 'Triggered',
  expired: 'Expired',
};

export const ALERT_STATUS_COLORS: Record<AlertStatus, string> = {
  active: 'text-(--color-buy)',
  paused: 'text-(--color-text-muted)',
  triggered: 'text-(--color-accent)',
  expired: 'text-(--color-text-muted)',
};

/** Display symbol, e.g. "BTCUSDT.P" or "MNQH6". */
export function alertSymbol(a: PriceAlert): string {
  if (a.contractName) return a.contractName;
  return parseViewOnlyId(a.contractId)?.symbol ?? shortSymbol(a.contractId);
}

/** Exchange id for view-only instruments (binance, okx…), null for broker instruments. */
export function alertExchangeId(a: PriceAlert): string | null {
  return parseViewOnlyId(a.contractId)?.exchange ?? null;
}

export function formatAlertPrice(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 8 });
}
