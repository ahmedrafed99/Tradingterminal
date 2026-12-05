import { privateKeyToAccount } from 'viem/accounts';
import { LoginError, type ExchangeAuth, type ConnectParams } from '../types';
import type { HlClient, HlState } from './client';

interface HlUserRole {
  role: 'user' | 'agent' | 'vault' | 'subAccount' | 'missing';
  data?: { user?: `0x${string}` };
}

export function createAuth(state: HlState, client: HlClient): ExchangeAuth {
  let remember = true;

  return {
    async connect({ credentials }: ConnectParams) {
      const privateKey = credentials['privateKey']?.trim();
      if (!privateKey) throw new LoginError('Enter your API wallet private key.');

      const key = (privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`) as `0x${string}`;

      let account: { address: `0x${string}` };
      try {
        account = privateKeyToAccount(key);
      } catch {
        // The underlying error is dropped: it could echo the key
        throw new LoginError('That is not a valid private key (64 hex characters, usually starting 0x).');
      }

      // An API ("agent") wallet signs for a main account; balances and orders live on the latter
      const role = await client.info<HlUserRole>({ type: 'userRole', user: account.address });
      if (role.role === 'missing') {
        throw new LoginError(`Hyperliquid has no ${state.isTestnet ? 'testnet' : 'live'} account for this key.`);
      }
      const owner = role.role === 'agent' ? role.data?.user : undefined;

      state.privateKey = key;
      state.walletAddress = owner ?? account.address;
      state.label = credentials['label']?.trim() || null;
      state.connected = true;
      remember = credentials['remember'] !== 'false';
    },

    /** The server keeps the key (encrypted) so it never has to go back to the browser. */
    onLoginChange(save) {
      if (!remember || !state.privateKey) return;
      save({ privateKey: state.privateKey, wallet: this.accountKey!(), ...(state.label ? { label: state.label } : {}) });
    },

    disconnect() {
      state.privateKey = null;
      state.walletAddress = null;
      state.connected = false;
    },

    isConnected() {
      return state.connected && state.privateKey !== null;
    },

    setLabel(label: string) {
      state.label = label || null;
    },

    accountKey() {
      return state.walletAddress!.toLowerCase();
    },

    getStatus() {
      return {
        connected: state.connected,
        walletAddress: state.walletAddress,
        isTestnet: state.isTestnet,
        label: state.label ?? undefined,
        baseUrl: state.apiUrl,
      };
    },
  };
}
