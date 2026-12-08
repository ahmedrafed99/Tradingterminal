/**
 * OKX and Hyperliquid prices, live and demo / testnet, can be read without a login.
 */
import { describe, it, expect, vi } from 'vitest';
import axios from 'axios';
import { publicAdapter, publicAdapterForContract } from '../adapters/publicData';

describe('prices without a login', () => {
  it('serves each network its own instruments, and nothing for brokers that need a login', () => {
    expect(publicAdapterForContract('OKX.DEMO.ETH-USDT-SWAP')?.name).toBe('okx-demo');
    expect(publicAdapterForContract('HL.TEST.BTC')?.name).toBe('hyperliquid-testnet');
    expect(publicAdapterForContract('HL.BTC')?.name).toBe('hyperliquid');
    expect(publicAdapterForContract('CON.F.US.ENQ.U26')).toBeNull();
    expect(publicAdapter('ctrader')).toBeNull();
  });

  it('lists OKX instruments from the public list, without a key', async () => {
    const request = vi.spyOn(axios, 'request').mockImplementation(async (config) => ({
      status: 200,
      data: {
        code: '0', msg: '',
        data: config.url!.includes('/public/instruments')
          ? [{ instId: 'ETH-USDT-SWAP', ctVal: '0.1', ctValCcy: 'ETH', settleCcy: 'USDT', ctType: 'linear', tickSz: '0.01', lotSz: '1', minSz: '1', state: 'live' }]
          : [{ instId: 'ETH-USDT-SWAP', last: '1400', volCcy24h: '5' }],
      },
    }));

    const res = await publicAdapter('okx-demo')!.marketData.searchContracts('ETH', false) as { contracts: { name: string }[] };

    expect(res.contracts.map((c) => c.name)).toEqual(['ETHUSDT']);
    expect(request.mock.calls.some(([c]) => c.url!.includes('/account/'))).toBe(false);
    request.mockRestore();
  });
});
