import type { ExchangeAccounts } from '../types';
import type { OkxClient, OkxState } from './client';

interface OkxBalance {
  totalEq: string;
  details: { ccy: string; upl: string }[];
}

const DOLLAR_COINS = ['USDT', 'USDC'];

/**
 * The total OKX itself shows: every coin held, in dollars. The app adds open P&L itself, so it is
 * taken out (perpetuals settle in the dollar coins).
 */
export function balanceOf(balance: OkxBalance): number {
  const openPnl = balance.details
    .filter((d) => DOLLAR_COINS.includes(d.ccy))
    .reduce((total, d) => total + Number(d.upl || 0), 0);
  return Number(balance.totalEq || 0) - openPnl;
}

export async function readAccount(client: OkxClient, state: OkxState) {
  const [balance] = await client.get<OkxBalance[]>('/api/v5/account/balance');
  return {
    id: client.accountId(),
    // The end of the user id tells several accounts apart
    name: state.label ?? `${state.isDemo ? 'OKX demo' : 'OKX'} …${state.uid!.slice(-4)}`,
    balance: balanceOf(balance),
    canTrade: !state.blocked,
    warnings: state.blocked ? [state.blocked] : [],
    isVisible: true,
    simulated: state.isDemo,
  };
}

export function createAccounts(client: OkxClient, state: OkxState, recheck: () => Promise<void>): ExchangeAccounts {
  return {
    async list() {
      await recheck();
      return { success: true, accounts: [await readAccount(client, state)] };
    },
  };
}
