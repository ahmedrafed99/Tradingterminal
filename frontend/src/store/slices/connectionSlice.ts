import type { Account } from '../../services/accountService';
import type { Contract } from '../../services/marketDataService';

// ---------------------------------------------------------------------------
// Connection profiles — one per broker login
// ---------------------------------------------------------------------------
export interface ConnectionProfile {
  id: string;            // username / connectionId
  exchange?: string;     // broker id (constants/brokers); missing = projectx
  userName: string;
  label?: string;
  baseUrl: string;
  status: 'connected' | 'connecting' | 'disconnected' | 'error';
  errorMessage?: string;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
export interface AuthState {
  connected: boolean;
  baseUrl: string;
  rememberCredentials: boolean;
  connections: ConnectionProfile[];
  setConnected: (connected: boolean, baseUrl?: string) => void;
  setRememberCredentials: (on: boolean) => void;
  addConnection: (profile: ConnectionProfile) => void;
  removeConnection: (id: string) => void;
  /** The saved logins have been read, so a missing connection really is missing. */
  connectionsLoaded: boolean;
  setConnectionsLoaded: (loaded: boolean) => void;
  updateConnection: (id: string, patch: Partial<ConnectionProfile>) => void;
}

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------
export interface AccountsState {
  accounts: Account[];
  activeAccountId: string | null;
  setAccounts: (accounts: Account[]) => void;
  /** Accounts last seen, so a broker that can't answer still has them listed. */
  knownAccounts: Account[];
  setKnownAccounts: (accounts: Account[]) => void;
  setActiveAccountId: (id: string | null) => void;
  updateAccount: (partial: { id: string } & Partial<Account>) => void;
  /** Last used on each broker, to go back to when switching between brokers. */
  lastAccountByBroker: Record<string, string>;
  lastContractByBroker: Record<string, Contract>;
  rememberAccount: (brokerId: string, accountId: string) => void;
  rememberContract: (brokerId: string, contract: Contract) => void;
  /** The selected account and chart move together between brokers. */
  linkAccountChart: boolean;
  setLinkAccountChart: (on: boolean) => void;
  /** Counts switches made for the user, so the account selector can point them out. */
  accountSwitches: number;
  flashAccountSelector: () => void;
}

export type ConnectionSlice = AuthState & AccountsState;

type Set = {
  (partial: Partial<ConnectionSlice>): void;
  (fn: (s: ConnectionSlice) => Partial<ConnectionSlice>): void;
};

export const createConnectionSlice = (set: Set): ConnectionSlice => ({
  // Auth
  connected: false,
  baseUrl: 'https://api.topstepx.com',
  rememberCredentials: false,
  connections: [],
  connectionsLoaded: false,
  setConnectionsLoaded: (connectionsLoaded) => set({ connectionsLoaded }),

  setConnected: (connected, baseUrl) =>
    set((s) => ({ connected, baseUrl: baseUrl ?? s.baseUrl })),

  setRememberCredentials: (on) =>
    set({ rememberCredentials: on }),

  addConnection: (profile) =>
    set((s) => {
      const existing = s.connections.find((c) => c.id === profile.id);
      const connections = existing
        ? s.connections.map((c) => (c.id === profile.id ? profile : c))
        : [...s.connections, profile];
      return { connections, connected: connections.some((c) => c.status === 'connected') };
    }),

  removeConnection: (id) =>
    set((s) => {
      const connections = s.connections.filter((c) => c.id !== id);
      return { connections, connected: connections.some((c) => c.status === 'connected') };
    }),

  updateConnection: (id, patch) =>
    set((s) => {
      const connections = s.connections.map((c) => (c.id === id ? { ...c, ...patch } : c));
      return { connections, connected: connections.some((c) => c.status === 'connected') };
    }),

  // Accounts
  accounts: [],
  activeAccountId: null,
  setAccounts: (accounts) => set({ accounts }),
  knownAccounts: [],
  setKnownAccounts: (knownAccounts) => set({ knownAccounts }),
  setActiveAccountId: (id) => set({ activeAccountId: id }),
  lastAccountByBroker: {},
  lastContractByBroker: {},
  rememberAccount: (brokerId, accountId) =>
    set((s) => ({ lastAccountByBroker: { ...s.lastAccountByBroker, [brokerId]: accountId } })),
  rememberContract: (brokerId, contract) =>
    set((s) => ({ lastContractByBroker: { ...s.lastContractByBroker, [brokerId]: contract } })),
  linkAccountChart: true,
  setLinkAccountChart: (on) => set({ linkAccountChart: on }),
  accountSwitches: 0,
  flashAccountSelector: () => set((s) => ({ accountSwitches: s.accountSwitches + 1 })),
  updateAccount: (partial) =>
    set((s) => ({
      accounts: s.accounts.map((a) =>
        a.id === partial.id ? { ...a, ...partial } : a,
      ),
    })),
});
