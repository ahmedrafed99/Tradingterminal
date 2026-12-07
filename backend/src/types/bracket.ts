// Mirrors frontend/src/types/bracket.ts: distances are in points from the entry price.
import { z } from 'zod';
import { OrderSide } from './enums';

const points = z.number().finite();
const tpIndex = z.number().int().min(0);

const ConditionSchema = z.object({
  id: z.string().max(100),
  trigger: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('tpFilled'), tpIndex }),
    z.object({ kind: z.literal('profitReached'), points }),
  ]),
  action: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('moveSLToBreakeven') }),
    z.object({ kind: z.literal('moveSLToPrice'), points }),
    z.object({ kind: z.literal('moveSLToTP'), tpIndex }),
    z.object({ kind: z.literal('cancelRemainingTPs') }),
    z.object({ kind: z.literal('customOffset'), points }),
  ]),
});

export const BracketConfigSchema = z.object({
  stopLoss: z.object({ points: points.min(0), type: z.enum(['Stop', 'TrailingStop']) }),
  takeProfits: z.array(z.object({ id: z.string().max(100), points: points.min(0), size: z.number().int().min(0) })).max(8),
  conditions: z.array(ConditionSchema).max(32),
});

/** What the app sends with an entry order for the server to manage after the fill. */
export const ManagedBracketSchema = z.object({
  config: BracketConfigSchema,
  contract: z.object({ tickSize: z.number().positive(), ticksPerPoint: z.number().positive() }),
  /** Copy trading: the main account's entry order this one copies. */
  follows: z.string().max(40).optional(),
});

export type BracketConfig = z.infer<typeof BracketConfigSchema>;
export type ManagedBracket = z.infer<typeof ManagedBracketSchema>;
export type BracketContract = ManagedBracket['contract'];
export type ConditionAction = BracketConfig['conditions'][number]['action'];

export interface BracketTarget {
  points: number;
  size: number;
  orderId: string | null;
  filled: boolean;
}

/** One entry order being managed. Saved to disk as is. */
export interface BracketSession {
  id: string;
  /** App user whose broker connection this trades through. */
  userId: number;
  accountId: string;
  contractId: string;
  entrySide: OrderSide;
  entrySize: number;
  config: BracketConfig;
  contract: BracketContract;
  /** Stop distance that went to the broker with the entry; 0 = none did. */
  sentStopPoints: number;
  follows?: string;
  createdAt: string;
  phase: 'placing' | 'waiting' | 'open';
  entryOrderId: string | null;
  entryPrice: number;
  stopOrderId: string | null;
  /** The broker's own stop has not been seen yet. */
  awaitingStop: boolean;
  targets: BracketTarget[];
  firedConditions: string[];
  /** Stop moves waiting for the stop order to be known. */
  pendingActions: ConditionAction[];
}
