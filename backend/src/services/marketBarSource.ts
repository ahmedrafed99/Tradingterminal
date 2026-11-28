/**
 * Server-side bar fetching for any instrument, independent of the browser.
 *
 * - Public (view-only) instruments ("pub:<exchange>:<market>:<symbol>") go
 *   straight to the exchange's public REST API — no login needed.
 * - Anything else is treated as a broker contract and goes through the
 *   connected exchange adapter (skipped while not connected).
 */

import { getMarketDataAdapter } from '../adapters/registry';
import { getPublicProvider } from '../publicMarket/registry';
import { parseContractId } from '../publicMarket/symbolService';
import { retrieveCandles } from '../publicMarket/candleEngine';
import type { TimeframeSpec } from './triggerConditions';

export interface SourceBar {
  /** Bar open time, epoch seconds. */
  startSec: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

export class SourceUnavailableError extends Error {}

interface RawBar { t: string; o: number; h: number; l: number; c: number }

function toSourceBars(raw: RawBar[] | undefined): SourceBar[] {
  return (raw ?? [])
    .map((b) => ({ startSec: Math.floor(new Date(b.t).getTime() / 1000), o: b.o, h: b.h, l: b.l, c: b.c }))
    .filter((b) => Number.isFinite(b.startSec) && Number.isFinite(b.c))
    .sort((a, b) => a.startSec - b.startSec);
}

/**
 * Most recent `count` bars (oldest first). When `includePartial` is true the
 * last bar may still be forming — its close is the live price.
 */
export async function fetchRecentBars(
  contractId: string,
  tf: TimeframeSpec,
  count: number,
  includePartial: boolean,
  /** Users whose broker connection may be used for broker (non-public) instruments. */
  viaUserIds: number[] = [],
): Promise<SourceBar[]> {
  const endMs = Date.now();
  const startMs = endMs - tf.periodSec * 1000 * (count + 1);

  const pub = parseContractId(contractId);
  if (pub) {
    const provider = getPublicProvider(pub.exchange);
    if (!provider || !provider.markets.includes(pub.market)) {
      throw new SourceUnavailableError(`Unknown instrument ${contractId}`);
    }
    const bars = toSourceBars(await retrieveCandles(provider, {
      market: pub.market,
      symbol: pub.symbol,
      unit: tf.unit,
      unitNumber: tf.unitNumber,
      startMs,
      endMs,
      limit: count + 1,
    }));
    if (includePartial) return bars.slice(-count);
    // Public endpoints always return the forming bar — drop any bar that hasn't ended yet
    // (judged by the bar's own start, so it works whatever the exchange's alignment).
    const nowSec = endMs / 1000;
    return bars.filter((b) => b.startSec + tf.periodSec <= nowSec).slice(-count);
  }

  // Broker data comes only through one of the requesting users' own connections
  const adapter = getMarketDataAdapter(viaUserIds);
  if (!adapter) throw new SourceUnavailableError('Not connected to exchange');
  const result = await adapter.marketData.retrieveBars({
    contractId,
    live: false,
    unit: tf.unit,
    unitNumber: tf.unitNumber,
    startTime: new Date(startMs).toISOString(),
    endTime: new Date(endMs).toISOString(),
    limit: count,
    includePartialBar: includePartial,
  }) as { bars?: RawBar[] };
  return toSourceBars(result?.bars).slice(-count);
}
