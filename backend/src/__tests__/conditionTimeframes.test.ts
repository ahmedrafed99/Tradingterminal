/**
 * Every timeframe offered for a conditional order must be one the server watches.
 * (Orders on 5s, 15s and 100T could be created and then never fired.)
 */
import { describe, it, expect } from 'vitest';
import { CONDITION_TIMEFRAMES } from '../services/triggerConditions';
import { CreateConditionSchema, PatchConditionSchema } from '../types/condition';
import { CONDITION_TIMEFRAMES as OFFERED_BY_APP, DEFAULT_CONDITION_TIMEFRAME } from '../../../frontend/src/constants/conditionTimeframes';

const accepts = (timeframe: string) => CreateConditionSchema.shape.timeframe.safeParse(timeframe).success;

describe('conditional order timeframes', () => {
  it('the app offers exactly what the server watches', () => {
    expect([...OFFERED_BY_APP].sort()).toEqual(Object.keys(CONDITION_TIMEFRAMES).sort());
    expect(OFFERED_BY_APP).toContain(DEFAULT_CONDITION_TIMEFRAME);
  });

  it('knows the length of each', () => {
    expect(Object.values(CONDITION_TIMEFRAMES).map((tf) => tf.periodSec)).toEqual([60, 180, 300, 900, 1800, 3600, 14_400, 86_400]);
    expect(CONDITION_TIMEFRAMES['D']).toEqual({ unit: 4, unitNumber: 1, periodSec: 86_400 });
  });

  it('refuses the ones that would never fire', () => {
    for (const label of ['5s', '15s', '100T', '2m']) {
      expect(accepts(label)).toBe(false);
      expect(PatchConditionSchema.safeParse({ timeframe: label }).success).toBe(false);
    }
    for (const label of OFFERED_BY_APP) expect(accepts(label)).toBe(true);
  });
});
