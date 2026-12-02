/**
 * Pure math of the long / short position drawing: level dragging, labels and
 * how the trade played out on the candles it covers.
 */
import type { PositionDrawing } from '../../../types/drawing';
import type { Contract } from '../../../services/marketDataService';
import { roundToTick } from '../../../utils/instrument';

export type PositionLevels = Pick<PositionDrawing, 'side' | 'entryPrice' | 'targetPrice' | 'stopPrice'>;
export type PositionLevelHandle = 'entry' | 'target' | 'stop';

export interface PositionCandle { high: number; low: number; close: number }

export interface PositionOutcome {
  /** Bar where price first reached the entry. */
  fillIndex: number;
  /** Bar where the trade ended, or the latest bar inside the box while it is open. */
  endIndex: number;
  exitPrice: number;
  hit: 'target' | 'stop' | null;
}

/**
 * Walk the candles in [from, to]. The trade starts on the first candle that
 * reaches the entry and ends on the first later candle that reaches the stop or
 * target; when one candle reaches both, the stop wins (order unknown).
 * Returns null while price never reached the entry.
 */
export function positionOutcome(
  candleAt: (index: number) => PositionCandle | null,
  from: number,
  to: number,
  { side, entryPrice, targetPrice, stopPrice }: PositionLevels,
): PositionOutcome | null {
  const long = side === 'long';
  let fillIndex: number | null = null;
  let endIndex = 0;
  let exitPrice = entryPrice;
  let prevClose: number | null = candleAt(from - 1)?.close ?? null;

  for (let i = from; i <= to; i++) {
    const c = candleAt(i);
    if (!c) continue;
    if (fillIndex === null) {
      // A gap across the entry also fills it
      const low = Math.min(c.low, prevClose ?? c.low);
      const high = Math.max(c.high, prevClose ?? c.high);
      prevClose = c.close;
      if (low > entryPrice || high < entryPrice) continue;
      fillIndex = i;
    } else {
      if (long ? c.low <= stopPrice : c.high >= stopPrice) return { fillIndex, endIndex: i, exitPrice: stopPrice, hit: 'stop' };
      if (long ? c.high >= targetPrice : c.low <= targetPrice) return { fillIndex, endIndex: i, exitPrice: targetPrice, hit: 'target' };
    }
    endIndex = i;
    exitPrice = c.close;
  }
  return fillIndex === null ? null : { fillIndex, endIndex, exitPrice, hit: null };
}

/** Move one level, keeping target and stop on their own side of the entry (at least one tick away). */
export function movePositionLevel(
  levels: PositionLevels,
  handle: PositionLevelHandle,
  price: number,
  tickSize: number,
): Pick<PositionDrawing, 'entryPrice' | 'targetPrice' | 'stopPrice'> {
  const dir = levels.side === 'long' ? 1 : -1;
  let { entryPrice, targetPrice, stopPrice } = levels;
  const p = roundToTick(price, tickSize);
  /** `value` kept at least one tick beyond `from`, in direction `sign`. */
  const beyond = (value: number, from: number, sign: number) =>
    sign * (value - from) >= tickSize ? value : roundToTick(from + sign * tickSize, tickSize);

  if (handle === 'target') targetPrice = beyond(p, entryPrice, dir);
  else if (handle === 'stop') stopPrice = beyond(p, entryPrice, -dir);
  else {
    const low = Math.min(targetPrice, stopPrice) + tickSize;
    const high = Math.max(targetPrice, stopPrice) - tickSize;
    entryPrice = roundToTick(Math.min(Math.max(p, low), high), tickSize);
  }
  return { entryPrice, targetPrice, stopPrice };
}

/** Turn long into short (or back): target and stop mirror around the entry, so both distances stay. */
export function flipPosition(
  { side, entryPrice, targetPrice, stopPrice }: PositionLevels,
  tickSize: number,
): Pick<PositionDrawing, 'side' | 'targetPrice' | 'stopPrice'> {
  const mirror = (price: number) => roundToTick(2 * entryPrice - price, tickSize);
  return { side: side === 'long' ? 'short' : 'long', targetPrice: mirror(targetPrice), stopPrice: mirror(stopPrice) };
}

/** Text of the three chart labels. No money amounts or size: a real PnL depends on more than price distance. */
export function positionLabels(d: PositionDrawing, contract: Contract, decimals: number) {
  const reward = Math.abs(d.targetPrice - d.entryPrice);
  const risk = Math.abs(d.entryPrice - d.stopPrice);
  const leg = (name: string, distance: number) => [
    `${name} ${distance.toFixed(decimals)} (${(distance / d.entryPrice * 100).toFixed(2)}%)`,
    ...(contract.marketType === 'crypto' ? [] : [`${Math.round(distance / contract.tickSize)} ticks`]),
  ].join('  ');
  return {
    target: leg('Target', reward),
    stop: leg('Stop', risk),
    entry: `${d.side === 'long' ? 'Long' : 'Short'}  ·  ${risk > 0 ? Number((reward / risk).toFixed(2)) : '–'}RR`,
  };
}
