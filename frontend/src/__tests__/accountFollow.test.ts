/**
 * The selected account stays on the chart's broker: an OKX chart is never paired with
 * a Hyperliquid account.
 */
import { describe, it, expect } from 'vitest';
import { accountForContract, followedContract, sameInstrument } from '../utils/accountFollow';
import { VIEW_ONLY_ID_PREFIX } from '../utils/viewOnly';
import type { Account } from '../services/accountService';
import type { Contract } from '../services/marketDataService';
import type { ConnectionProfile } from '../store/slices/connectionSlice';

const account = (id: string, exchange?: string) => ({ id, exchange, name: id } as Account);
const contract = (id: string, extra: Partial<Contract> = {}) =>
  ({ id, name: id, activeContract: true, ...extra } as Contract);
const conn = (exchange: string, status: ConnectionProfile['status']): ConnectionProfile =>
  ({ id: exchange, exchange, userName: exchange, baseUrl: '', status });

const accounts = [account('hl1', 'hyperliquid'), account('okx1', 'okx'), account('okx2', 'okx'), account('demo', 'okx-demo')];

const pick = (over: Partial<Parameters<typeof accountForContract>[0]>) =>
  accountForContract({ accounts, connections: [], currentId: 'hl1', contract: contract('OKX.BTC'), lastByBroker: {}, ...over });

describe('account follows the chart', () => {
  it('moves to the chart broker, to the account last used there', () => {
    expect(pick({})).toBe('okx1');
    expect(pick({ lastByBroker: { okx: 'okx2' } })).toBe('okx2');
  });

  it('keeps the current account when it is already on that broker', () => {
    expect(pick({ currentId: 'okx2' })).toBe('okx2');
  });

  it('leaves the account alone when unlinked', () => {
    expect(pick({ linked: false })).toBe('hl1');
    expect(pick({ linked: false, contract: contract('CT.EURUSD') })).toBe('hl1');
  });

  it('keeps demo and live apart', () => {
    expect(pick({ contract: contract('OKX.DEMO.BTC') })).toBe('demo');
  });

  it('selects no account when the chart broker has none', () => {
    expect(pick({ contract: contract('CT.EURUSD') })).toBeNull();
    // Even when that broker is failing: the current account belongs to another one
    expect(pick({ contract: contract('CT.EURUSD'), connections: [conn('ctrader', 'error')] })).toBeNull();
  });

  it('keeps the remembered account while its broker is still connecting', () => {
    expect(pick({
      currentId: 'ct1', contract: contract('CT.EURUSD'), connections: [conn('ctrader', 'connecting')],
    })).toBe('ct1');
    expect(pick({ accounts: [], currentId: 'ct1' })).toBe('ct1');
  });

  it('leaves the last tradable instrument in charge on a view-only chart', () => {
    const viewOnly = contract(`${VIEW_ONLY_ID_PREFIX}binance:BTCUSDT`, { viewOnly: true });
    const order = contract('HL.BTC');
    expect(followedContract(viewOnly, order)).toBe(order);
  });

  it('finds the same coin under another broker\'s name for it', () => {
    const list = [contract('OKX.ETH', { name: 'ETHUSDT', base: 'ETH' }), contract('OKX.BTC', { name: 'BTCUSDT', base: 'BTC' })];
    expect(sameInstrument(list, contract('HL.BTC', { name: 'BTC', base: 'BTC' }))?.id).toBe('OKX.BTC');
    expect(sameInstrument(list, contract('HL.SOL', { name: 'SOL', base: 'SOL' }))).toBeUndefined();
  });
});
