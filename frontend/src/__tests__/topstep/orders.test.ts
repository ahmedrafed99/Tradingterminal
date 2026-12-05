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
import { bracketEngine } from '../../services/bracketEngine';
import { fitTpsToOrderSize } from '../../components/chart/hooks/resolvePreviewConfig';
import { calcPnl, pointsToPrice, priceToPoints, pointsToTicks, roundToTick } from '../../utils/instrument';
import { buildNativeBracketParams } from '../../types/bracket';
import type { BracketConfig } from '../../types/bracket';
import type { Contract } from '../../services/marketDataService';
import type { RealtimeOrder } from '../../services/realtimeService';
import { OrderSide, OrderStatus, OrderType } from '../../types/enums';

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
const tick = () => new Promise((r) => setTimeout(r, 10));

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {}); // the store can't be saved outside a browser
  bracketEngine.clearSession();
  await tick();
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

describe('rule 3: several targets are managed after the fill', () => {
  const event = (o: Partial<RealtimeOrder>): RealtimeOrder => ({
    id: '1', accountId: '7', contractId: NQ.id, status: OrderStatus.Filled, type: OrderType.Limit, side: OrderSide.Sell, size: 1, filledPrice: 20000, ...o,
  } as RealtimeOrder);

  /** Buy 5 with a stop and targets of 1, 1 and 3; the entry fills and the broker's stop appears. */
  async function filledEntry(conditions: BracketConfig['conditions'] = []) {
    await place({ size: 5, bracketConfig: config(10, targets(1, 1, 3), conditions) });
    await bracketEngine.onOrderEvent(event({ id: '101', side: OrderSide.Buy, type: OrderType.Market, size: 5 }));
    await bracketEngine.onOrderEvent(event({ id: '900', status: OrderStatus.Working, type: OrderType.Stop, size: 5 }));
    await tick();
  }

  it('sends only the stop with the entry, then places the targets', async () => {
    await filledEntry();
    expect(bodies()[0]).toEqual({ ...entry, size: 5, stopLossBracket: { ticks: -40, type: OrderType.Stop } });
    const target = { accountId: '7', contractId: NQ.id, type: OrderType.Limit, side: OrderSide.Sell };
    expect(bodies().slice(1)).toEqual([
      { ...target, size: 1, limitPrice: 20010 },
      { ...target, size: 1, limitPrice: 20020 },
      { ...target, size: 3, limitPrice: 20030 },
    ]);
  });

  it('shrinks the stop as targets fill, and moves it to breakeven when asked', async () => {
    await filledEntry([{ id: 'c', trigger: { kind: 'tpFilled', tpIndex: 0 }, action: { kind: 'moveSLToBreakeven' } }]);
    server.sent.length = 0;
    await bracketEngine.onOrderEvent(event({ id: '102' }));
    await tick();
    expect(bodies()).toEqual([
      { accountId: '7', orderId: '900', size: 4 },
      { accountId: '7', orderId: '900', stopPrice: 20000 },
    ]);
  });

  it('cancels the leftover targets when the stop fills', async () => {
    await filledEntry();
    useStore.setState({
      openOrders: ['102', '103', '104'].map((id) => ({ id, accountId: '7', contractId: NQ.id, status: OrderStatus.Working, type: OrderType.Limit, side: OrderSide.Sell, size: 1 })),
    });
    server.sent.length = 0;
    await bracketEngine.onOrderEvent(event({ id: '900', type: OrderType.Stop, size: 5 }));
    await tick();
    expect(server.sent.map(([, url]) => url)).toEqual(['/orders/cancel', '/orders/cancel', '/orders/cancel']);
    expect(bodies()).toEqual(['102', '103', '104'].map((orderId) => ({ accountId: '7', orderId })));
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
