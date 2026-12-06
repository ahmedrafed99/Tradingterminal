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

interface HlLedgerUpdate {
  time: number;
  delta: { type: string; usdc?: string; amount?: string; token?: string; user?: string; destination?: string };
}

/** Money that came in (+) or left (−) the account, from its ledger. Moves between own spot and perps don't count. */
export function mapTransfers(updates: HlLedgerUpdate[], wallet: string): { t: string; amount: number }[] {
  const me = wallet.toLowerCase();
  const out: { t: string; amount: number }[] = [];
  for (const u of updates) {
    const d = u.delta;
    let amount = 0;
    if (d.type === 'deposit') amount = parseFloat(d.usdc ?? '0');
    else if (d.type === 'withdraw') amount = -Math.abs(parseFloat(d.usdc ?? '0'));
    else if (d.type === 'send' && d.token === 'USDC' && d.user?.toLowerCase() !== d.destination?.toLowerCase()) {
      amount = d.destination?.toLowerCase() === me ? parseFloat(d.amount ?? '0') : -parseFloat(d.amount ?? '0');
    }
    if (amount) out.push({ t: new Date(u.time).toISOString(), amount });
  }
  return out.sort((a, b) => a.t.localeCompare(b.t));
}

export function createAccounts(client: HlClient, state: HlState): ExchangeAccounts {
  return {
    async list() {
      return { success: true, accounts: [await readAccount(client, state)] };
    },
    async balanceHistory() {
      const wallet = client.getWalletAddress();
      const ledger = await client.info<HlLedgerUpdate[]>({ type: 'userNonFundingLedgerUpdates', user: wallet, startTime: 0 });
      return { success: true, supported: true, transfers: mapTransfers(ledger, wallet) };
    },
  };
}
