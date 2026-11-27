import { useState, useEffect, useRef, useMemo } from 'react';
import { marketDataService, type Contract, type ViewOnlyExchange } from '../services/marketDataService';
import { useStore } from '../store/useStore';
import { selectActiveContract } from '../store/chartSelectors';
import { useInstrumentSearch, type InstrumentSearchScope } from '../hooks/useInstrumentSearch';
import { useClickOutside } from '../hooks/useClickOutside';
import { isViewOnlyContract } from '../utils/viewOnly';
import { coinLogoUrl, exchangeLogoUrl } from '../constants/viewOnly';
import { SymbolLogo } from './shared/SymbolLogo';
import { RADIUS, SHADOW, Z } from '../constants/layout';

const EXCHANGE_LOGOS: Record<string, string> = {
  ProjectX: 'https://s2fassets.s3.us-east-1.amazonaws.com/projectx-login.png',
};

/** `market` set = view-only instruments from public exchange data; null = broker futures. */
const WATCHLIST = 'watchlist';

const CATEGORIES = [
  { id: WATCHLIST,   label: 'Watchlist',  market: null,        disabled: false },
  { id: 'futures',    label: 'Futures',    market: null,        disabled: false },
  { id: 'perpetuals', label: 'Perpetuals', market: 'perpetual', disabled: false },
  { id: 'spot',       label: 'Spot',       market: 'spot',      disabled: false },
  { id: 'stocks',     label: 'Stocks',     market: null,        disabled: true },
  { id: 'cfd',        label: 'CFD',        market: null,        disabled: true },
] as const;

const BROKER_EXCHANGES = ['ProjectX'];
const ALL_EXCHANGES = '';

function StarIcon({ filled }: { filled: boolean }) {
  return filled ? (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" className="text-yellow-400">
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
    </svg>
  ) : (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-(--color-text-muted)">
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--color-text-muted)" strokeWidth="2">
      <circle cx="11" cy="11" r="8" />
      <path d="M21 21l-4.35-4.35" />
    </svg>
  );
}

