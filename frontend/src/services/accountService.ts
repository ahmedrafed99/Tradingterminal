import api from './api';
import { dedup } from '../utils/dedup';

export interface Account {
  id: string;
  name: string;
  balance: number;
  canTrade: boolean;
  /** Paper money: practice account or test network. */
  simulated?: boolean;
  isVisible: boolean;
  /** Broker id the account belongs to (constants/brokers). */
  exchange?: string;
  /** The connection it came through. */
  connectionId?: string;
  /** ISO code of the account's money, when the broker reports it (default USD). */
  currency?: string;
  ineligible?: boolean;
  /** Why the broker won't let this account trade, in words for the user. */
  warnings?: string[];
  /** Maximum Loss Limit floor (ProjectX/TopstepX only). Account is blown when balance <= maximumLoss. Updates once per day at session close. */
  maximumLoss?: number;
}

export interface BalanceHistory {
  /** False for brokers that don't report deposits and withdrawals. */
  supported: boolean;
  /** Money moved in (+) or out (−) of the account. */
  transfers: { t: string; amount: number }[];
}

export const accountService = {
  async balanceHistory(accountId: string): Promise<BalanceHistory> {
    const res = await api.get<BalanceHistory>(`/accounts/balance-history?accountId=${encodeURIComponent(accountId)}`);
    return { supported: !!res.data.supported, transfers: res.data.transfers ?? [] };
  },

  searchAccounts: dedup(async (): Promise<Account[]> => {
    const [accountsRes, eligibilityRes] = await Promise.allSettled([
      api.get<{ accounts: Account[]; success: boolean }>('/accounts'),
      api.get<{ accountId: string; ineligible: boolean; maximumLoss?: number }[]>('/accounts/eligibility'),
    ]);

    if (accountsRes.status === 'rejected') throw accountsRes.reason;

    const accounts = (accountsRes.value.data.accounts ?? [])
      .filter((a) => a.isVisible)
      .map((a) => ({ ...a, id: String(a.id) }));

    if (eligibilityRes.status === 'fulfilled') {
      const eligMap = new Map(eligibilityRes.value.data.map((e) => [e.accountId, e]));
      return accounts.map((a) => {
        const e = eligMap.get(a.id);
        return { ...a, ineligible: e?.ineligible ?? false, maximumLoss: e?.maximumLoss };
      });
    }

    return accounts;
  }),
};
