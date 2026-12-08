import type { ExchangeAdapter } from './types';

/**
 * Broker connections, kept separately for each app user.
 *
 * Every lookup takes the app user's id, so one user can never reach another
 * user's broker session — there is no server-wide "current" connection.
 */
interface UserConnections {
  adapters: Map<string, ExchangeAdapter>;        // connectionId → adapter
  accountToConnection: Map<string, string>;      // broker accountId → connectionId
  defaultExchangeId: string | null;
}

const users = new Map<number, UserConnections>();

function scope(userId: number): UserConnections {
  let s = users.get(userId);
  if (!s) {
    s = { adapters: new Map(), accountToConnection: new Map(), defaultExchangeId: null };
    users.set(userId, s);
  }
  return s;
}

/**
 * Key used by services shared across users (realtime hubs). Includes the user id so
 * two app users connecting the same broker login never share or tear down each other's hub.
 */
export function connectionKey(userId: number, connectionId: string): string {
  return `${userId}:${connectionId}`;
}

/** Inverse of `connectionKey`. */
export function userIdOfConnectionKey(key: string): number | null {
  const id = Number(key.slice(0, key.indexOf(':')));
  return Number.isInteger(id) ? id : null;
}

export function getAdapter(userId: number, exchangeId?: string): ExchangeAdapter {
  const s = scope(userId);
  const id = exchangeId ?? s.defaultExchangeId;
  if (!id) throw new Error('Not connected to a broker');
  const adapter = s.adapters.get(id);
  if (!adapter) throw new Error(`Broker connection "${id}" not found`);
  return adapter;
}

/** A connection by its id, or the first one of that broker type (ProjectX ids are usernames). */
export function getAdapterByExchange(userId: number, exchange: string): ExchangeAdapter {
  const s = scope(userId);
  const found = s.adapters.get(exchange) ?? [...s.adapters.values()].find((a) => a.name === exchange);
  if (!found) throw new Error(`Broker connection "${exchange}" not found`);
  return found;
}

/**
 * The connection that serves a contract: the broker claiming its id format, otherwise
 * the default one — skipping brokers with their own format, which can't serve foreign ids.
 * Throws when none can, so a request never reaches the wrong broker.
 */
export function getAdapterForContract(userId: number, contractId: string): ExchangeAdapter {
  const s = scope(userId);
  const all = [...s.adapters.values()];
  const owner = all.find((a) => a.ownsContract?.(contractId));
  if (owner) return owner;
  const fallback = getAdapter(userId);
  if (!fallback.ownsContract) return fallback;
  const other = all.find((a) => !a.ownsContract);
  if (!other) throw new Error('The broker for this instrument is not connected');
  return other;
}

export function setAdapter(userId: number, exchangeId: string, adapter: ExchangeAdapter): void {
  const s = scope(userId);
  s.adapters.set(exchangeId, adapter);
  if (!s.defaultExchangeId) s.defaultExchangeId = exchangeId;
}

export function removeAdapter(userId: number, exchangeId: string): void {
  const s = scope(userId);
  s.adapters.delete(exchangeId);
  if (s.defaultExchangeId === exchangeId) {
    const next = s.adapters.keys().next();
    s.defaultExchangeId = next.done ? null : next.value;
  }
  if (s.adapters.size === 0) users.delete(userId);
}

export function isConnected(userId: number, exchangeId?: string): boolean {
  const s = users.get(userId);
  if (!s) return false;
  if (exchangeId) return s.adapters.get(exchangeId)?.auth.isConnected() ?? false;
  for (const adapter of s.adapters.values()) {
    if (adapter.auth.isConnected()) return true;
  }
  return false;
}

export function listConnected(userId: number): string[] {
  const s = users.get(userId);
  if (!s) return [];
  return [...s.adapters.keys()].filter((id) => s.adapters.get(id)!.auth.isConnected());
}

/**
 * One of a user's live connections to a broker: the one holding `accountId`, or any of them
 * when no account is named. Null when there is none.
 */
export function findConnection(userId: number, exchange: string, accountId?: string): ExchangeAdapter | null {
  const s = users.get(userId);
  if (!s) return null;
  const candidates = accountId
    ? [s.adapters.get(s.accountToConnection.get(accountId) ?? '')]
    : [...s.adapters.values()];
  return candidates.find((a) => a?.name === exchange && a.auth.isConnected()) ?? null;
}

export function getDefaultExchangeId(userId: number): string | null {
  return users.get(userId)?.defaultExchangeId ?? null;
}

export function setDefaultExchangeId(userId: number, id: string): void {
  const s = scope(userId);
  if (!s.adapters.has(id)) throw new Error(`Cannot set default: exchange "${id}" is not connected.`);
  s.defaultExchangeId = id;
}

/** Users that currently have at least one live broker connection. */
export function listUsersWithConnections(): number[] {
  return [...users.keys()].filter((uid) => isConnected(uid));
}

// ---------------------------------------------------------------------------
// Account → connection routing (within one user)
// ---------------------------------------------------------------------------

export function registerAccountConnection(userId: number, accountId: string, connectionId: string): void {
  scope(userId).accountToConnection.set(accountId, connectionId);
}

export function unregisterConnectionAccounts(userId: number, connectionId: string): void {
  const s = users.get(userId);
  if (!s) return;
  for (const [accountId, connId] of s.accountToConnection.entries()) {
    if (connId === connectionId) s.accountToConnection.delete(accountId);
  }
}

export function getAdapterForAccount(userId: number, accountId: string): ExchangeAdapter {
  const s = scope(userId);
  const connId = s.accountToConnection.get(accountId);
  if (connId && s.adapters.has(connId)) return getAdapter(userId, connId);
  const fallback = getAdapter(userId); // fall back to this user's default
  // A one-account broker trades its own account whatever id it is given, so never hand it another's
  if (fallback.ownAccountId && fallback.ownAccountId() !== accountId) {
    throw new Error('The broker for this account is not connected');
  }
  return fallback;
}

/**
 * An adapter for reading market data only (never orders or account data):
 * the first of `userIds` with a live connection, or null.
 */
export function getMarketDataAdapter(userIds: number[]): ExchangeAdapter | null {
  for (const uid of userIds) {
    if (isConnected(uid)) return getAdapter(uid);
  }
  return null;
}
