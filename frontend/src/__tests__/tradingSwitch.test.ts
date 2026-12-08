/**
 * Trading switch: while off, nothing new can be placed, and closing stays possible.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useStore } from '../store/useStore';
import { blockNewSetup, blockNewTrade, disableTrading, isNewTradeRefused } from '../utils/tradingSwitch';
import { placeOrderWithBrackets } from '../services/placeOrderWithBrackets';
import { orderService } from '../services/orderService';
import { OrderSide, OrderType, PositionType } from '../types/enums';
import type { Contract } from '../services/marketDataService';

// The store reads browser storage as it loads
vi.hoisted(() => {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  };
  Object.assign(globalThis, { localStorage: storage, sessionStorage: storage });
});

const contract = { id: 'CON.F.US.MNQ.H27', name: 'MNQH7', tickSize: 0.25, tickValue: 0.5, marketType: 'futures' } as Contract;
const order = (side: OrderSide, size: number, accountId = 'A') => ({ accountId, contractId: contract.id, side, size });

vi.mock('../services/audioService', () => ({ audioService: { play: vi.fn() } }));

describe('trading switch', () => {
  const loadedDisabled = useStore.getState().newTradesOff;

  it('is disabled when the app loads', () => {
    expect(loadedDisabled).toBe(true);
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    useStore.setState({
      newTradesOff: true,
      blockedAttempts: 0,
      positions: [{ id: 'p1', accountId: 'A', contractId: contract.id, type: PositionType.Long, size: 2, averagePrice: 100 }],
      openOrders: [],
      accounts: [],
    });
  });

  it('refuses new, adding and reversing orders', () => {
    expect(isNewTradeRefused(order(OrderSide.Buy, 1))).toBe(true);
    expect(isNewTradeRefused(order(OrderSide.Sell, 3))).toBe(true);
    expect(isNewTradeRefused(order(OrderSide.Sell, 1, 'B'))).toBe(true);
  });

  it('lets a position be closed in part or in full', () => {
    expect(isNewTradeRefused(order(OrderSide.Sell, 1))).toBe(false);
    expect(isNewTradeRefused(order(OrderSide.Sell, 2))).toBe(false);
  });

  it('allows everything while trading is on', () => {
    useStore.setState({ newTradesOff: false });
    expect(blockNewTrade(order(OrderSide.Buy, 5))).toBe(false);
    expect(blockNewSetup()).toBe(false);
  });

  it('can be turned off again, dropping an unsent preview', () => {
    useStore.setState({ newTradesOff: false, previewEnabled: true, previewHideEntry: false });
    disableTrading();
    expect(useStore.getState().newTradesOff).toBe(true);
    expect(useStore.getState().previewEnabled).toBe(false);
  });

  it('keeps the lines of a resting limit order when turned off', () => {
    useStore.setState({ newTradesOff: false, previewEnabled: true, previewHideEntry: true });
    disableTrading();
    expect(useStore.getState().previewEnabled).toBe(true);
  });

  it('counts a refused click and leaves positions and orders alone', () => {
    const { positions, openOrders } = useStore.getState();
    expect(blockNewTrade(order(OrderSide.Buy, 1))).toBe(true);
    expect(useStore.getState().blockedAttempts).toBe(1);
    expect(useStore.getState().positions).toBe(positions);
    expect(useStore.getState().openOrders).toBe(openOrders);
  });

  it('sends nothing for a new trade, and a closing order without brackets', async () => {
    const send = vi.spyOn(orderService, 'placeOrder').mockResolvedValue({ orderId: '1' });
    const bracketConfig = { stopLoss: { points: 10, type: 'Stop' as const }, takeProfits: [], conditions: [] };
    const request = { accountId: 'A', contractId: contract.id, contract, orderType: OrderType.Market, bracketConfig };

    await expect(placeOrderWithBrackets({ ...request, side: OrderSide.Buy, size: 1 })).rejects.toThrow('Trading is disabled');
    expect(send).not.toHaveBeenCalled();

    await placeOrderWithBrackets({ ...request, side: OrderSide.Sell, size: 1 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].stopLossBracket).toBeUndefined();
  });
});
