import { z } from 'zod';
import { TriggerConditionEnum, parseTimeframe } from '../services/triggerConditions';

// ---------------------------------------------------------------------------
// Alert schemas
// ---------------------------------------------------------------------------

/** 'once' deactivates after the first fire; 'every_time' keeps firing (at most once per bar). */
export const AlertRepeatEnum = z.enum(['once', 'every_time']);

const TimeframeSchema = z
  .string()
  .refine((tf) => parseTimeframe(tf) !== null, { message: 'Unsupported timeframe' });

/** Schema for creating a new alert (client → server). */
export const CreateAlertSchema = z.object({
  contractId: z.string().min(1),          // e.g. "pub:binance:perpetual:BTCUSDT" or a broker contract id
  contractName: z.string().optional(),    // display name, e.g. "BTCUSDT.P"
  conditionType: TriggerConditionEnum,
  triggerPrice: z.number().finite().positive(),
  timeframe: TimeframeSchema,             // e.g. "1m", "15m", "4h", "D"
  repeat: AlertRepeatEnum,
  label: z.string().max(200).optional(),
  expiresAt: z.string().datetime().optional(),
});

/** Editable fields. Repeat is fixed at creation. */
export const PatchAlertSchema = CreateAlertSchema.omit({ repeat: true, contractId: true }).partial();

// ---------------------------------------------------------------------------
// Derived TypeScript types
// ---------------------------------------------------------------------------

export type AlertRepeat = z.infer<typeof AlertRepeatEnum>;
export type CreateAlertInput = z.infer<typeof CreateAlertSchema>;
export type PatchAlertInput = z.infer<typeof PatchAlertSchema>;

export type AlertStatus = 'active' | 'paused' | 'triggered' | 'expired';

export interface Alert extends CreateAlertInput {
  id: string;
  /** Owner (signed-in account). */
  userId: number;
  status: AlertStatus;
  createdAt: string;           // ISO 8601
  updatedAt: string;           // ISO 8601
  triggerCount: number;
  lastTriggeredAt?: string;    // ISO 8601
  lastTriggerPrice?: number;   // price that fired it
  /** Bar start (epoch sec) of the last fire — limits 'every_time' alerts to once per bar. */
  lastFiredBarSec?: number;
}

/** Payload pushed to the frontend when an alert fires. */
export interface AlertFiredEvent {
  alert: Alert;
  price: number;
  firedAt: string;
}
