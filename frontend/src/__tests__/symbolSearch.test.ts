import { describe, it, expect } from 'vitest';
import { INSTRUMENT_TYPES, exchangeChips, listedBroker } from '../utils/symbolSearch';

const type = (id: string) => INSTRUMENT_TYPES.find((t) => t.id === id)!;
const PUBLIC = [
  { id: 'binance', label: 'Binance', markets: ['spot', 'perpetual'] },
  { id: 'okx', label: 'OKX', markets: ['spot', 'perpetual'] },
  { id: 'hyperliquid', label: 'Hyperliquid', markets: ['perpetual'] },
] as Parameters<typeof exchangeChips>[1];
const ids = (id: string) => exchangeChips(type(id), PUBLIC, () => true).map((c) => c.id);
const loggedOut = () => false;
const loggedIn = () => true;

describe('symbol search', () => {
  it('lists only instrument types, never exchanges', () => {
    expect(INSTRUMENT_TYPES.map((t) => t.label)).toEqual(['Watchlist', 'Futures', 'CFD', 'Perpetuals', 'Spot', 'Stocks']);
  });

  it('shows the exchanges of the picked type, each once', () => {
    expect(ids('perpetuals')).toEqual(['', 'binance', 'okx', 'hyperliquid']);
    expect(ids('spot')).toEqual(['', 'binance', 'okx']);
    expect(ids('futures')).toEqual(['projectx']);
    expect(ids('cfd')).toEqual(['ctrader']);
  });

  it('offers demo and testnet as versions of their exchange, only when available', () => {
    const versions = (available: boolean) => exchangeChips(type('perpetuals'), PUBLIC, () => available)
      .flatMap((c) => c.variants?.map((v) => `${c.label} ${v.label}`) ?? []);
    expect(versions(true)).toEqual(['OKX Live', 'OKX Demo', 'Hyperliquid Live', 'Hyperliquid Testnet']);
    expect(versions(false)).toEqual([]);
  });

  it('lists public symbols until the user is logged in, then the tradable ones', () => {
    expect(listedBroker(type('perpetuals'), 'okx', loggedOut)).toBeUndefined();
    expect(listedBroker(type('perpetuals'), 'okx', loggedIn)?.id).toBe('okx');
    expect(listedBroker(type('perpetuals'), 'okx-demo', loggedOut)?.id).toBe('okx-demo');
    expect(listedBroker(type('perpetuals'), 'binance', loggedIn)).toBeUndefined();
    expect(listedBroker(type('perpetuals'), '', loggedIn)).toBeUndefined();
    expect(listedBroker(type('spot'), 'okx', loggedIn)).toBeUndefined();
  });

  it('always lists the broker for broker-only types', () => {
    expect(listedBroker(type('futures'), '', loggedOut)?.id).toBe('projectx');
  });
});
