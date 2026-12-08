import { describe, it, expect, vi } from 'vitest';
import { answerPing } from '../adapters/shared/browserSocket';

describe('broker sockets answer the speed check', () => {
  it('replies to a ping with its id, and to nothing else', () => {
    const send = vi.fn();
    const ws = { send, readyState: 1 };
    answerPing(ws, JSON.stringify({ action: 'subscribeUser' }));
    answerPing(ws, 'not json');
    expect(send).not.toHaveBeenCalled();
    answerPing(ws, JSON.stringify({ action: 'ping', id: '7' }));
    expect(JSON.parse(send.mock.calls[0][0])).toEqual({ event: 'pong', id: '7' });
  });
});
