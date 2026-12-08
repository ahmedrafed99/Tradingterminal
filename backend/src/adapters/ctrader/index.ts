import type { ExchangeAdapter } from '../types';
import { CtSession, isCTraderContractId } from './session';
import { createAuth } from './auth';
import { createAccounts } from './accounts';
import { createMarketData } from './marketData';
import { createOrders, createPositions, createTrades } from './trading';
import { createRealtime } from './realtime';
import { PT } from './protocol';

export { buildAuthorizeUrl } from './session';

/** cTrader Open API: one app, every cTrader broker, live and demo accounts. */
export function createCTraderAdapter(): ExchangeAdapter {
  const session = new CtSession(); // all state for this user's connection lives here
  return {
    name: 'ctrader',
    auth: createAuth(session),
    accounts: createAccounts(session),
    marketData: createMarketData(session),
    orders: createOrders(session),
    positions: createPositions(session),
    trades: createTrades(session),
    realtime: createRealtime(session),
    ownsContract: isCTraderContractId,
    // Account listing carries on with a zero balance when a request fails
    ping: async () => {
      const [account] = session.accounts;
      if (account) await session.request(account.id, PT.TRADER_REQ, {});
    },
  };
}
