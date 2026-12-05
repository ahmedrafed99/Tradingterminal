/**
 * TopstepX protection rules 1 and 5 (docs/shared/testing/) for conditional orders: a candle
 * close places the expected order, through the owner's own TopstepX connection.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import type { Condition } from '../../types/condition';

const store = vi.hoisted(() => ({ armed: [] as unknown[], getArmed: vi.fn(), setStatus: vi.fn(() => null) }));

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn(), isAxiosError: () => false } }));
vi.mock('../../utils/debugLog', () => ({ debugLog: { log: vi.fn() } }));
vi.mock('../../services/conditionStore', () => store);
vi.mock('../../services/barAggregator', () => ({ start: vi.fn(), stop: vi.fn() }));

import { evaluateBar } from '../../services/conditionEngine';
import { setAdapter, registerAccountConnection } from '../../adapters/registry';
import { useGateway, connectedAdapter, sentTo } from './gateway';

const NQ = 'CON.F.US.ENQ.U26';
const condition: Condition = {
  id: 'c1', userId: 1, accountId: '7', contractId: NQ, contractTickSize: 0.25, conditionType: 'closes_above',
  triggerPrice: 20000, timeframe: '1m', orderSide: 'buy', orderType: 'market', orderSize: 2,
  bracket: { enabled: true, sl: { points: 10 }, tp: [{ points: 20 }] },
  status: 'armed', createdAt: '', updatedAt: '',
};

beforeAll(async () => {
  useGateway();
  setAdapter(1, 'trader', await connectedAdapter());
  registerAccountConnection(1, '7', 'trader');
});
beforeEach(() => {
  vi.clearAllMocks();
  useGateway();
  store.getArmed.mockReturnValue([condition]);
});

describe('conditional orders on TopstepX', () => {
  it('places the order with its stop and target when the candle closes above', async () => {
    await evaluateBar(1, NQ, '1m', 20001);
    expect(sentTo('/api/Order/place')).toEqual([{
      accountId: 7, contractId: NQ, type: 2, side: 0, size: 2,
      stopLossBracket: { ticks: -40, type: 4 }, takeProfitBracket: { ticks: 80, type: 1 },
    }]);
    expect(store.setStatus).toHaveBeenCalledWith('c1', 'triggered', expect.objectContaining({ triggeredOrderId: '555' }));
  });

  it('does nothing until the close passes the level', async () => {
    await evaluateBar(1, NQ, '1m', 20000);
    expect(sentTo('/api/Order/place')).toEqual([]);
  });

  it("ignores another user's candles, other products and other timeframes", async () => {
    await evaluateBar(2, NQ, '1m', 20001);
    await evaluateBar(1, 'CON.F.US.EP.U26', '1m', 20001);
    await evaluateBar(1, NQ, '15m', 20001);
    expect(sentTo('/api/Order/place')).toEqual([]);
  });
});
