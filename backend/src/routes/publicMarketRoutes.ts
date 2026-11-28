import { Router } from 'express';
import { z } from 'zod';
import { validateBody, validateQuery } from '../validate';
import { getPublicProvider, listPublicProviders } from '../publicMarket/registry';
import { parseContractId, searchSymbols, getContract } from '../publicMarket/symbolService';
import { retrieveCandles, UnsupportedTimeframeError } from '../publicMarket/candleEngine';
import { importWatchlist, WatchlistImportError } from '../publicMarket/watchlistImport';
import { getBarsCached } from '../services/barCache';

/**
 * View-only market data. Mounted without `withConnection` on purpose:
 * everything here uses public exchange endpoints, no login or broker needed.
 */
const router = Router();

// GET /public/exchanges — what the symbol picker can offer
router.get('/exchanges', (_req, res) => {
  res.json({
    success: true,
    exchanges: listPublicProviders().map((p) => ({ id: p.id, label: p.label, markets: p.markets })),
  });
});

const SymbolsQuery = z.object({
  q: z.string().optional().default(''),
  exchange: z.string().optional(),
  market: z.enum(['spot', 'perpetual']).optional(),
  limit: z.coerce.number().int().positive().max(200).optional().default(60),
});

// GET /public/symbols?q=btc&exchange=binance&market=perpetual
router.get('/symbols', validateQuery(SymbolsQuery), async (req, res) => {
  const parsed = SymbolsQuery.parse(req.query);
  try {
    const contracts = await searchSymbols(parsed);
    res.json({ success: true, contracts });
  } catch (err) {
    res.status(502).json({ success: false, errorMessage: err instanceof Error ? err.message : 'Symbol search failed' });
  }
});

const WatchlistImportBody = z.object({ source: z.string().min(1).max(50_000) });

// POST /public/watchlist-import — body { source: TradingView share link or exported list text }
router.post('/watchlist-import', validateBody(WatchlistImportBody), async (req, res) => {
  const { source } = req.body as z.infer<typeof WatchlistImportBody>;
  try {
    res.json({ success: true, ...(await importWatchlist(source)) });
  } catch (err) {
    const status = err instanceof WatchlistImportError ? 422 : 502;
    res.status(status).json({ success: false, errorMessage: err instanceof Error ? err.message : 'Import failed' });
  }
});

// GET /public/contract?id=pub:binance:spot:BTCUSDT
router.get('/contract', async (req, res) => {
  const id = String(req.query['id'] ?? '');
  const contract = await getContract(id).catch(() => null);
  if (!contract) {
    res.status(404).json({ success: false, errorMessage: 'Unknown instrument' });
    return;
  }
  res.json({ success: true, contract });
});

const BarsSchema = z.object({
  contractId: z.string().min(1),
  live: z.boolean().optional(),
  unit: z.number().int().positive(),
  unitNumber: z.number().int().positive(),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  limit: z.number().int().positive().max(50000).optional(),
  includePartialBar: z.boolean().optional(),
});

// POST /public/bars — same body as POST /market/bars
router.post('/bars', validateBody(BarsSchema), async (req, res) => {
  const body = req.body as z.infer<typeof BarsSchema>;
  const parsed = parseContractId(body.contractId);
  const provider = parsed ? getPublicProvider(parsed.exchange) : undefined;
  if (!parsed || !provider || !provider.markets.includes(parsed.market)) {
    res.status(404).json({ success: false, errorMessage: 'Unknown instrument' });
    return;
  }

  try {
    // Shared server cache: each stretch of history is fetched from the exchange once.
    const bars = await getBarsCached({
      key: `${body.contractId}|${body.unit}|${body.unitNumber}`,
      unit: body.unit,
      unitNumber: body.unitNumber,
      startMs: new Date(body.startTime).getTime(),
      endMs: new Date(body.endTime).getTime(),
      limit: body.limit ?? 20000,
      includePartialBar: body.includePartialBar ?? true,
      fetch: (q) => retrieveCandles(provider, {
        market: parsed.market,
        symbol: parsed.symbol,
        unit: body.unit,
        unitNumber: body.unitNumber,
        startMs: q.startMs,
        endMs: q.endMs,
        limit: q.limit,
      }),
    });
    res.json({ success: true, bars });
  } catch (err) {
    if (err instanceof UnsupportedTimeframeError) {
      res.status(422).json({ success: false, errorMessage: err.message });
      return;
    }
    res.status(502).json({
      success: false,
      errorMessage: `${provider.label}: ${err instanceof Error ? err.message : 'request failed'}`,
    });
  }
});

export default router;
