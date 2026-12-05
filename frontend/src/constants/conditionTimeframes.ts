/**
 * Timeframes a conditional order can use: the only ones the server watches for candle closes
 * (backend services/triggerConditions.ts holds the same list; a test keeps them equal).
 */
export const CONDITION_TIMEFRAMES = ['1m', '3m', '5m', '15m', '30m', '1h', '4h', 'D'];

export const DEFAULT_CONDITION_TIMEFRAME = '15m';

export const isConditionTimeframe = (label: string) => CONDITION_TIMEFRAMES.includes(label);
