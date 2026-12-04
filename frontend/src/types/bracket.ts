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

/** One gateway bracket leg: a whole number of ticks from the entry. */
function leg(ticks: number, type: number, contract: Contract) {
  // Coin tick sizes follow the price, so the one the offset was measured in goes with it
  return { ticks: Math.round(ticks), type, ...(contract.quantityUnit === 'units' ? { tickSize: contract.tickSize } : {}) };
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
 * Build gateway-native bracket params when the config has <= 1 TP.
 * Returns null when 2+ TPs (must use client-side bracket engine).
 *
 * Gateway expects signed ticks (price direction relative to entry):
 *   Long  → SL ticks negative (below entry), TP ticks positive (above entry)
 *   Short → SL ticks positive (above entry), TP ticks negative (below entry)
 */
export function buildNativeBracketParams(
  config: BracketConfig,
  side: OrderSide,
  contract: Contract,
): { stopLossBracket?: { ticks: number; type: number }; takeProfitBrackets?: { ticks: number; type: number }[] } | null {
  if (config.takeProfits.length > 1) return null;

  const isBuy = side === OrderSide.Buy;
  const result: { stopLossBracket?: { ticks: number; type: number }; takeProfitBrackets?: { ticks: number; type: number }[] } = {};

  if (config.stopLoss.points >= minPoints(contract)) {
    result.stopLossBracket = leg(
      pointsToTicks(config.stopLoss.points, contract) * (isBuy ? -1 : 1),
      slTypeToApiType(config.stopLoss.type), contract,
    );
  }

  if (config.takeProfits.length === 1 && config.takeProfits[0].points >= minPoints(contract)) {
    result.takeProfitBrackets = [leg(
      pointsToTicks(config.takeProfits[0].points, contract) * (isBuy ? 1 : -1),
      OrderType.Limit, contract,
    )];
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
      slTypeToApiType(config.stopLoss.type), contract,
    ),
  };
}
