import axios from 'axios';
import { CtClient } from './client';
import { PT, type Env } from './protocol';

export const OAUTH_AUTHORIZE_URL = 'https://id.ctrader.com/my/settings/openapi/grantingaccess/';
export const OAUTH_TOKEN_URL = 'https://openapi.ctrader.com/apps/token';

export interface CtAccount {
  id: number;            // ctidTraderAccountId
  isLive: boolean;
  login: number;         // broker login number shown to the user
  broker: string;
}

export interface CtSymbol {
  symbolId: number;
  name: string;
  description: string;
  digits: number;
  pipPosition: number;
  quoteAssetId: number;  // currency the price is quoted in
  baseAssetId: number;
  lotSize: number;       // volume units (cents of base units) in one lot
  unitName: string;      // what one unit is, e.g. EUR or Oz
  minVolume: number;
  stepVolume: number;
  maxVolume: number;
  /** Weekly trading hours: seconds from Sunday 00:00 in `timeZone`. Absent when the broker sends none. */
  sessions?: { timeZone: string; intervals: [number, number][] };
}

export function toSessions(symbol: Record<string, unknown>): CtSymbol['sessions'] {
  const schedule = (symbol['schedule'] as Record<string, unknown>[] | undefined) ?? [];
  if (schedule.length === 0) return undefined;
  return {
    timeZone: String(symbol['scheduleTimeZone'] || 'UTC'),
    intervals: schedule.map((i): [number, number] => [Number(i['startSecond']), Number(i['endSecond'])]),
  };
}

export interface CtConfig { clientId: string; clientSecret: string; redirectUri: string }

export function readConfig(): CtConfig {
  const clientId = process.env.CTRADER_CLIENT_ID;
  const clientSecret = process.env.CTRADER_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('cTrader is not configured: set CTRADER_CLIENT_ID and CTRADER_CLIENT_SECRET in backend/.env');
  }
  const redirectUri = process.env.CTRADER_REDIRECT_URI
    ?? `${process.env.APP_URL ?? 'http://localhost:5173'}/auth/ctrader/callback`;
  return { clientId, clientSecret, redirectUri };
}

export function buildAuthorizeUrl(): string {
  const { clientId, redirectUri } = readConfig();
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, scope: 'trading', product: 'web' });
  return `${OAUTH_AUTHORIZE_URL}?${q}`;
}

interface TokenResponse { accessToken?: string; refreshToken?: string; expiresIn?: number; errorCode?: string; description?: string }

async function tokenCall(params: Record<string, string>): Promise<{ accessToken: string; refreshToken: string; expiresAt: number }> {
  const { clientId, clientSecret } = readConfig();
  const res = await axios.get<TokenResponse>(OAUTH_TOKEN_URL, { params: { ...params, client_id: clientId, client_secret: clientSecret } });
  const d = res.data;
  if (!d.accessToken || !d.refreshToken) throw new Error(`cTrader token error: ${d.errorCode ?? ''} ${d.description ?? ''}`.trim());
  return { accessToken: d.accessToken, refreshToken: d.refreshToken, expiresAt: Date.now() + (d.expiresIn ?? 0) * 1000 };
}

export const exchangeCode = (code: string) =>
  tokenCall({ grant_type: 'authorization_code', code, redirect_uri: readConfig().redirectUri });
export const refreshAccessToken = (refreshToken: string) =>
  tokenCall({ grant_type: 'refresh_token', refresh_token: refreshToken });

/** All mutable state for one connected cTrader user. */
export class CtSession {
  accessToken = '';
  refreshToken = '';
  expiresAt = 0;
  connected = false;
  /** The user's own name for this connection. */
  label: string | null = null;
  accounts: CtAccount[] = [];
  /** Called whenever cTrader issues new tokens (it replaces the refresh token each time). */
  onTokensChanged: (() => void) | null = null;
  private clients: Partial<Record<Env, CtClient>> = {};
  private authorized = new Set<number>();
  private symbols = new Map<number, Map<number, CtSymbol>>();
  private symbolsByName = new Map<number, Map<string, CtSymbol>>();
  private loadingSymbols = new Map<number, Promise<Map<number, CtSymbol>>>();
  private assets = new Map<number, Promise<Map<number, string>>>();
  /** Fan-out of raw account events (spots, executions) to the realtime layer. */
  private listeners = new Set<(accountId: number, payloadType: number, payload: Record<string, unknown>) => void>();

