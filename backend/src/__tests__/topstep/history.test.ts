/**
 * TopstepX protection rule 6 (docs/shared/testing/): timeframes load the correct candles,
 * from the gateway and through the shared history cache.
 */
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn(), isAxiosError: () => false } }));
vi.mock('../../utils/debugLog', () => ({ debugLog: { log: vi.fn() } }));

import axios from 'axios';
import { getBarsCached, _useDatabaseForTests } from '../../services/barCache';
import { useGateway, connectedAdapter, sentTo, CHART_API } from './gateway';

const NQ = 'CON.F.US.ENQ.U26';
const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 5, 1);
const iso = (ms: number) => new Date(ms).toISOString();
const bar = (ms: number, o: number, h: number, l: number, c: number, v: number) => ({ t: iso(ms), o, h, l, c, v });

type Bars = { bars: { t: string }[] };
const request = (unit: number, unitNumber: number, endMs: number) =>
  ({ contractId: NQ, live: false, unit, unitNumber, startTime: iso(T0), endTime: iso(endMs), limit: 100, includePartialBar: false });

/** chartapi answers with times in milliseconds. */
const chartApi = (...bars: ReturnType<typeof bar>[]) => (url: string) =>
  url.startsWith(CHART_API) ? { bars: bars.map((b) => ({ ...b, t: Date.parse(b.t) })) } : undefined;

beforeEach(() => { vi.clearAllMocks(); });

describe('rule 6: candles from TopstepX', () => {
  it('passes minute bars through unchanged', async () => {
    const bars = [bar(T0 + 60_000, 2, 3, 1, 2, 5), bar(T0, 1, 2, 0, 2, 4)];
    useGateway((url) => (url.endsWith('/api/History/retrieveBars') ? { success: true, bars } : undefined));
    const adapter = await connectedAdapter();
    const req = request(2, 1, T0 + 120_000);
    expect((await adapter.marketData.retrieveBars(req) as Bars).bars).toEqual(bars);
    expect(sentTo('/api/History/retrieveBars')).toEqual([req]);
  });

  it('dates daily bars at midnight UTC', async () => {
    useGateway((url) => (url.endsWith('/api/History/retrieveBars') ? { success: true, bars: [bar(T0 + 5 * HOUR, 1, 2, 0, 2, 4)] } : undefined));
    const adapter = await connectedAdapter();
    const { bars } = await adapter.marketData.retrieveBars(request(4, 1, T0 + 5 * HOUR)) as Bars;
    expect(bars.map((b) => b.t)).toEqual([iso(T0)]);
  });

  it('builds 4-hour bars from 1-hour bars', async () => {
    useGateway(chartApi(bar(T0, 10, 12, 9, 11, 1), bar(T0 + HOUR, 11, 20, 8, 15, 2), bar(T0 + 4 * HOUR, 15, 16, 14, 14, 3)));
    const adapter = await connectedAdapter();
    const { bars } = await adapter.marketData.retrieveBars(request(3, 4, T0 + 8 * HOUR)) as Bars;
    expect(bars).toEqual([bar(T0, 10, 20, 8, 15, 3), bar(T0 + 4 * HOUR, 15, 16, 14, 14, 3)]);
    expect((axios.get as Mock).mock.calls[0][0]).toContain('Symbol=%2FNQ&Resolution=60');
  });

  it('fills a missing tail from the chart server', async () => {
    const latest = bar(T0 + 60_000, 2, 3, 1, 2, 5);
    useGateway((url) => {
      if (url.endsWith('/api/History/retrieveBars')) return { success: true, bars: [bar(T0, 1, 2, 0, 2, 4)] };
      return chartApi(latest)(url);
    });
    const adapter = await connectedAdapter();
    const { bars } = await adapter.marketData.retrieveBars(request(2, 1, T0 + 10 * 60_000)) as Bars;
    expect(bars.map((b) => b.t)).toEqual([latest.t, iso(T0)]);
  });
});

describe('rule 6: the shared history cache', () => {
  beforeEach(() => { _useDatabaseForTests(':memory:'); });

  const all = Array.from({ length: 10 }, (_, i) => bar(T0 + i * 60_000, i, i + 1, i - 1, i, i));
  const upstream = vi.fn(async ({ startMs, endMs }: { startMs: number; endMs: number }) =>
    all.filter((b) => Date.parse(b.t) >= startMs && Date.parse(b.t) <= endMs));
  const load = () => getBarsCached({ key: 'k', unit: 2, unitNumber: 1, startMs: T0, endMs: T0 + 9 * 60_000, limit: 100, includePartialBar: false, fetch: upstream });

  it('returns the same candles from the cache as from TopstepX', async () => {
    expect(await load()).toEqual(all);
    expect(await load()).toEqual(all);
  });
});
