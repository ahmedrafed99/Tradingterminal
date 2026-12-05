import { describe, it, expect } from 'vitest';
import { mapPositions, positionChanged } from '../adapters/hyperliquid/positions';
import { HlIds } from '../adapters/hyperliquid/ids';

const read = (liquidationPx: string | null, unrealizedPnl = '0') => mapPositions({
  marginSummary: { accountValue: '100' },
  assetPositions: [{ position: { coin: 'BTC', szi: '0.5', entryPx: '100000', unrealizedPnl, liquidationPx } }],
}, 'A', new HlIds({ isTestnet: true }))[0];

describe('Hyperliquid positions', () => {
  it('carries the liquidation price, or none', () => {
    expect(read('91234.5').liquidationPrice).toBe(91234.5);
    expect(read(null).liquidationPrice).toBeNull();
  });

  it('reports a position again when its liquidation price moves, not for open P&L', () => {
    expect(positionChanged(read('91000'), read('92000'))).toBe(true);
    expect(positionChanged(read('91000'), read(null))).toBe(true);
    expect(positionChanged(read('91000'), read('91000', '12'))).toBe(false);
  });
});
