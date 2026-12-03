import type { ExchangeAccounts } from '../types';
import { PT } from './protocol';
import type { CtSession } from './session';

export function createAccounts(session: CtSession): ExchangeAccounts {
  return {
    async list() {
      const accounts = await Promise.all(session.accounts.map(async (a) => {
        let balance = 0;
        let currency: string | undefined;
        try {
          const res = await session.request(a.id, PT.TRADER_REQ, {});
          const t = (res['trader'] ?? {}) as Record<string, unknown>;
          balance = Number(t['balance'] ?? 0) / 10 ** Number(t['moneyDigits'] ?? 2);
          currency = await session.assetName(a.id, Number(t['depositAssetId'] ?? 0));
        } catch (err) {
          console.warn(`[cTrader] balance failed for ${a.id}:`, err instanceof Error ? err.message : err);
        }
        return {
          id: String(a.id),
          name: `${a.broker || 'cTrader'} #${a.login}${a.isLive ? '' : ' (demo)'}`,
          balance,
          currency,
          canTrade: true,
          isVisible: true,
          simulated: !a.isLive,
        };
      }));
      return { success: true, accounts };
    },
  };
}