  onAccountEvent(h: (accountId: number, pt: number, p: Record<string, unknown>) => void): () => void {
    this.listeners.add(h);
    return () => this.listeners.delete(h);
  }

  private downListeners = new Set<(reason: string) => void>();

  onDown(h: (reason: string) => void): () => void {
    this.downListeners.add(h);
    return () => this.downListeners.delete(h);
  }

  private upListeners = new Set<() => void>();

  onUp(h: () => void): () => void {
    this.upListeners.add(h);
    return () => this.upListeners.delete(h);
  }

  private client(env: Env): CtClient {
    let c = this.clients[env];
    if (!c) {
      const cfg = readConfig();
      c = new CtClient(env, cfg.clientId, cfg.clientSecret);
      c.onEvent((pt, payload) => {
        const id = Number(payload['ctidTraderAccountId']);
        for (const l of this.listeners) l(id, pt, payload);
      });
      c.onDown((reason) => { for (const l of this.downListeners) l(reason); });
      c.onUp(() => { for (const l of this.upListeners) l(); });
      // After a reconnect the server forgets account auths — redo them
      c.onReady(() => {
        for (const a of this.accounts) {
          if ((a.isLive ? 'live' : 'demo') === env && this.authorized.has(a.id)) {
            this.authorized.delete(a.id);
            this.ensureAccount(a.id).catch((err) => {
              for (const l of this.downListeners) l(err instanceof Error ? err.message : String(err));
            });
          }
        }
      });
      this.clients[env] = c;
    }
    return c;
  }

  /** Make sure the access token is fresh (refresh 1 min early). */
  async freshToken(): Promise<string> {
    if (this.expiresAt && Date.now() > this.expiresAt - 60_000 && this.refreshToken) {
      const t = await refreshAccessToken(this.refreshToken);
      this.accessToken = t.accessToken; this.refreshToken = t.refreshToken; this.expiresAt = t.expiresAt;
      this.onTokensChanged?.();
    }
    return this.accessToken;
  }

  async loadAccounts(): Promise<CtAccount[]> {
    const c = this.client('live');
    await c.open();
    const res = await c.request(PT.GET_ACCOUNTS_BY_TOKEN_REQ, { accessToken: await this.freshToken() });
    const list = (res['ctidTraderAccount'] as Record<string, unknown>[] | undefined) ?? [];
    this.accounts = list.map((a) => ({
      id: Number(a['ctidTraderAccountId']),
      isLive: Boolean(a['isLive']),
      login: Number(a['traderLogin']),
      broker: String(a['brokerTitleShort'] ?? ''),
    }));
    return this.accounts;
  }

  accountOf(accountId: number | string): CtAccount {
    const a = this.accounts.find((x) => x.id === Number(accountId));
    if (!a) throw new Error(`cTrader account ${accountId} not found`);
    return a;
  }

  /** Connect the right host and authorize this trading account on it (once). */
  async ensureAccount(accountId: number | string): Promise<CtClient> {
    const acc = this.accountOf(accountId);
    const c = this.client(acc.isLive ? 'live' : 'demo');
    await c.open();
    if (!this.authorized.has(acc.id)) {
      await c.request(PT.ACCOUNT_AUTH_REQ, { ctidTraderAccountId: acc.id, accessToken: await this.freshToken() });
      this.authorized.add(acc.id);
    }
    return c;
  }

  async request(accountId: number | string, payloadType: number, payload: Record<string, unknown>) {
    const c = await this.ensureAccount(accountId);
    return c.request(payloadType, { ctidTraderAccountId: Number(accountId), ...payload });
  }

