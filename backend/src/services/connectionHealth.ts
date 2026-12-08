import { getAdapter, listConnected } from '../adapters/registry';
import type { ExchangeAdapter } from '../adapters/types';

export interface ConnectionHealth {
  ok: boolean;
  reason?: string;
}

const CHECK_TIMEOUT_MS = 10_000;

/** A request that needs the connection to work: the broker's own check, or reading its accounts. */
async function probe(adapter: ExchangeAdapter): Promise<void> {
  const data = await (adapter.ping?.() ?? adapter.accounts.list()) as { success?: boolean; errorMessage?: string } | undefined;
  if (data?.success === false) throw new Error(data.errorMessage ?? 'The broker refused the request');
}

/** Being asked to slow down means the broker is there. */
function isRateLimit(err: unknown): boolean {
  return (err as { response?: { status?: number } })?.response?.status === 429
    || /too many requests|rate limit/i.test(err instanceof Error ? err.message : '');
}

async function check(adapter: ExchangeAdapter): Promise<ConnectionHealth> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The broker timed out')), CHECK_TIMEOUT_MS);
  });
  try {
    await Promise.race([probe(adapter), timeout]);
    return { ok: true };
  } catch (err) {
    if (isRateLimit(err)) return { ok: true };
    return { ok: false, reason: err instanceof Error ? err.message : 'Unknown error' };
  } finally {
    clearTimeout(timer);
  }
}

/** Whether each of a user's connections still answers, by connection id. */
export async function connectionHealth(userId: number): Promise<Record<string, ConnectionHealth>> {
  const entries = await Promise.all(
    listConnected(userId).map(async (id) => [id, await check(getAdapter(userId, id))] as const),
  );
  return Object.fromEntries(entries);
}
