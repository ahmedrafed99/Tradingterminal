/**
 * Trigger conditions shared by conditional orders and price alerts.
 *
 * Pure logic only (no I/O): the condition vocabulary, timeframe parsing and
 * the "is this condition met?" checks. Both engines call into here so a
 * condition means exactly the same thing wherever it is used.
 *
 *   closes_above / closes_below  — evaluated once, on a completed bar's close
 *   crosses_above / crosses_below — evaluated live: previous price on one side
 *                                   of the trigger, current price on the other
 */

import { z } from 'zod';

export const TriggerConditionEnum = z.enum(['crosses_above', 'crosses_below', 'closes_above', 'closes_below']);
export type TriggerCondition = z.infer<typeof TriggerConditionEnum>;

/** Close conditions need a finished bar; cross conditions fire on live price moves. */
export function isCloseCondition(type: TriggerCondition): type is 'closes_above' | 'closes_below' {
  return type === 'closes_above' || type === 'closes_below';
}

export function isCrossCondition(type: TriggerCondition): type is 'crosses_above' | 'crosses_below' {
  return type === 'crosses_above' || type === 'crosses_below';
}

/** Completed bar close vs trigger. */
export function isCloseConditionMet(
  type: 'closes_above' | 'closes_below',
  triggerPrice: number,
  close: number,
): boolean {
  return type === 'closes_above' ? close > triggerPrice : close < triggerPrice;
}

/**
 * Price moved from one side of the trigger to the other since the previous observation.
 * `low` / `high` are the extremes reached since then (wicks included), so a spike
 * that touches the level and comes back between two observations still counts.
 * Touching the level counts as crossing; starting exactly on it does not.
 */
export function isCrossConditionMet(
  type: 'crosses_above' | 'crosses_below',
  triggerPrice: number,
  prevPrice: number,
  low: number,
  high: number,
): boolean {
  return type === 'crosses_above'
    ? prevPrice < triggerPrice && high >= triggerPrice
    : prevPrice > triggerPrice && low <= triggerPrice;
}

// ---------------------------------------------------------------------------
// Timeframes
// ---------------------------------------------------------------------------

/** BarUnit codes used across the app: 1 Second, 2 Minute, 3 Hour, 4 Day, 5 Week. */
const UNIT_BY_SUFFIX: Record<string, { unit: number; sec: number }> = {
  s: { unit: 1, sec: 1 },
  m: { unit: 2, sec: 60 },
  h: { unit: 3, sec: 3600 },
  d: { unit: 4, sec: 86_400 },
  w: { unit: 5, sec: 604_800 },
};

export interface TimeframeSpec {
  unit: number;
  unitNumber: number;
  periodSec: number;
}

/**
 * Parse a timeframe label ("1m", "15m", "4h", "D", "2D", "W") into bar units.
 * Returns null for labels that have no fixed time period (e.g. tick charts "100T").
 */
export function parseTimeframe(label: string): TimeframeSpec | null {
  const m = /^(\d*)([smhdw])$/i.exec(label.trim());
  if (!m) return null;
  // Minutes are lowercase "m"; uppercase "M" (month) has no fixed period.
  if (m[2] === 'M') return null;
  const base = UNIT_BY_SUFFIX[m[2].toLowerCase()];
  const unitNumber = m[1] ? Number(m[1]) : 1;
  if (!base || !Number.isFinite(unitNumber) || unitNumber <= 0) return null;
  return { unit: base.unit, unitNumber, periodSec: base.sec * unitNumber };
}

/**
 * Timeframes a conditional order can use: the only ones the server watches for candle closes.
 * The app offers the same list (frontend constants/conditionTimeframes.ts).
 */
export const CONDITION_TIMEFRAMES: Record<string, TimeframeSpec> = Object.fromEntries(
  ['1m', '3m', '5m', '15m', '30m', '1h', '4h', 'D'].map((label) => [label, parseTimeframe(label)!]),
);

export const isConditionTimeframe = (label: string) => Object.keys(CONDITION_TIMEFRAMES).includes(label);

const WEEK_SEC = 604_800;
/** The Unix epoch fell on a Thursday; exchanges start weekly bars on Monday 00:00 UTC. */
const WEEK_ANCHOR_SEC = 4 * 86_400;

/**
 * Start (epoch seconds) of the UTC-aligned bar that contains `ms`
 * (weekly bars start on Monday). Only an estimate for sources whose
 * sessions don't start at midnight UTC — use the source's own bar times when exact matters.
 */
export function barStartSec(ms: number, periodSec: number): number {
  const anchor = periodSec % WEEK_SEC === 0 ? WEEK_ANCHOR_SEC : 0;
  const sec = ms / 1000 - anchor;
  return Math.floor(sec / periodSec) * periodSec + anchor;
}
