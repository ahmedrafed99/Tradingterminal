import { Router } from 'express';
import { z } from 'zod';
import axios from 'axios';
import { validateBody, validateQuery } from '../validate';
import { withConnection, resolveAdapter } from '../middleware/withConnection';
import { getBarsCached } from '../services/barCache';

const router = Router();

const RetrieveBarsSchema = z.object({
  contractId: z.string().min(1),
  live: z.boolean().default(false),
  unit: z.number().int().positive(),
  unitNumber: z.number().int().positive(),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  limit: z.number().int().positive().max(50000).optional(),
  includePartialBar: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Quarterly futures contract rollover helpers
// Quarterly months: H (Mar), M (Jun), U (Sep), Z (Dec)
// ---------------------------------------------------------------------------

const QUARTERLY_MONTHS = ['H', 'M', 'U', 'Z'] as const;

/** Given a contract ID like CON.F.US.ENQ.M26, return the previous quarterly
 *  contract ID (CON.F.US.ENQ.H26). Returns null for non-futures IDs. */
function getPreviousContractId(contractId: string): string | null {
  const match = contractId.match(/^(CON\.F\.US\.[^.]+\.)([HMUZ])(\d{2})$/);
  if (!match) return null;

  const prefix = match[1];       // CON.F.US.ENQ.
  const monthCode = match[2];    // M
  let year = parseInt(match[3]); // 26

  const idx = QUARTERLY_MONTHS.indexOf(monthCode as typeof QUARTERLY_MONTHS[number]);
  if (idx < 0) return null;

  let prevIdx = idx - 1;
  if (prevIdx < 0) {
    prevIdx = QUARTERLY_MONTHS.length - 1; // wrap to Z
    year -= 1;
  }

  if (year < 0) return null;
  return `${prefix}${QUARTERLY_MONTHS[prevIdx]}${String(year).padStart(2, '0')}`;
}

type BrokerBar = { t: string; o: number; h: number; l: number; c: number; v: number };
type RetrieveBarsBody = z.infer<typeof RetrieveBarsSchema>;

// POST /market/bars — served through the shared history cache (services/barCache).
// On a cache miss the bars come from fetchStitchedBars below.
router.post('/bars', validateBody(RetrieveBarsSchema), withConnection(async (req, res) => {
  const adapter = resolveAdapter(req);
  const body = req.body as RetrieveBarsBody;
  const bars = await getBarsCached({
    key: `broker:${adapter.name}:${body.live ? 'live' : 'sim'}:${body.contractId}|${body.unit}|${body.unitNumber}`,
    unit: body.unit,
    unitNumber: body.unitNumber,
    startMs: new Date(body.startTime).getTime(),
    endMs: new Date(body.endTime).getTime(),
    limit: body.limit ?? 20000,
    includePartialBar: body.includePartialBar ?? false,
    fetch: (q) => fetchStitchedBars(adapter, {
      ...body,
      startTime: new Date(q.startMs).toISOString(),
      endTime: new Date(q.endMs).toISOString(),
      limit: q.limit,
      includePartialBar: q.includePartialBar,
    }),
  });
  res.json({ success: true, bars });
}));

/** Fetches from the current contract, then backfills from previous contracts
 *  if the current one doesn't cover the full requested time range. */
async function fetchStitchedBars(adapter: ReturnType<typeof resolveAdapter>, body: RetrieveBarsBody): Promise<BrokerBar[]> {
  const { contractId, startTime, limit } = body;
  const requestedStart = new Date(startTime).getTime();

  // Fetch from the current (active) contract
  const data = await adapter.marketData.retrieveBars(body) as {
    bars?: BrokerBar[];
    success: boolean;
    errorMessage?: string;
  };
  // Never let a failed request look like "no bars here" — the cache would remember it.
  if (data.success === false) throw new Error(data.errorMessage || 'History request failed');

  let allBars = data.bars ?? [];
  const maxBars = limit ?? 20000;

  // If bars don't reach back to startTime and we haven't hit the limit,
  // fetch from previous contract(s) to fill the gap
  if (allBars.length > 0 && allBars.length < maxBars) {
    // API returns descending (newest first) — oldest bar is the last element
    const oldestBarTime = new Date(allBars[allBars.length - 1].t).getTime();

    if (oldestBarTime > requestedStart) {
      let prevId = getPreviousContractId(contractId);
      let remaining = maxBars - allBars.length;
      let gapEnd = new Date(oldestBarTime - 60000).toISOString(); // 1 min before oldest

      // Walk back through at most 2 previous contracts
      for (let i = 0; i < 2 && prevId && remaining > 0; i++) {
        try {
          const prevData = await adapter.marketData.retrieveBars({
            ...body,
            contractId: prevId,
            endTime: gapEnd,
            limit: remaining,
          }) as typeof data;

          const prevBars = prevData.bars ?? [];
          if (prevBars.length === 0) break;

          allBars = allBars.concat(prevBars);
          remaining -= prevBars.length;

          // Move gap end further back if we still need more
          const prevOldest = new Date(prevBars[prevBars.length - 1].t).getTime();
          if (prevOldest <= requestedStart) break;
          gapEnd = new Date(prevOldest - 60000).toISOString();
          prevId = getPreviousContractId(prevId);
        } catch {
          break; // Previous contract may not exist in API
        }
      }
    }
  }

  return allBars;
}

// GET /market/contracts/search?q=NQ
const ContractSearchQuery = z.object({
  q: z.string().optional().default(''),
  live: z.enum(['true', 'false']).optional().default('false'),
});

router.get('/contracts/search', validateQuery(ContractSearchQuery), withConnection(async (req, res) => {
  const live = req.query['live'] === 'true';
  const data = await resolveAdapter(req).marketData.searchContracts(
    (req.query['q'] as string) ?? '',
    live,
    req.query['accountId'] as string | undefined,
  );
  res.json(data);
}));

// GET /market/contracts/available?live=false
router.get('/contracts/available', withConnection(async (req, res) => {
  const live = req.query['live'] === 'true';
  const data = await resolveAdapter(req).marketData.availableContracts(live);
  res.json(data);
}));

// GET /market/contracts/:id?live=false
router.get('/contracts/:id', withConnection(async (req, res) => {
  const live = req.query['live'] === 'true';
  const data = await resolveAdapter(req).marketData.searchContractById(req.params.id, live);
  res.json(data);
}));


// ---------------------------------------------------------------------------
// GET /market/chartapi-test
// Thin proxy to chartapi.topstepx.com for testing tick bar resolutions.
// Query params: symbol (e.g. /NQ), resolution (e.g. 100T), from (unix sec),
//               to (unix sec), countback (optional, bar count limit).
// Returns { success, data: { bars } } matching testTickResolutions.ts expectations.
// ---------------------------------------------------------------------------
const ChartApiTestQuery = z.object({
  symbol:     z.string().min(1),
  resolution: z.string().min(1),
  from:       z.string().min(1),
  to:         z.string().min(1),
  countback:  z.string().optional(),
  live:       z.enum(['true', 'false']).optional().default('false'),
});

router.get('/chartapi-test', (req, res, next) => {
  if (process.env.NODE_ENV === 'production') { res.status(404).json({ success: false, error: 'Not found' }); return; }
  next();
}, validateQuery(ChartApiTestQuery), async (req, res) => {
  const { symbol, resolution, from, to, countback, live } = req.query as Record<string, string>;

  try {
    const token = resolveAdapter(req).auth.getRealtimeCredentials?.()?.token;
    if (!token) {
      res.status(401).json({ success: false, error: 'Not connected to ProjectX — no auth token' });
      return;
    }

    const queryParams: Record<string, string> = {
      Symbol:     symbol,
      Resolution: resolution,
      From:       from,
      To:         to,
      SessionId:  'extended',
      Live:       live === 'true' ? 'true' : 'false',
    };
    if (countback) queryParams['Countback'] = countback;

    const url = `https://chartapi.topstepx.com/History/v2?${new URLSearchParams(queryParams)}`;

    const response = await axios.get<unknown>(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });

    res.json({ success: true, data: response.data });
  } catch (err: unknown) {
    const msg = axios.isAxiosError(err)
      ? `chartapi HTTP ${err.response?.status}: ${JSON.stringify(err.response?.data)}`
      : (err instanceof Error ? err.message : String(err));
    res.status(500).json({ success: false, error: msg });
  }
});

export default router;
