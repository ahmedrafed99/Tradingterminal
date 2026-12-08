import type { ExchangeAdapter } from '../types';
import type { HlState } from './client';
import { createClient } from './client';
import { createAuth } from './auth';
import { createAccounts } from './accounts';
import { createMarketData } from './marketData';
import { startAssets, stopAssets } from './assets';
import { createOrders } from './orders';
import { createPositions } from './positions';
import { createTrades } from './trades';
import { createRealtime } from './realtime';
import { createDeferredTargets } from './deferredTargets';
import { HlIds, isHlContractId } from './ids';
import { HL_LIVE, type HlNetwork } from './networks';

/** Hyperliquid perpetuals on one network, signed with an API wallet key. */
export function createHyperliquidAdapter(network: HlNetwork = HL_LIVE): ExchangeAdapter {
  // All mutable state lives here — isolated to this adapter instance
  const state: HlState = {
    privateKey: null,
    walletAddress: null,
    connected: false,
    isTestnet: network.isTestnet,
    apiUrl: network.apiUrl,
  };

  const client = createClient(state);
  const auth = createAuth(state, client);
  const ids = new HlIds(state);
  const held = createDeferredTargets(client, state, ids);
  const realtime = createRealtime(client, state, ids, held, network.wsPath);
  const orders = createOrders(client, ids, held);

  // Take profits still waiting from before (a restart, a reconnect) are picked up again
  const baseConnect = auth.connect.bind(auth);
  auth.connect = async (params) => {
    await baseConnect(params);
    startAssets(client); // the coin list is ready before the first order
    held.start();
  };

  const baseDisconnect = auth.disconnect.bind(auth);
  auth.disconnect = () => {
    realtime.dispose();
    held.stop();
    baseDisconnect();
    stopAssets(client);
  };

  return {
    name: network.id,
    auth,
    accounts: createAccounts(client, state),
    marketData: createMarketData(client, network, ids),
    orders,
    positions: createPositions(client, ids),
    trades: createTrades(client, ids),
    realtime,
    ownsContract: (id: string) => isHlContractId(id) && ids.owns(id),
    ownAccountId: () => client.getAccountId(),
  };
}
