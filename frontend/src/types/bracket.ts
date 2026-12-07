// ---------------------------------------------------------------------------
// Stop Loss
// ---------------------------------------------------------------------------
export type StopLossType = 'Stop' | 'TrailingStop';

export interface StopLossConfig {
  points: number;
  type: StopLossType;
}

// ---------------------------------------------------------------------------
// Take Profit
// ---------------------------------------------------------------------------
export interface TakeProfitLevel {
  id: string;
  points: number;
  size: number; // number of contracts (whole numbers)
  /** Decimal-sized instruments: share of the order (see utils/targets). */
  percent?: number;
}

// ---------------------------------------------------------------------------
// Conditions
// ---------------------------------------------------------------------------
export type ConditionTrigger =
  | { kind: 'tpFilled'; tpIndex: number }    // 0-based
  | { kind: 'profitReached'; points: number }; // fire when unrealized profit >= N points

export type ConditionAction =
  | { kind: 'moveSLToBreakeven' }
  | { kind: 'moveSLToPrice'; points: number }
  | { kind: 'moveSLToTP'; tpIndex: number }
  | { kind: 'cancelRemainingTPs' }
  | { kind: 'customOffset'; points: number };

export interface BracketCondition {
  id: string;
  trigger: ConditionTrigger;
  action: ConditionAction;
}

// ---------------------------------------------------------------------------
// Full config
// ---------------------------------------------------------------------------
export interface BracketConfig {
  stopLoss: StopLossConfig;
  takeProfits: TakeProfitLevel[];
  conditions: BracketCondition[];
}

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------
export interface BracketPreset {
  id: string;
  name: string;
  config: BracketConfig;
}

// ---------------------------------------------------------------------------
// Constants & helpers
// ---------------------------------------------------------------------------
import { OrderType, OrderSide } from './enums';
import type { Contract } from '../services/marketDataService';
import { pointsToTicks, minPoints } from '../utils/instrument';
import { maxTargets } from '../utils/targets';
import { isDecimalSized } from '../utils/sizing';

/** Absorbs float noise, so 9.999999999 ticks counts as 10. */
const FLOAT_NOISE = 1e-6;

/** A stop between two ticks goes to the tighter one, so it never risks more than was typed. */
const stopTicks = (distance: number) => Math.floor(distance + FLOAT_NOISE);

/**
 * One gateway bracket leg: a whole number of ticks from the entry. `offset` is signed;
 * `whole` rounds its distance, so buys and sells round alike.
 */
function leg(offset: number, type: number, contract: Contract, whole: (distance: number) => number = Math.round) {
  const ticks = Math.sign(offset) * whole(Math.abs(offset));
  // Coin tick sizes follow the price, so the one the offset was measured in goes with it
  return { ticks, type, ...(contract.quantityUnit === 'units' ? { tickSize: contract.tickSize } : {}) };
}

export const DEFAULT_BRACKET_CONFIG: BracketConfig = {
  stopLoss: { points: 0, type: 'Stop' },
  takeProfits: [],
  conditions: [],
};

export const MAX_TP_LEVELS = 8;

export function slTypeToApiType(type: StopLossType): typeof OrderType.Stop | typeof OrderType.TrailingStop {
  return type === 'Stop' ? OrderType.Stop : OrderType.TrailingStop;
}

/**
 * Build the bracket params sent with the order: up to one TP, or several (with their sizes)
 * for brokers whose server handles them. Returns null when 2+ TPs need the client-side
 * bracket engine on the server.
 *
 * Gateway expects signed ticks (price direction relative to entry):
 *   Long  → SL ticks negative (below entry), TP ticks positive (above entry)
 *   Short → SL ticks positive (above entry), TP ticks negative (below entry)
 */
export function buildNativeBracketParams(
  config: BracketConfig,
  side: OrderSide,
  contract: Contract,
): { stopLossBracket?: { ticks: number; type: number }; takeProfitBrackets?: { ticks: number; type: number; size?: number }[] } | null {
  const several = config.takeProfits.length > 1;
  if (several && !(isDecimalSized(contract) && maxTargets(contract) > 1)) return null;

  const isBuy = side === OrderSide.Buy;
  const result: { stopLossBracket?: { ticks: number; type: number }; takeProfitBrackets?: { ticks: number; type: number; size?: number }[] } = {};

  if (config.stopLoss.points >= minPoints(contract)) {
    result.stopLossBracket = leg(
      pointsToTicks(config.stopLoss.points, contract) * (isBuy ? -1 : 1),
      slTypeToApiType(config.stopLoss.type), contract, stopTicks,
    );
  }

  const targets = config.takeProfits.filter((tp) => tp.points >= minPoints(contract));
  if (targets.length > 0) {
    result.takeProfitBrackets = targets.map((tp) => ({
      ...leg(pointsToTicks(tp.points, contract) * (isBuy ? 1 : -1), OrderType.Limit, contract),
      ...(several ? { size: tp.size } : {}),
    }));
  }

  if (!result.stopLossBracket && !result.takeProfitBrackets) return null;

  return result;
}

/**
 * Build ONLY the stopLossBracket param for gateway-native attachment.
 * Used when 2+ TPs exist (TPs are placed client-side after fill).
 */
export function buildNativeSLOnly(
  config: BracketConfig,
  side: OrderSide,
  contract: Contract,
): { stopLossBracket: { ticks: number; type: number } } | null {
  if (config.stopLoss.points < minPoints(contract)) return null;
  const isBuy = side === OrderSide.Buy;
  return {
    stopLossBracket: leg(
      pointsToTicks(config.stopLoss.points, contract) * (isBuy ? -1 : 1),
      slTypeToApiType(config.stopLoss.type), contract, stopTicks,
    ),
  };
}
