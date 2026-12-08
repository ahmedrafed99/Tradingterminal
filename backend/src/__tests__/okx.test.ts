import { describe, it, expect } from 'vitest';
import { OkxIds, orderId, parseOrderId } from '../adapters/okx/ids';
import { toContracts, toCoins, toPrice, type OkxInstrument } from '../adapters/okx/instruments';
import { attachedOrders, mapAlgo, mapOrder } from '../adapters/okx/orders';
import { mapPosition } from '../adapters/okx/positions';
import { mapFill } from '../adapters/okx/trades';
import { balanceOf } from '../adapters/okx/accounts';
import { tradingBlock, type OkxAccountConfig } from '../adapters/okx/restrictions';
import { accountChanges } from '../adapters/shared/accountChanges';

/** One contract = 0.01 BTC, in steps of a tenth of a contract. */
const BTC: OkxInstrument = {
  instId: 'BTC-USDT-SWAP', ctVal: '0.01', ctValCcy: 'BTC', settleCcy: 'USDT', ctType: 'linear',
  tickSz: '0.1', lotSz: '0.1', minSz: '0.1', state: 'live',
};
const ids = new OkxIds({ isDemo: true });

describe('OKX sizes and prices', () => {
  it('converts coins to contracts and back', () => {
    expect(toContracts(BTC, 0.05)).toBe('5.0');
    expect(toCoins(BTC, 5)).toBe(0.05);
    expect(toPrice(BTC, 100000.16)).toBe('100000.2');
  });

  it('refuses a size under the minimum', () => {
    expect(() => toContracts(BTC, 0.0001)).toThrow('smallest BTC order');
  });
});

describe('OKX ids', () => {
  it('keeps demo and live symbols apart', () => {
    expect(ids.contract(BTC.instId)).toBe('OKX.DEMO.BTC-USDT-SWAP');
    expect(ids.owns('OKX.BTC-USDT-SWAP')).toBe(false);
    expect(() => ids.instId('OKX.BTC-USDT-SWAP')).toThrow('OKX live');
  });

  it('reads back every kind of order id', () => {
    for (const ref of [
      { kind: 'order', instId: BTC.instId, ordId: '1' },
      { kind: 'waiting', instId: BTC.instId, parentId: '1', attachId: '2', leg: 'sl', stopEntry: false },
      { kind: 'algo', instId: BTC.instId, algoId: '3', leg: 'tp' },
    ] as const) expect(parseOrderId(orderId(ref))).toEqual(ref);
  });
});

describe('OKX orders', () => {
  it('sends one stop and target together, and splits several targets by size', () => {
    expect(attachedOrders(BTC, 0.1, { price: 90 }, [{ price: 110 }])).toEqual([
      { tpTriggerPx: '110.0', tpOrdPx: '-1', slTriggerPx: '90.0', slOrdPx: '-1' },
    ]);
    expect(attachedOrders(BTC, 0.1, { price: 90 }, [{ price: 110 }, { price: 120 }])).toEqual([
      { tpTriggerPx: '110.0', tpOrdPx: '-1', sz: '5.0' },
      { tpTriggerPx: '120.0', tpOrdPx: '-1', sz: '5.0' },
      { slTriggerPx: '90.0', slOrdPx: '-1' },
    ]);
  });

  it('lists the stop and target waiting on an entry', () => {
    const [entry, stop, target] = mapOrder({
      instId: BTC.instId, ordId: '1', side: 'buy', sz: '5', accFillSz: '0', px: '100',
      attachAlgoOrds: [{ attachAlgoId: '2', slTriggerPx: '90', tpTriggerPx: '110' }],
    }, 'A', ids, BTC);
    expect(entry).toMatchObject({ size: 0.05, limitPrice: 100, status: 1 });
    expect(stop).toMatchObject({ side: 1, stopPrice: 90, status: 8, customTag: 'OKX-SL' });
    expect(target).toMatchObject({ side: 1, limitPrice: 110, status: 8, customTag: 'OKX-TP' });
  });

  it('shows a stop and target pair as two orders', () => {
    const legs = mapAlgo({
      instId: BTC.instId, algoId: '3', ordType: 'oco', side: 'sell', sz: '5', slTriggerPx: '90', tpTriggerPx: '110',
    }, 'A', ids, BTC);
    expect(legs.map((l) => [l.stopPrice, l.limitPrice])).toEqual([[90, undefined], [undefined, 110]]);
  });
});

describe('OKX positions and fills', () => {
  it('reads a one-way short in coins', () => {
    const position = mapPosition(
      { instId: BTC.instId, pos: '-5', posSide: 'net', mgnMode: 'cross', avgPx: '100', upl: '1', liqPx: '' },
      'A', ids, BTC,
    );
    expect(position).toMatchObject({ type: 2, size: 0.05, liquidationPrice: null });
  });

  it('shows a charged fee as a cost, and no P&L on an entry', () => {
    const fill = { instId: BTC.instId, tradeId: '9', ordId: '1', side: 'buy', fillPx: '100', fillSz: '5', fillPnl: '0', fee: '-0.02', ts: '0' } as const;
    expect(mapFill(fill, 'A', ids, BTC)).toMatchObject({ fees: 0.02, profitAndLoss: null });
    expect(mapFill({ ...fill, subType: '5' }, 'A', ids, BTC).profitAndLoss).toBe(0);
  });
});

describe('OKX balance', () => {
  it('is the total OKX shows, other coins included, without open P&L', () => {
    const balance = { totalEq: '61000', details: [{ ccy: 'USDT', upl: '200' }, { ccy: 'BTC', upl: '' }] };
    expect(balanceOf(balance)).toBe(60800);
  });
});

describe('OKX restrictions', () => {
  const config: OkxAccountConfig = { uid: '1', acctLv: '2', posMode: 'net_mode', perm: 'read_only,trade' };

  it('lets a futures-mode account with a trade key trade', () => {
    expect(tradingBlock(config, 10)).toBeNull();
  });

  it('says why an account cannot trade', () => {
    expect(tradingBlock({ ...config, perm: 'read_only' }, 10)).toContain('only read');
    expect(tradingBlock({ ...config, acctLv: '1' }, 0)).toContain('Spot mode');
    expect(tradingBlock({ ...config, posMode: 'long_short_mode' }, 10)).toContain('One-way');
    expect(tradingBlock(config, 0)).toContain('region');
  });
});

describe('account changes', () => {
  const options = {
    ended: new Map(), fillPrices: new Map([['o1', 101]]), filled: 2, cancelled: 3,
    positionChanged: () => false, account: {},
  };

  it('reports an order that disappeared with a fill as filled', () => {
    const before = { orders: new Map([['o1', { id: 'o1' }]]), positions: new Map(), balance: 1 };
    const events = accountChanges(before, { orders: new Map(), positions: new Map(), balance: 1 }, options);
    expect(events).toEqual([{ event: 'GatewayUserOrder', data: { id: 'o1', status: 2, filledPrice: 101 }, action: 2 }]);
  });
});
