import type { ExchangeAdapter } from '../types';
import type { HlState } from './client';
import { createClient } from './client';
import { createAuth } from './auth';
import { createAccounts } from './accounts';
import { createMarketData, clearMetaCache } from './marketData';
import { createOrders } from './orders';
import { createPositions } from './positions';
import { createTrades } from './trades';
import { createRealtime } from './realtime';
import { HlIds, isHlContractId } from './ids';

/** Hyperliquid perpetuals, live or testnet, signed with an API wallet key. */
export function createHyperliquidAdapter(): ExchangeAdapter {
  // All mutable state lives here — isolated to this adapter instance
  const state: HlState = {
    privateKey: null,
    walletAddress: null,
    connected: false,
    isTestnet: false,
    apiUrl: 'https://api.hyperliquid.xyz',
  };

  const client = createClient(state);
  const auth = createAuth(state, client);
  const ids = new HlIds(state);
  const realtime = createRealtime(client, state, ids);

  const baseDisconnect = auth.disconnect.bind(auth);
  auth.disconnect = () => {
    realtime.dispose();
    baseDisconnect();
    clearMetaCache(client);
  };

  return {
    name: 'hyperliquid',
    auth,
    accounts: createAccounts(client, state),
    marketData: createMarketData(client, state, ids),
    orders: createOrders(client, ids),
    positions: createPositions(client, ids),
    trades: createTrades(client, ids),
    realtime,
    ownsContract: isHlContractId,
  };
}
