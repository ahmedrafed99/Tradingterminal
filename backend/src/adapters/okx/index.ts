import type { ExchangeAdapter } from '../types';
import { createClient, type OkxState } from './client';
import { OKX_LIVE, OKX_REGIONS, type OkxNetwork } from './networks';
import { OkxIds } from './ids';
import { createInstruments } from './instruments';
import { createAuth } from './auth';
import { createAccounts } from './accounts';
import { createMarketData } from './marketData';
import { createOrders } from './orders';
import { createPositions } from './positions';
import { createTrades } from './trades';
import { createRealtime } from './realtime';

/** OKX perpetuals on live or demo, signed with an API key. */
export function createOkxAdapter(network: OkxNetwork = OKX_LIVE): ExchangeAdapter {
  // All mutable state lives here — isolated to this adapter instance
  const state: OkxState = {
    apiKey: null,
    secretKey: null,
    passphrase: null,
    uid: null,
    region: OKX_REGIONS[0],
    isDemo: network.isDemo,
    blocked: null,
  };

  const client = createClient(state);
  const ids = new OkxIds(state);
  const instruments = createInstruments(client);
  const { auth, recheck } = createAuth(state, client, instruments);
  const realtime = createRealtime(client, state, ids, instruments, network);

  const baseDisconnect = auth.disconnect.bind(auth);
  auth.disconnect = () => {
    realtime.dispose();
    baseDisconnect();
  };

  return {
    name: network.id,
    auth,
    accounts: createAccounts(client, state, recheck),
    marketData: createMarketData(client, network, ids, instruments),
    orders: createOrders(client, state, ids, instruments),
    positions: createPositions(client, ids, instruments),
    trades: createTrades(client, ids, instruments),
    realtime,
    ownsContract: (id: string) => ids.owns(id),
    ownAccountId: () => client.accountId(),
  };
}
