import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  getAssets, getAssetIndex, getAssetSzDecimals, startAssets, stopAssets, refreshingAssetsOnRefusal,
} from '../adapters/hyperliquid/assets';
import type { HlClient } from '../adapters/hyperliquid/client';

const MINUTE = 60_000;

/** A Hyperliquid that lists the given coins and counts how often the list is downloaded. */
function exchange(...coins: string[]) {
  const listed = [...coins];
  const info = vi.fn(async () => [
    { universe: listed.map((name) => ({ name, szDecimals: 3, maxLeverage: 10 })) },
    listed.map(() => ({ markPx: '1', midPx: '1', dayNtlVlm: '0' })),
  ]);
  return { client: { info } as unknown as HlClient, info, listed };
}

afterEach(() => { vi.useRealTimers(); });

describe('Hyperliquid coin list', () => {
  it('builds orders from the saved copy, however old it is', async () => {
    vi.useFakeTimers();
    const { client, info } = exchange('BTC', 'ETH');
    expect(await getAssetIndex(client, 'ETH')).toBe(1);
    vi.advanceTimersByTime(60 * MINUTE);
    expect(await getAssetSzDecimals(client, 'BTC')).toBe(3);
    expect(info).toHaveBeenCalledTimes(1);
  });

  it('downloads the market figures again after 5 minutes', async () => {
    vi.useFakeTimers();
    const { client, info } = exchange('BTC');
    await getAssets(client);
    await getAssets(client);
    vi.advanceTimersByTime(6 * MINUTE);
    await getAssets(client);
    expect(info).toHaveBeenCalledTimes(2);
  });

  it('downloads again for a coin it does not know', async () => {
    const { client, info, listed } = exchange('BTC');
    await getAssetIndex(client, 'BTC');
    listed.push('NEW');
    expect(await getAssetIndex(client, 'NEW')).toBe(1);
    expect(info).toHaveBeenCalledTimes(2);
    await expect(getAssetIndex(client, 'NOPE')).rejects.toThrow('Unknown perp asset');
  });

  it('downloads on connect and once a day, until disconnected', async () => {
    vi.useFakeTimers();
    const { client, info } = exchange('BTC');
    startAssets(client);
    await vi.advanceTimersByTimeAsync(24 * 60 * MINUTE);
    expect(info).toHaveBeenCalledTimes(2);
    stopAssets(client);
    await vi.advanceTimersByTimeAsync(48 * 60 * MINUTE);
    expect(info).toHaveBeenCalledTimes(2);
  });

  it('keeps the saved copy when a download fails', async () => {
    const { client, info } = exchange('BTC');
    await getAssetIndex(client, 'BTC');
    info.mockRejectedValueOnce(new Error('offline'));
    await expect(getAssetIndex(client, 'NEW')).rejects.toThrow('offline');
    expect(await getAssetIndex(client, 'BTC')).toBe(0);
  });

  it('refreshes after a refusal over the size, without sending the order again', async () => {
    const { client, info } = exchange('BTC');
    const send = vi.fn(async () => { throw new Error('[HL] place: Order has invalid size.'); });
    await expect(refreshingAssetsOnRefusal(client, send)).rejects.toThrow('invalid size');
    expect(send).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledTimes(1);

    const broke = vi.fn(async () => { throw new Error('[HL] place: Insufficient margin'); });
    await expect(refreshingAssetsOnRefusal(client, broke)).rejects.toThrow('margin');
    expect(info).toHaveBeenCalledTimes(1);
  });
});
