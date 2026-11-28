import axios from 'axios';
import type { MarketKind, PublicContract } from './types';
import { listPublicProviders } from './registry';
import { searchSymbols } from './symbolService';

/**
 * Import a TradingView watchlist — from a share link (tradingview.com/watchlists/<id>/)
 * or from the text of TradingView's "Export list" .txt file (comma-separated
 * EXCHANGE:TICKER entries, "###Name" marks a section).
 */

const SHARE_LINK = /tradingview\.com\/watchlists\/(\d+)/i;
const SECTION_PREFIX = '###';
const FETCH_TIMEOUT_MS = 15_000;
const MAX_SYMBOLS = 1000;

export interface ImportedSymbol {
  /** TradingView symbol, e.g. KUCOIN:NEARUSDT */
  source: string;
  contract: PublicContract;
  /** True when the symbol's own exchange isn't supported and the pair came from another one. */
  substituted: boolean;
}

export interface WatchlistImportResult {
  /** List name from the share page; null for pasted / uploaded text. */
  name: string | null;
  imported: ImportedSymbol[];
  /** TradingView symbols with no match on any supported exchange (forex, indices, stocks…). */
  skipped: string[];
}

export class WatchlistImportError extends Error {}

/** Split the export text into EXCHANGE:TICKER entries, dropping section markers and duplicates. */
export function parseSymbolList(text: string): string[] {
  const out = new Set<string>();
  for (const raw of text.split(/[,\n\r]+/)) {
    const s = raw.trim();
    if (!s || s.startsWith(SECTION_PREFIX)) continue;
    out.add(s.toUpperCase());
  }
  return [...out].slice(0, MAX_SYMBOLS);
}

/** Download a shared watchlist page and read the symbol array embedded in it. */
async function fetchSharedList(id: string): Promise<{ name: string | null; symbols: string[] }> {
  // URL is rebuilt from the numeric id only — never fetch a user-supplied URL.
  const url = `https://www.tradingview.com/watchlists/${id}/`;
  let html: string;
  try {
    const res = await axios.get<string>(url, {
      timeout: FETCH_TIMEOUT_MS,
      responseType: 'text',
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36' },
    });
    html = res.data;
  } catch {
    throw new WatchlistImportError('Could not open that TradingView link. Check it is a public, shared watchlist.');
  }
  const match = html.match(/"symbols":(\[[^\]]*\])/);
  if (!match) throw new WatchlistImportError('No symbols found. The watchlist may be private — share it publicly in TradingView first.');
  // The list object reads {"id":…,"type":"custom","name":"…","symbols":[…]}
  const nameMatch = html.match(/"name":("(?:[^"\\]|\\.)*"),"symbols":\[/);
  try {
    const arr = JSON.parse(match[1]) as unknown[];
    return {
      name: nameMatch ? (JSON.parse(nameMatch[1]) as string) : null,
      symbols: parseSymbolList(arr.filter((x): x is string => typeof x === 'string').join(',')),
    };
  } catch {
    throw new WatchlistImportError('Could not read the watchlist from that page.');
  }
}

/** Find a TradingView symbol on its own exchange, else the same pair on the first supported exchange that lists it. */
async function resolve(tvSymbol: string, providerIds: string[]): Promise<ImportedSymbol | null> {
  const [prefix, ticker] = tvSymbol.includes(':') ? tvSymbol.split(':', 2) : ['', tvSymbol];
  if (!ticker) return null;
  const market: MarketKind = ticker.endsWith('.P') ? 'perpetual' : 'spot';
  const pair = ticker.replace(/\.P$/, '');

  // TradingView prefixes match our provider ids (BINANCE → binance, OKX → okx…).
  const own = prefix.toLowerCase();
  const order = providerIds.includes(own) ? [own, ...providerIds.filter((p) => p !== own)] : providerIds;

  // One search per symbol; the symbol lists are cached so this stays cheap.
  const candidates = await searchSymbols({ q: pair, market, limit: 200 });
  for (const exchange of order) {
    const contract = candidates.find((c) => c.exchange === exchange && `${c.base}${c.quote}` === pair);
    if (contract) return { source: tvSymbol, contract, substituted: exchange !== own };
  }
  return null;
}

export async function importWatchlist(source: string): Promise<WatchlistImportResult> {
  const link = source.match(SHARE_LINK);
  const { name, symbols } = link ? await fetchSharedList(link[1]) : { name: null, symbols: parseSymbolList(source) };
  if (symbols.length === 0) throw new WatchlistImportError('No symbols found.');

  const providerIds = listPublicProviders().map((p) => p.id);
  const results = await Promise.all(symbols.map((s) => resolve(s, providerIds)));

  const imported: ImportedSymbol[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  results.forEach((r, i) => {
    if (!r) skipped.push(symbols[i]);
    else if (!seen.has(r.contract.id)) {
      seen.add(r.contract.id);
      imported.push(r);
    }
  });
  return { name, imported, skipped };
}
