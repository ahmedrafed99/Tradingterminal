/**
 * TopstepX protection rule 7 (docs/shared/testing/), server side: connecting another broker
 * never takes over TopstepX accounts or instruments.
 */
import { describe, it, expect } from 'vitest';
import { setAdapter, registerAccountConnection, getAdapterForAccount, getAdapterForContract, getAdapterByExchange } from '../../adapters/registry';
import type { ExchangeAdapter } from '../../adapters/types';

const adapter = (name: string, prefix?: string) =>
  ({ name, ...(prefix ? { ownsContract: (id: string) => id.startsWith(prefix) } : {}), auth: { isConnected: () => true } }) as unknown as ExchangeAdapter;

describe('rule 7: brokers stay separate', () => {
  const hyperliquid = adapter('hyperliquid', 'HL.');
  const ctrader = adapter('ctrader', 'CT.');
  const topstep = adapter('projectx');
  // Another broker connected first, so it is the default
  setAdapter(9, 'hyperliquid', hyperliquid);
  setAdapter(9, 'ctrader', ctrader);
  setAdapter(9, 'trader', topstep);
  registerAccountConnection(9, '7', 'trader');

  it('sends TopstepX instruments, accounts and searches to TopstepX', () => {
    expect(getAdapterForContract(9, 'CON.F.US.ENQ.U26')).toBe(topstep);
    expect(getAdapterForAccount(9, '7')).toBe(topstep);
    expect(getAdapterByExchange(9, 'projectx')).toBe(topstep);
  });

  it('leaves the other brokers their own', () => {
    expect(getAdapterForContract(9, 'HL.BTC')).toBe(hyperliquid);
    expect(getAdapterForContract(9, 'CT.1.EURUSD')).toBe(ctrader);
  });
});