export function InstrumentSelectorPopover() {
  const contract = useStore(selectActiveContract);
  const setContract = (c: Contract) => {
    const s = useStore.getState();
    s.setChartContract(s.selectedChart, c);
  };

  const connected = useStore((s) => s.connected);

  const [open, setOpen] = useState(false);
  // Open on the category of the instrument currently on the chart.
  const [activeCategory, setActiveCategory] = useState<string>(() =>
    isViewOnlyContract(contract) ? (contract?.market === 'spot' ? 'spot' : 'perpetuals') : 'futures',
  );
  const [activeExchange, setActiveExchange] = useState<string>(
    isViewOnlyContract(contract) ? ALL_EXCHANGES : BROKER_EXCHANGES[0],
  );
  const [viewOnlyExchanges, setViewOnlyExchanges] = useState<ViewOnlyExchange[]>([]);

  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const currentCategory = CATEGORIES.find((c) => c.id === activeCategory);
  const categoryMarket = currentCategory?.market ?? null;
  const isWatchlist = activeCategory === WATCHLIST;

  const watchlist = useStore((s) => s.watchlist);
  const toggleWatchlist = useStore((s) => s.toggleWatchlist);

  // What to search: public exchange listings for Perpetuals/Spot, the broker for Futures, nothing for the watchlist.
  const scope: InstrumentSearchScope = useMemo(
    () => isWatchlist
      ? { kind: 'none' }
      : categoryMarket
        ? { kind: 'view-only', market: categoryMarket, exchange: activeExchange || undefined }
        : { kind: 'futures' },
    [isWatchlist, categoryMarket, activeExchange],
  );

  const {
    query, setQuery, searching, results,
    showingSearch, displayList: searchList, bookmarks,
    isBookmarked, toggleBookmark,
  } = useInstrumentSearch(scope);

  // The watchlist tab lists saved instruments (filtered by what's typed) instead of search results.
  const watchlistMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? watchlist.filter((c) => `${c.name} ${c.description ?? ''}`.toLowerCase().includes(q))
      : watchlist;
  }, [watchlist, query]);
  const displayList = isWatchlist ? watchlistMatches : searchList;

  useEffect(() => {
    if (!open || viewOnlyExchanges.length > 0) return;
    marketDataService.listViewOnlyExchanges().then(setViewOnlyExchanges).catch(() => { /* picker still works for futures */ });
  }, [open, viewOnlyExchanges.length]);

  useClickOutside(containerRef, open, () => setOpen(false));

  // Focus search input when popover opens
  useEffect(() => {
    if (open) {
      setTimeout(() => searchInputRef.current?.focus(), 50);
    } else {
      setQuery('');
    }
  }, [open, setQuery]);

  function handleSelect(c: Contract) {
    setContract(c);
    setQuery('');
    setOpen(false);
  }

  // Exchange chips: broker for Futures; for Perpetuals/Spot, every exchange offering that market.
  const exchangeOptions: Array<{ id: string; label: string }> = categoryMarket
    ? [
        { id: ALL_EXCHANGES, label: 'All' },
        ...viewOnlyExchanges
          .filter((x) => x.markets.includes(categoryMarket))
          .map((x) => ({ id: x.id, label: x.label })),
      ]
    : BROKER_EXCHANGES.map((x) => ({ id: x, label: x }));

  return (
    <div ref={containerRef} className="relative" style={{ marginLeft: '8px' }}>
      {/* Trigger button */}
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 hover:bg-(--color-surface)/50 rounded transition-colors"
        style={{ padding: '4px 8px' }}
      >
        <span className="text-xs font-medium text-(--color-text)">
          {contract?.name ?? 'Select'}
        </span>
<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="var(--color-text-muted)" strokeWidth="1.5">
          <path d="M2.5 3.75L5 6.25L7.5 3.75" />
        </svg>
      </button>

      {/* Modal */}
      {open && (
        <div
          className="fixed bg-(--color-surface) border border-(--color-border) rounded-xl shadow-lg"
          style={{ zIndex: Z.DROPDOWN, boxShadow: SHADOW.XL, width: 620, top: '50%', left: '50%', transform: 'translate(-50%, -50%)', display: 'flex', flexDirection: 'column', maxHeight: '90vh', minHeight: 560 }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', padding: '16px 20px 14px', gap: 8 }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--color-text)', flex: 1 }}>Symbol search</span>
            <button
              onClick={() => setOpen(false)}
              className="focus:outline-none flex items-center justify-center hover:bg-(--color-hover-row) hover:text-(--color-text) text-(--color-text-muted) transition-colors"
              style={{ width: 22, height: 22, borderRadius: RADIUS.MD, border: 'none', background: 'transparent', cursor: 'pointer' }}
            >
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <line x1="1" y1="1" x2="9" y2="9" /><line x1="9" y1="1" x2="1" y2="9" />
              </svg>
            </button>
          </div>

          {/* Search input */}
          <div style={{ padding: '0 20px 12px' }}>
            <div className="flex items-center gap-2 bg-(--color-input) border border-(--color-border) transition-colors focus-within:border-(--color-text-dim)"
              style={{ padding: '8px 12px', borderRadius: RADIUS.XL }}
            >
              <SearchIcon />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search instrument..."
                className="bg-transparent border-none text-sm text-white flex-1 focus:outline-none placeholder-(--color-text-muted)"
              />
            </div>
          </div>

          <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)', margin: '0 5%' }} />

          {/* Category filter row */}
          <div className="flex items-center gap-1" style={{ padding: '10px 20px 0' }}>
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                onClick={() => {
                  if (cat.disabled) return;
                  setActiveCategory(cat.id);
                  setQuery('');
                  setActiveExchange(cat.market ? ALL_EXCHANGES : BROKER_EXCHANGES[0]);
                }}
                disabled={cat.disabled}
                className={`text-xs font-medium transition-colors ${
                  cat.disabled
                    ? 'opacity-40 cursor-default'
                    : cat.id === activeCategory
                      ? 'text-white bg-(--color-border)'
                      : 'text-(--color-text-muted) hover:text-(--color-text)'
                }`}
                style={{ padding: '4px 10px', borderRadius: RADIUS.XL, border: 'none', cursor: cat.disabled ? 'default' : 'pointer', background: cat.id === activeCategory ? 'var(--color-border)' : 'transparent' }}
                title={cat.disabled ? 'Coming soon' : undefined}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Exchange filter row */}
          {!isWatchlist && (exchangeOptions.length > 1 || !categoryMarket) ? (
            <div className="flex items-center gap-1 flex-wrap" style={{ padding: '6px 20px 0' }}>
              {exchangeOptions.map((ex) => (
                <button
                  key={ex.id || 'all'}
                  onClick={() => setActiveExchange(ex.id)}
                  className={`text-xs font-medium transition-colors ${
                    ex.id === activeExchange ? 'text-white' : 'text-(--color-text-muted) hover:text-(--color-text)'
                  }`}
                  style={{ padding: '3px 10px', borderRadius: RADIUS.XL, border: 'none', cursor: 'pointer', background: ex.id === activeExchange ? 'var(--color-border)' : 'transparent', display: 'flex', alignItems: 'center', gap: 5 }}
                >
                  {categoryMarket
                    ? ex.id !== ALL_EXCHANGES && <SymbolLogo src={exchangeLogoUrl(ex.id)} label={ex.label} size={14} round={false} />
                    : EXCHANGE_LOGOS[ex.id] && <img src={EXCHANGE_LOGOS[ex.id]} alt={ex.label} style={{ width: 14, height: 14, objectFit: 'contain', borderRadius: 2 }} />}
                  {ex.label}
                </button>
              ))}
            </div>
          ) : null}

          <div style={{ height: 8 }} />
          <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)', margin: '0 5%' }} />

          {/* Results list */}
          <div className="overflow-y-auto scrollbar-thin" style={{ flex: 1, padding: '6px 12px 10px' }}>
            {isWatchlist && displayList.length === 0 && (
              <div className="px-3 py-6 text-sm text-(--color-text-muted) text-center">
                {watchlist.length === 0
                  ? 'Your watchlist is empty. Star an instrument in Perpetuals or Spot to add it.'
                  : 'No matches in your watchlist'}
              </div>
            )}
            {!isWatchlist && searching && results.length === 0 && (
              <div className="px-3 py-6 text-sm text-(--color-text-muted) text-center">Searching...</div>
            )}
            {!isWatchlist && showingSearch && !searching && results.length === 0 && (
              <div className="px-3 py-6 text-sm text-(--color-text-muted) text-center">No results</div>
            )}
            {!isWatchlist && !categoryMarket && !connected && (
              <div className="px-3 py-6 text-sm text-(--color-text-muted) text-center">
                Connect your Topstep account to trade futures.
                <br />
                Perpetuals and Spot are available to view without connecting.
              </div>
            )}
            {!isWatchlist && !showingSearch && bookmarks.length === 0 && (categoryMarket || connected) && (
              <div className="px-3 py-6 text-sm text-(--color-text-muted) text-center">Type to search instruments</div>
            )}
            {displayList.map((c) => {
              const active = contract?.id === c.id;
              const bookmarked = isBookmarked(c);
              const starred = watchlist.some((w) => w.id === c.id);
              return (
                <div
                  key={c.id}
                  className={`flex items-center hover:bg-(--color-hover-row) transition-colors cursor-pointer ${active ? 'bg-(--color-hover-row)' : ''}`}
                  style={{ padding: '10px 12px', borderRadius: RADIUS.LG }}
                  onClick={() => handleSelect(c)}
                >
                  {/* Pins are broker symbols — view-only instruments show the coin logo instead */}
                  {isViewOnlyContract(c) ? (
                    <span style={{ marginRight: 12 }}>
                      <SymbolLogo src={coinLogoUrl(c.base)} label={c.base ?? c.name} size={28} />
                    </span>
                  ) : (
                    <button
                      onClick={(e) => toggleBookmark(c, e)}
                      className="p-0.5 hover:opacity-80 transition-opacity"
                      style={{ marginRight: 12, background: 'none', border: 'none', cursor: 'pointer' }}
                    >
                      <StarIcon filled={bookmarked} />
                    </button>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className={`text-sm font-medium ${active ? 'text-(--color-warning)' : 'text-(--color-text)'}`}>
                      {c.name}
                    </div>
                    <div className="text-xs text-(--color-text-muted) truncate">{c.description}</div>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-(--color-text-muted)" style={{ marginLeft: 12, flexShrink: 0 }}>
                    {isViewOnlyContract(c) ? (
                      <>
                        <span>{c.exchangeLabel}</span>
                        <SymbolLogo src={exchangeLogoUrl(c.exchange)} label={c.exchangeLabel ?? ''} size={20} />
                        <button
                          onClick={(e) => { e.stopPropagation(); toggleWatchlist(c); }}
                          className="p-0.5 hover:opacity-80 transition-opacity"
                          style={{ marginLeft: 8, background: 'none', border: 'none', cursor: 'pointer' }}
                          title={starred ? 'Remove from watchlist' : 'Add to watchlist'}
                        >
                          <StarIcon filled={starred} />
                        </button>
                      </>
                    ) : (
                      <>
                        <span>{currentCategory?.label ?? 'Futures'} · {activeExchange || BROKER_EXCHANGES[0]}</span>
                        {EXCHANGE_LOGOS[activeExchange] && <img src={EXCHANGE_LOGOS[activeExchange]} alt={activeExchange} style={{ width: 14, height: 14, objectFit: 'contain', borderRadius: 2 }} />}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
