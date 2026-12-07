/**
 * The app's side of a server-managed bracket: what it sends, what it passes on before the fill, and
 * that CFD and crypto brokers are left as they were.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const server = vi.hoisted(() => {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  };
  Object.assign(globalThis, { localStorage: storage, sessionStorage: storage });

  const sent: [string, string, unknown][] = [];
  const state = { managed: true, sent };
  const record = (method: string) => async (url: string, body?: unknown) => {
    if (url.startsWith('/orders')) sent.push([method, url, structuredClone(body)]);
    return { data: { success: true, orderId: 101, bracketManaged: url === '/orders/place' && state.managed, orders: [] } };
  };
  return {
    state,
    api: { post: record('POST'), patch: record('PATCH'), get: record('GET'), put: record('PUT'), delete: record('DELETE') },
  };
});

vi.mock('../../services/api', () => ({ default: server.api }));
vi.mock('../../utils/toast', () => ({ showToast: vi.fn(), errorMessage: (e: unknown) => String(e) }));
vi.mock('../../utils/debugLog', () => ({ debugLog: { log: vi.fn(), enable: vi.fn() } }));

import { useStore } from '../../store/useStore';
import { placeOrderWithBrackets } from '../../services/placeOrderWithBrackets';
import { pendingBracket, bracketPlan } from '../../services/pendingBracket';
import * as copyTracker from '../../services/copyTracker';
import { showToast } from '../../utils/toast';
import type { Contract } from '../../services/marketDataService';
import type { RealtimeOrder } from '../../services/realtimeService';
import { OrderSide, OrderStatus, OrderType } from '../../types/enums';

const NQ: Contract = {
  id: 'CON.F.US.ENQ.U26', name: 'ENQU6', description: 'NQ', tickSize: 0.25, tickValue: 5, activeContract: true,
  marketType: 'futures', ticksPerPoint: 4, quantityStep: 1, pricePrecision: 2, quantityPrecision: 0,
};
const bracketConfig = {
  stopLoss: { points: 10, type: 'Stop' as const },
  takeProfits: [{ id: 'a', points: 10, size: 1 }, { id: 'b', points: 20, size: 1 }],
  conditions: [],
};
const place = () => placeOrderWithBrackets({
  accountId: '7', contractId: NQ.id, contract: NQ, side: OrderSide.Buy, size: 2, orderType: OrderType.Market, bracketConfig,
});
const fill = () => pendingBracket.onOrderEvent({ id: '101', status: OrderStatus.Filled } as RealtimeOrder);
const widerStop = () => pendingBracket.update((c) => ({ ...c, stopLoss: { ...c.stopLoss, points: 15 } }));
const sent = () => server.state.sent;

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.clearAllMocks();
  pendingBracket.clear();
  copyTracker.configure({ enabled: false, masterAccountId: null, followerIds: [] });
  server.state.managed = true;
  sent().length = 0;
  useStore.setState({ positions: [], accounts: [], openOrders: [], newTradesOff: false, lastPrice: 20000 });
});

describe('server-managed brackets', () => {
  it('passes on a leg moved before the fill, and nothing after it', async () => {
    await place();
    widerStop();
    expect(sent()[1]).toEqual(['PUT', '/orders/bracket-plan',
      { accountId: '7', orderId: '101', config: { ...bracketConfig, stopLoss: { points: 15, type: 'Stop' } } }]);
    fill();
    widerStop();
    expect(sent()).toHaveLength(2);
  });

  it('warns when the server did not take the bracket', async () => {
    server.state.managed = false;
    await place();
    expect(showToast).toHaveBeenCalledWith('error', 'Take profits will not be placed', expect.any(String), null);
  });

  it('gives each copy trading follower the bracket, linked to the main entry', async () => {
    copyTracker.configure({ enabled: true, masterAccountId: '7', followerIds: ['8'] });
    await place();
    expect(sent()[1][2]).toMatchObject({ accountId: '8', managedBracket: { config: bracketConfig, follows: '101' } });
  });

  it('sends no bracket plan for CFD and crypto brokers', () => {
    const coin: Contract = { ...NQ, id: 'HL:BTC', marketType: 'crypto', quantityStep: 0.001, quantityUnit: 'units' };
    expect(bracketPlan(bracketConfig, coin)).toEqual({});
  });
});
