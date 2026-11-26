import type { AlertConditionType, AlertRepeat } from '../services/alertService';
import type { Timeframe } from '../store/slices/instrumentSlice';
import { COLOR_LABEL_TEXT } from './colors';

// Display names live with the other alert labels (alerts list, chart, menu share them).
export { ALERT_CONDITION_LABELS, ALERT_REPEAT_LABELS } from '../utils/alertDisplay';

/** Chart menu order. */
export const ALERT_CONDITIONS: AlertConditionType[] = ['crosses_above', 'crosses_below', 'closes_above', 'closes_below'];

export const ALERT_REPEATS: AlertRepeat[] = ['once', 'every_time'];

/** Fallback timeframe when the chart's own has no fixed period (tick charts). */
export const ALERT_FALLBACK_TIMEFRAME = '1m';

/** Server alert engine accepts `<n>s|m|h|D|W` labels only (no tick charts). */
const TIMED_TF = /^\d*[smhDW]$/;

export function isAlertTimeframe(tf: Timeframe): boolean {
  return TIMED_TF.test(tf.label);
}

export function isCrossCondition(c: AlertConditionType): boolean {
  return c === 'crosses_above' || c === 'crosses_below';
}

/** Cross direction that matches where the level sits relative to the market. */
export function crossFor(level: number, marketPrice: number | null): AlertConditionType {
  return marketPrice != null && level < marketPrice ? 'crosses_below' : 'crosses_above';
}

/** Chart line colors (white dashed — distinct from green/red order lines). */
export const ALERT_LINE_COLOR = 'rgba(255,255,255,0.85)';
export const ALERT_LINE_COLOR_PAUSED = 'rgba(255,255,255,0.35)';
export const ALERT_PRICE_TAG_COLOR = '#ffffff';

/** Chart label: chart-background fill with a white outline; faint divider before the bin. */
export const ALERT_LABEL_BG = COLOR_LABEL_TEXT; // same color the chart canvas is painted with
export const ALERT_LABEL_DIVIDER = 'rgba(255,255,255,0.35)';
export const ALERT_BIN_HOVER_BG = 'rgba(242,54,69,0.12)';
