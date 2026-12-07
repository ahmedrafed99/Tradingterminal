/**
 * Account lockouts for brokers that have none of their own (all but TopstepX, which
 * enforces its lockouts itself). While an account is locked the server refuses every
 * instruction to its broker: place, modify, cancel and close. There is no unlock; a
 * lockout only runs out. Saved to disk, so a restart doesn't lift it.
 */
import fs from 'fs';
import path from 'path';
import type { ExchangeAdapter } from '../adapters/types';

const FILE = () => process.env.LOCKOUTS_FILE ?? path.join(__dirname, '..', '..', 'data', 'lockouts.json');

/** `<userId>:<accountId>` → when the lockout ends (ms). */
type Lockouts = Record<string, number>;

/** Only a missing file means "nothing locked": an unreadable one refuses orders. */
function readAll(): Lockouts {
  try {
    return JSON.parse(fs.readFileSync(FILE(), 'utf8')) as Lockouts;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new Error('Could not check the account lockouts, so nothing was sent.');
  }
}

/** When the account's lockout ends, or null when it isn't locked. */
export function lockoutExpiry(userId: number, accountId: string): number | null {
  const expiry = readAll()[`${userId}:${accountId}`];
  return expiry && expiry > Date.now() ? expiry : null;
}

/** Locks an account. A lockout already running is never shortened. */
export function addLockout(userId: number, accountId: string, expiryMs: number): void {
  const key = `${userId}:${accountId}`;
  const all = readAll();
  all[key] = Math.max(expiryMs, all[key] ?? 0);
  const file = FILE();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(all, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

/** True for brokers that keep and enforce lockouts themselves (TopstepX). */
export const hasOwnLockout = (adapter: ExchangeAdapter) => !!adapter.auth.getRealtimeCredentials;

/**
 * Puts the lockout check in front of everything that reaches the broker, so routes,
 * conditions and any later automation are all covered.
 */
export function enforceLockouts(userId: number, adapter: ExchangeAdapter): ExchangeAdapter {
  if (hasOwnLockout(adapter)) return adapter;

  function guard<P, R>(send: (params: P) => Promise<R>): (params: P) => Promise<R> {
    return async (params) => {
      // The connection's own account too: some brokers act on it whatever id is passed
      for (const id of [(params as { accountId?: unknown }).accountId, adapter.ownAccountId?.()]) {
        if (id != null && lockoutExpiry(userId, String(id))) {
          throw new Error('Account is locked. Wait for the lockout to expire.');
        }
      }
      return send(params);
    };
  }

  const { orders, positions } = adapter;
  return Object.assign(adapter, {
    orders: {
      ...orders,
      place: guard(orders.place.bind(orders)),
      modify: guard(orders.modify.bind(orders)),
      cancel: guard(orders.cancel.bind(orders)),
    },
    positions: {
      ...positions,
      ...(positions.closeContract ? { closeContract: guard(positions.closeContract.bind(positions)) } : {}),
    },
  });
}
