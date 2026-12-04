import type { ExchangeAccounts } from '../types';
import type { HlClient, HlState } from './client';

interface ClearinghouseState {
  marginSummary: {
    accountValue: string;
    totalNtlPos: string;
    totalRawUsd: string;
    totalMarginUsed: string;
  };
  withdrawable: string;
}

interface HlSpotState {
  balances: { coin: string; total: string }[];
}

/** Account modes where USDC is shared between spot and perps and reported on the spot side. */
const SHARED_BALANCE_MODES = ['unifiedAccount', 'portfolioMargin'];

export function createAccounts(client: HlClient, state: HlState): ExchangeAccounts {
  return {
    async list() {
      const wallet = client.getWalletAddress();
      const mode = await client.info<string>({ type: 'userAbstraction', user: wallet });

      let balance: number;
      if (SHARED_BALANCE_MODES.includes(mode)) {
        const spot = await client.info<HlSpotState>({ type: 'spotClearinghouseState', user: wallet });
        balance = parseFloat(spot.balances.find((b) => b.coin === 'USDC')?.total ?? '0');
      } else {
        const perps = await client.info<ClearinghouseState>({ type: 'clearinghouseState', user: wallet });
        balance = parseFloat(perps.marginSummary.accountValue);
      }

      return {
        success: true,
        accounts: [
          {
            id: wallet,
            name: 'Hyperliquid',
            balance,
            canTrade: state.connected,
            isVisible: true,
            simulated: state.isTestnet,
          },
        ],
      };
    },
  };
}
