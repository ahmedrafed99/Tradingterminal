/**
 * A private stream is reported down when refused or when it stays unreachable, and a failed
 * request is only blamed on the connection when the error says so.
 */
import { describe, it, expect, vi } from 'vitest';
import { downTracker, dropWhenSilent } from '../adapters/shared/privateStream';
import { isConnectionFailure } from '../adapters/shared/connectionFailure';

describe('private stream', () => {
  it('ignores a drop the first retry repairs, and reports a lasting one once', () => {
    const report = vi.fn();
    const down = downTracker(report);
    down.lost('unreachable');
    down.up();
    down.lost('unreachable');
    expect(report).not.toHaveBeenCalled();
    down.lost('unreachable');
    down.lost('unreachable');
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('says it recovered only after having reported it down, not when closed on purpose', () => {
    const recovered = vi.fn();
    const down = downTracker(vi.fn(), recovered);
    down.up();
    down.refused('no');
    down.reset();
    down.up();
    expect(recovered).not.toHaveBeenCalled();
    down.refused('no');
    down.up();
    expect(recovered).toHaveBeenCalledTimes(1);
  });

  it('drops a socket that stops answering', () => {
    vi.useFakeTimers();
    const socket = { on: vi.fn(), off: vi.fn(), terminate: vi.fn() };
    const stop = dropWhenSilent(socket as never, vi.fn(), 1000);
    vi.advanceTimersByTime(1000);
    expect(socket.terminate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(socket.terminate).toHaveBeenCalled();
    stop();
    vi.useRealTimers();
  });
});

describe('failed request', () => {
  it('tells a broken connection from an ordinary refusal', () => {
    expect(isConnectionFailure(new Error('OKX could not be reached (timeout)'))).toBe(true);
    expect(isConnectionFailure(Object.assign(new Error('OKX: Your IP is not allowed'), { code: '50110' }))).toBe(true);
    expect(isConnectionFailure({ message: 'Request failed', response: { status: 401 } })).toBe(true);
    expect(isConnectionFailure(Object.assign(new Error('OKX: Insufficient margin'), { code: '51008' }))).toBe(false);
  });
});
