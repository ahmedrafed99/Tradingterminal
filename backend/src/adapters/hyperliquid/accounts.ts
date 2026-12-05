import type { ExchangeAccounts } from '../types';
import type { HlClient, HlState } from './client';
import type { HlClearinghouseState } from './positions';

interface HlSpotState {
  balances: { coin: string; total: string }[];
}

/** Account modes where USDC is shared between spot and perps and reported on the spot side. */
const SHARED_BALANCE_MODES = ['unifiedAccount', 'portfolioMargin'];

export async function readAccount(client: HlClient, state: HlState) {
  const wallet = client.getWalletAddress();
  const mode = await client.info<string>({ type: 'userAbstraction', user: wallet });

  let balance: number;
  if (SHARED_BALANCE_MODES.includes(mode)) {
    const spot = await client.info<HlSpotState>({ type: 'spotClearinghouseState', user: wallet });
    balance = parseFloat(spot.balances.find((b) => b.coin === 'USDC')?.total ?? '0');
  } else {
    const perps = await client.info<HlClearinghouseState>({ type: 'clearinghouseState', user: wallet });
    // The app adds open P&L itself, so it is taken out of the account value
    const openPnl = perps.assetPositions.reduce((sum, p) => sum + parseFloat(p.position.unrealizedPnl), 0);
    balance = parseFloat(perps.marginSummary.accountValue) - openPnl;
  }

  return {
    id: client.getAccountId(),
    // The end of the address tells several accounts apart
    name: state.label ?? `${state.isTestnet ? 'Hyperliquid testnet' : 'Hyperliquid'} …${wallet.slice(-4)}`,
    balance,
    canTrade: state.connected,
    isVisible: true,
    simulated: state.isTestnet,
  };
}

export function createAccounts(client: HlClient, state: HlState): ExchangeAccounts {
  return {
    async list() {
      return { success: true, accounts: [await readAccount(client, state)] };
    },
  };
}
