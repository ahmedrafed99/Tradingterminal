import { useState, useLayoutEffect, useRef, useCallback } from 'react';
import { marketDataService, type Contract } from '../services/marketDataService';
import { useStore } from '../store/useStore';
import { PROJECTX_ID, brokerIdOf, getBroker } from '../constants/brokers';
import { canBrowse } from '../utils/brokerLink';

export interface InstrumentSearchResult {
  query: string;
  setQuery: (q: string) => void;
  results: Contract[];
  searching: boolean;
  bookmarks: Contract[];
  showingSearch: boolean;
  displayList: Contract[];
  isBookmarked: (c: Contract) => boolean;
  toggleBookmark: (c: Contract, e: React.MouseEvent) => void;
}

/**
 * Where to search. A broker's own symbols need a connection to it, unless it publishes them;
 * view-only searches public exchange listings and works for everyone.
 */
export type InstrumentSearchScope =
  | { kind: 'broker'; broker: string; accountId?: string }
  | { kind: 'view-only'; market: 'spot' | 'perpetual'; exchange?: string }
  /** No searching (e.g. the watchlist tab lists saved instruments instead). */
  | { kind: 'none' };

const FUTURES_SCOPE: InstrumentSearchScope = { kind: 'broker', broker: PROJECTX_ID };

const activeOnly = (contracts: Contract[]) => contracts.filter((c) => c.activeContract);

/** Keeps the current array when a refresh brought nothing new, so the list doesn't re-render. */
const keepIfSame = (next: Contract[]) => (prev: Contract[]) =>
  JSON.stringify(prev) === JSON.stringify(next) ? prev : next;

/**
 * Shared data/logic hook for instrument search.
 * Handles debounced contract search, pinned instrument (bookmark) resolution,
 * and bookmark toggling. UI stays in the consumer components.
 */
export function useInstrumentSearch(scope: InstrumentSearchScope = FUTURES_SCOPE): InstrumentSearchResult {
  const broker = scope.kind === 'broker' ? scope.broker : undefined;
  const accountId = scope.kind === 'broker' ? scope.accountId : undefined;
  const connected = useStore((s) =>
    s.connections.some((c) => c.status === 'connected' && brokerIdOf(c) === broker),
  );
  const browsable = canBrowse(getBroker(broker), connected);
  // Pins are futures symbols
  const pins = broker === PROJECTX_ID;
  const listOnEmpty = scope.kind === 'view-only' || !!getBroker(broker)?.listsOnEmptySearch;
  const pinnedInstruments = useStore((s) => s.pinnedInstruments);
  const pinInstrument = useStore((s) => s.pinInstrument);
  const unpinInstrument = useStore((s) => s.unpinInstrument);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Contract[]>([]);
  const [searching, setSearching] = useState(false);
  const [bookmarks, setBookmarks] = useState<Contract[]>([]);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const viewOnly = scope.kind === 'view-only';
  const idle = scope.kind === 'none';
  const scopeMarket = scope.kind === 'view-only' ? scope.market : undefined;
  const scopeExchange = scope.kind === 'view-only' ? scope.exchange : undefined;

  // Resolve pinned instrument symbols to Contract objects (futures only — pins are broker symbols).
  // Layout effects: a saved list must be on screen before the first paint.
  useLayoutEffect(() => {
    if (!pins || !connected || pinnedInstruments.length === 0) {
      setBookmarks([]);
      return;
    }
    let cancelled = false;
    const pick = (lists: Contract[][]) => lists.flatMap((list) => activeOnly(list).slice(0, 1));
    const saved = pick(pinnedInstruments.map((sym) => marketDataService.peekContracts(sym) ?? []));
    if (saved.length > 0) setBookmarks(keepIfSame(saved));
    Promise.all(pinnedInstruments.map((sym) => marketDataService.searchContracts(sym)))
      .then((lists) => { if (!cancelled) setBookmarks(keepIfSame(pick(lists))); })
      .catch(() => { /* keep the saved pins */ });
    return () => { cancelled = true; };
  }, [pins, connected, pinnedInstruments]);

  // Debounced search: show the saved list at once, then refresh it in the background
  // (picks up new listings and delistings). View-only lists popular instruments even with an empty query.
  useLayoutEffect(() => {
    const trimmed = query.trim();
    if (idle || (!viewOnly && (!browsable || (!trimmed && !listOnEmpty)))) {
      setResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    const filter = { exchange: scopeExchange, market: scopeMarket };
    const target = { exchange: broker, accountId };
    const stored = viewOnly
      ? marketDataService.peekViewOnlyContracts(trimmed, filter)
      : marketDataService.peekContracts(trimmed, false, target);
    const saved = stored && (viewOnly ? stored : activeOnly(stored));
    if (saved) setResults(keepIfSame(saved));
    setSearching(!saved);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      try {
        const contracts = viewOnly
          ? await marketDataService.searchViewOnlyContracts(trimmed, filter)
          : activeOnly(await marketDataService.searchContracts(trimmed, false, target));
        if (!cancelled) setResults(keepIfSame(contracts));
      } catch {
        if (!cancelled && !saved) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, trimmed ? 300 : 0);
    return () => { cancelled = true; clearTimeout(debounceRef.current); };
  }, [idle, viewOnly, broker, accountId, listOnEmpty, scopeMarket, scopeExchange, browsable, connected, query]);

  const isBookmarked = useCallback(
    (c: Contract) => pinnedInstruments.some((sym) => c.name.toUpperCase().startsWith(sym.toUpperCase())),
    [pinnedInstruments],
  );

  const toggleBookmark = useCallback(
    (c: Contract, e: React.MouseEvent) => {
      e.stopPropagation();
      const name = c.name;
      const sym = name.replace(/[A-Z]\d+$/i, '');
      if (pinnedInstruments.includes(sym)) {
        unpinInstrument(sym);
      } else {
        pinInstrument(sym);
      }
    },
    [pinnedInstruments, pinInstrument, unpinInstrument],
  );

  const showingSearch = listOnEmpty || query.trim().length > 0;
  const displayList = showingSearch ? results : bookmarks;

  return {
    query,
    setQuery,
    results,
    searching,
    bookmarks,
    showingSearch,
    displayList,
    isBookmarked,
    toggleBookmark,
  };
}