  /** Symbols for an account, with the trading details needed to size orders. Cached. */
  symbolsFor(accountId: number | string): Promise<Map<number, CtSymbol>> {
    const id = Number(accountId);
    const cached = this.symbols.get(id);
    if (cached) return Promise.resolve(cached);
    // Callers arriving while the list is loading share that load
    let loading = this.loadingSymbols.get(id);
    if (!loading) {
      loading = this.loadSymbols(id).finally(() => this.loadingSymbols.delete(id));
      this.loadingSymbols.set(id, loading);
    }
    return loading;
  }

  private async loadSymbols(id: number): Promise<Map<number, CtSymbol>> {
    const list = await this.request(id, PT.SYMBOLS_LIST_REQ, {});
    const light = (list['symbol'] as Record<string, unknown>[] | undefined) ?? [];
    const ids = light.filter((s) => s['enabled'] !== false).map((s) => Number(s['symbolId']));
    const byId = new Map<number, CtSymbol>();
    for (let i = 0; i < ids.length; i += 200) {
      const full = await this.request(id, PT.SYMBOL_BY_ID_REQ, { symbolId: ids.slice(i, i + 200) });
      for (const s of (full['symbol'] as Record<string, unknown>[] | undefined) ?? []) {
        const meta = light.find((l) => Number(l['symbolId']) === Number(s['symbolId'])) ?? {};
        byId.set(Number(s['symbolId']), {
          symbolId: Number(s['symbolId']),
          name: String(meta['symbolName'] ?? s['symbolId']),
          description: String(meta['description'] ?? ''),
          digits: Number(s['digits'] ?? 5),
          pipPosition: Number(s['pipPosition'] ?? 4),
          quoteAssetId: Number(meta['quoteAssetId'] ?? 0),
          baseAssetId: Number(meta['baseAssetId'] ?? 0),
          lotSize: Number(s['lotSize'] ?? 100000),
          unitName: String(s['measurementUnits'] ?? ''),
          minVolume: Number(s['minVolume'] ?? 1),
          stepVolume: Number(s['stepVolume'] ?? 1),
          maxVolume: Number(s['maxVolume'] ?? Number.MAX_SAFE_INTEGER),
          sessions: toSessions(s),
        });
      }
    }
    this.symbols.set(id, byId);
    this.symbolsByName.set(id, new Map([...byId.values()].map((s) => [s.name, s])));
    return byId;
  }

  /** Name of a broker asset (e.g. the account's deposit currency, "EUR"). Cached per account. */
  async assetName(accountId: number | string, assetId: number): Promise<string | undefined> {
    const id = Number(accountId);
    let names = this.assets.get(id);
    if (!names) {
      names = this.request(id, PT.ASSET_LIST_REQ, {}).then((res) => new Map(
        ((res['asset'] as Record<string, unknown>[] | undefined) ?? [])
          .map((a) => [Number(a['assetId']), String(a['name'] ?? '')] as const),
      ));
      names.catch(() => this.assets.delete(id));
      this.assets.set(id, names);
    }
    return (await names).get(assetId) || undefined;
  }

  async symbol(accountId: number | string, symbolId: number): Promise<CtSymbol> {
    const s = (await this.symbolsFor(accountId)).get(symbolId);
    if (!s) throw new Error(`cTrader symbol ${symbolId} not found`);
    return s;
  }

  close(): void {
    for (const c of Object.values(this.clients)) c?.close();
    this.clients = {};
    this.authorized.clear();
    this.symbols.clear();
    this.symbolsByName.clear();
    this.assets.clear();
    this.connected = false;
  }
}

/** Contract ids look like `CT.<accountId>.<symbolId>` — symbol ids differ per broker. */
export function makeContractId(accountId: number | string, symbolId: number | string): string {
  return `CT.${accountId}.${symbolId}`;
}
export function isCTraderContractId(contractId: string): boolean {
  return contractId.startsWith('CT.');
}
export function parseContractId(contractId: string): { accountId: number; symbolId: number } {
  const m = contractId.match(/^CT\.(\d+)\.(\d+)$/);
  if (!m) throw new Error(`Not a cTrader contract id: ${contractId}`);
  return { accountId: Number(m[1]), symbolId: Number(m[2]) };
}
