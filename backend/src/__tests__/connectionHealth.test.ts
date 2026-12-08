/**
 * The server reports which of a user's connections still answer.
 */
import { describe, it, expect } from 'vitest';
import { setAdapter } from '../adapters/registry';
import type { ExchangeAdapter } from '../adapters/types';
import { connectionHealth } from '../services/connectionHealth';

const adapter = (list: () => Promise<unknown>, ping?: () => Promise<unknown>) =>
  ({ name: 'x', auth: { isConnected: () => true }, accounts: { list }, ping }) as unknown as ExchangeAdapter;

describe('connection health', () => {
  it('flags the connections that fail, whichever way they fail', async () => {
    const user = 9001;
    setAdapter(user, 'fine', adapter(async () => ({ success: true })));
    setAdapter(user, 'thrown', adapter(async () => { throw new Error('status code 401'); }));
    setAdapter(user, 'refused', adapter(async () => ({ success: false, errorMessage: 'Session expired' })));
    setAdapter(user, 'ping', adapter(async () => ({ success: true }), async () => { throw new Error('socket closed'); }));
    setAdapter(user, 'busy', adapter(async () => { throw new Error('Too Many Requests'); }));

    expect(await connectionHealth(user)).toEqual({
      fine: { ok: true },
      thrown: { ok: false, reason: 'status code 401' },
      refused: { ok: false, reason: 'Session expired' },
      ping: { ok: false, reason: 'socket closed' },
      busy: { ok: true },
    });
  });
});
