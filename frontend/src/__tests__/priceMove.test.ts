import { describe, expect, it } from 'vitest';
import { averageMove, movePercent, netResult, tradePoints } from '../utils/priceMove';

describe('tradePoints', () => {
  // A one-coin Hyperliquid trade used to show the same number in $ and in points
  it('shows the price move on Hyperliquid, whatever the size', () => {
    expect(tradePoints('HL.BTC', 100_000, [{ price: 100_200, size: 0.05 }], true)).toBeCloseTo(200);
    expect(tradePoints('HL.TEST.BTC', 100_000, [{ price: 99_800, size: 3 }], false)).toBeCloseTo(200);
  });

  it('adds up every contract on futures', () => {
    expect(tradePoints('CON.F.US.ENQ.Z26', 21_000, [{ price: 21_010, size: 2 }], true)).toBeCloseTo(20);
  });
});

describe('movePercent', () => {
  it('weighs several exits by size', () => {
    const move = averageMove(100, [{ price: 101, size: 3 }, { price: 105, size: 1 }], true);
    expect(movePercent(100, move)).toBeCloseTo(2);
  });

  it('is positive for a short that fell', () => {
    expect(movePercent(200, averageMove(200, [{ price: 199, size: 1 }], false))).toBeCloseTo(0.5);
  });

  it('is empty without an entry price', () => {
    expect(movePercent(0, 5)).toBeNull();
  });
});

describe('netResult', () => {
  it('turns money after costs into a coin price move, and its percent', () => {
    const net = netResult('HL.SOL', null, 150, 10, 14.78);
    expect(net?.points).toBeCloseTo(1.478);
    expect(net?.percent).toBeCloseTo(0.9853);
  });

  it('adds up every contract on futures, using what a point is worth', () => {
    const nq = { tickSize: 0.25, tickValue: 5 };
    expect(netResult('CON.F.US.ENQ.Z26', nq, 21_000, 2, 380)?.points).toBeCloseTo(19);
  });

  it('is empty until a futures contract is loaded', () => {
    expect(netResult('CON.F.US.ENQ.Z26', null, 21_000, 2, 380)).toBeNull();
  });
});
