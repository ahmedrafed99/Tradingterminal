import type { ExchangeAuth, ConnectParams } from '../types';
import { CtSession, exchangeCode } from './session';

/**
 * Credentials accepted:
 *  - `code`                       — OAuth code from the "Log in with cTrader" redirect (first login)
 *  - `refreshToken`               — saved token from an earlier login (reconnect)
 */
export function createAuth(session: CtSession): ExchangeAuth {
  return {
    async connect({ credentials }: ConnectParams) {
      if (credentials['code']) {
        const t = await exchangeCode(credentials['code']);
        session.accessToken = t.accessToken;
        session.refreshToken = t.refreshToken;
        session.expiresAt = t.expiresAt;
      } else if (credentials['refreshToken']) {
        session.refreshToken = credentials['refreshToken'];
        session.expiresAt = 1; // force a refresh on first use
        session.accessToken = await session.freshToken();
      } else {
        throw new Error('cTrader login needs an authorization code or a saved refresh token.');
      }
      session.label = credentials['label']?.trim() || null;
      const accounts = await session.loadAccounts();
      session.connected = true;
      console.log(`[cTrader auth] connected — ${accounts.length} account(s)`);
    },

    onLoginChange(save) {
      const persist = () => save({ refreshToken: session.refreshToken, ...(session.label ? { label: session.label } : {}) });
      session.onTokensChanged = persist;
      persist();
    },

    setLabel(label: string) {
      session.label = label || null;
    },

    disconnect() {
      session.onTokensChanged = null;
      session.close();
      session.accessToken = '';
      session.refreshToken = '';
    },

    isConnected: () => session.connected,

    getStatus: () => ({
      connected: session.connected,
      accounts: session.accounts.map((a) => ({ id: String(a.id), live: a.isLive, broker: a.broker, login: a.login })),
    }),
  };
}
