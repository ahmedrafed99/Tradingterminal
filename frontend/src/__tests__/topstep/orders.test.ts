/**
 * TopstepX protection rules 1-4 (docs/shared/testing/): what the app asks the server to do
 * for TopstepX orders. Expected values match the last version that traded live (184d850).
 * Never edit an expectation just to make it pass.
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
  let id = 100;
  const record = (method: string) => async (url: string, body?: unknown) => {
    if (url.startsWith('/orders')) sent.push([method, url, structuredClone(body)]);
    return { data: { success: true, orderId: url === '/orders/place' ? ++id : undefined, orders: [] } };
  };
  return {
    sent,
    reset: () => { sent.length = 0; id = 100; },
    api: { post: record('POST'), patch: record('PATCH'), get: record('GET'), put: record('PUT'), delete: record('DELETE') },
  };
});

vi.mock('../../services/api', () => ({ default: server.api }));
vi.mock('../../services/audioService', () => ({ audioService: { play: vi.fn() } }));
vi.mock('../../utils/toast', () => ({ showToast: vi.fn(), errorMessage: (e: unknown) => String(e) }));
vi.mock('../../utils/debugLog', () => ({ debugLog: { log: vi.fn(), enable: vi.fn() } }));

import { useStore } from '../../store/useStore';
import { placeOrderWithBrackets } from '../../services/placeOrderWithBrackets';
import { orderService } from '../../services/orderService';
import { fitTpsToOrderSize } from '../../components/chart/hooks/resolvePreviewConfig';
import { calcPnl, pointsToPrice, priceToPoints, pointsToTicks, roundToTick } from '../../utils/instrument';
import { buildNativeBracketParams } from '../../types/bracket';
import type { BracketConfig } from '../../types/bracket';
import type { Contract } from '../../services/marketDataService';
import { OrderSide, OrderType } from '../../types/enums';

function future(code: string, tickSize: number, tickValue: number): Contract {
  return {
    id: `CON.F.US.${code}.U26`, name: `${code}U6`, description: code, tickSize, tickValue, activeContract: true,
    marketType: 'futures', ticksPerPoint: Math.round(1 / tickSize), quantityStep: 1, pricePrecision: 2, quantityPrecision: 0,
  };
}
const NQ = future('ENQ', 0.25, 5);
const GC = future('GCE', 0.1, 10);
const YM = future('YM', 1, 5);

const targets = (...sizes: number[]) => sizes.map((size, i) => ({ id: `tp${i}`, points: 10 * (i + 1), size }));
const config = (stop: number, tps: BracketConfig['takeProfits'] = [], conditions: BracketConfig['conditions'] = []): BracketConfig =>
  ({ stopLoss: { points: stop, type: 'Stop' }, takeProfits: tps, conditions });

interface Entry { contract?: Contract; side?: OrderSide; size?: number; orderType?: OrderType; limitPrice?: number; stopPrice?: number; bracketConfig?: BracketConfig | null }
const place = ({ contract = NQ, side = OrderSide.Buy, size = 1, orderType = OrderType.Market, ...rest }: Entry = {}) =>
  placeOrderWithBrackets({ accountId: '7', contractId: contract.id, contract, side, size, orderType, ...rest });

const entry = { accountId: '7', contractId: NQ.id, contractName: NQ.name, type: OrderType.Market, side: OrderSide.Buy, size: 1 };
const bodies = () => server.sent.map(([, , body]) => body);

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {}); // the store can't be saved outside a browser
  server.reset();
  useStore.setState({
    positions: [], accounts: [], openOrders: [], orderContract: NQ, orderSize: 1, lastPrice: 20000,
    pendingBracketInfo: null, previewHideEntry: false, limitPrice: null, orderType: 'market',
    newTradesOff: false, // the app loads with trading disabled; these orders are placed with it enabled
  });
});

describe('rule 1: orders send exactly what TopstepX expects', () => {
  it('market, limit and stop orders', async () => {
    await place();
    await place({ orderType: OrderType.Limit, limitPrice: 19990 });
    await place({ orderType: OrderType.Stop, stopPrice: 20010, side: OrderSide.Sell });
    expect(bodies()).toEqual([
      entry,
      { ...entry, type: OrderType.Limit, limitPrice: 19990 },
      { ...entry, type: OrderType.Stop, side: OrderSide.Sell, stopPrice: 20010 },
    ]);
  });

  it('modify and cancel', async () => {
    await orderService.modifyOrder({ accountId: '7', orderId: '55', limitPrice: 19980, size: 2 });
    await orderService.cancelOrder('7', '55');
    expect(server.sent).toEqual([
      ['PATCH', '/orders/modify', { accountId: '7', orderId: '55', limitPrice: 19980, size: 2 }],
      ['POST', '/orders/cancel', { accountId: '7', orderId: '55' }],
    ]);
  });
});

describe('rule 2: sizes are whole contracts', () => {
  it('keeps the size box at 1 or more and unchanged between futures', () => {
    const st = () => useStore.getState();
    st().setOrderSize(3);
    expect(st().orderSize).toBe(3);
    st().setOrderContract(GC);
    expect(st().orderSize).toBe(3);
    st().setOrderSize(0);
    expect(st().orderSize).toBe(1);
  });

  it('trims targets to the order size', () => {
    expect(fitTpsToOrderSize(targets(1, 1, 1), 2, NQ).map((t) => t.size)).toEqual([1, 1]);
  });
});

describe('rule 3: the stop goes with the entry', () => {
  it('stop and one target travel with the order, signed by direction', async () => {
    await place({ bracketConfig: config(10, targets(1)) });
    await place({ side: OrderSide.Sell, bracketConfig: config(10, targets(1)) });
    expect(bodies()).toEqual([
      { ...entry, stopLossBracket: { ticks: -40, type: OrderType.Stop }, takeProfitBrackets: [{ ticks: 40, type: OrderType.Limit }] },
      { ...entry, side: OrderSide.Sell, stopLossBracket: { ticks: 40, type: OrderType.Stop }, takeProfitBrackets: [{ ticks: -40, type: OrderType.Limit }] },
    ]);
  });

  it('a trailing stop keeps its type', async () => {
    await place({ bracketConfig: { stopLoss: { points: 8, type: 'TrailingStop' }, takeProfits: [], conditions: [] } });
    expect(bodies()).toEqual([{ ...entry, stopLossBracket: { ticks: -32, type: OrderType.TrailingStop } }]);
  });

  it('half a tick: the stop gets tighter, and buys and sells round alike', () => {
    const half: BracketConfig = config(2.5, [{ id: 'a', points: 3.5, size: 1 }]);
    const buy = buildNativeBracketParams(half, OrderSide.Buy, YM)!;
    const sell = buildNativeBracketParams(half, OrderSide.Sell, YM)!;
    expect([buy.stopLossBracket!.ticks, buy.takeProfitBrackets![0].ticks]).toEqual([-2, 4]);
    expect([sell.stopLossBracket!.ticks, sell.takeProfitBrackets![0].ticks]).toEqual([2, -4]);
  });
});

// What happens after the fill is the server's job: backend/src/__tests__/topstep/brackets.test.ts
describe('rule 3: several targets are managed after the fill', () => {
  it('sends only the stop to the broker, and the bracket for the server to manage', async () => {
    await place({ size: 5, bracketConfig: config(10, targets(1, 1, 3)) });
    expect(bodies()).toEqual([{
      ...entry, size: 5, stopLossBracket: { ticks: -40, type: OrderType.Stop },
      managedBracket: { config: config(10, targets(1, 1, 3)), contract: { tickSize: 0.25, ticksPerPoint: 4 } },
    }]);
  });
});

describe('rule 4: money and price maths', () => {
  it('converts points, ticks and prices', () => {
    expect(pointsToTicks(10, NQ)).toBe(40);
    expect(pointsToTicks(10, GC)).toBe(100);
    expect(pointsToPrice(10, NQ)).toBe(10);
    expect(priceToPoints(2.5, NQ)).toBe(2.5);
    expect(roundToTick(21150.375, NQ.tickSize)).toBe(21150.5);
    expect(roundToTick(3325.14, GC.tickSize)).toBe(3325.1);
  });

  it('calculates profit and loss', () => {
    expect(calcPnl(10, NQ, 2)).toBe(400);
    expect(calcPnl(-2.5, GC, 1)).toBeCloseTo(-250);
    expect(calcPnl(7, YM, 3)).toBe(105);
  });
});
