import { useState, useEffect, useRef, useMemo } from 'react';
import { marketDataService, type Contract, type ViewOnlyExchange } from '../services/marketDataService';
import { useStore } from '../store/useStore';
import { selectActiveWatchlist } from '../store/slices/watchlistsSlice';
import { selectActiveContract } from '../store/chartSelectors';
import { useInstrumentSearch, type InstrumentSearchScope } from '../hooks/useInstrumentSearch';
import { useClickOutside } from '../hooks/useClickOutside';
import { isViewOnlyContract } from '../utils/viewOnly';
import { exchangeLogoUrl } from '../constants/viewOnly';
import { SymbolLogo } from './shared/SymbolLogo';
import { InstrumentLogo } from './shared/InstrumentLogo';
import { RADIUS, SHADOW, Z } from '../constants/layout';
import { SearchIcon } from './icons/SearchIcon';
import { optionState, OPTION_SELECTED_BG, OPTION_HOVER } from '../constants/styles';
import { PROJECTX_ID, CTRADER_ID, MAIN_BROKERS, getBroker, brokerOfContract, networksOf } from '../constants/brokers';
import { linkOf, canBrowse } from '../utils/brokerLink';
import { BrokerDownNotice } from './shared/BrokerDownNotice';
import { IS_DEMO } from '../adapters/demo/index';

const WATCHLIST = 'watchlist';

/** `market` set = view-only instruments from public exchange data; `broker` set = that broker's symbols. */
interface Category {
  id: string;
  label: string;
  market: 'perpetual' | 'spot' | null;
  broker: string | null;
  disabled: boolean;
}

const CATEGORIES: Category[] = [
  { id: WATCHLIST,    label: 'Watchlist',  market: null,        broker: null,        disabled: false },
  ...MAIN_BROKERS.map((b) => ({ ...b.category, market: null, broker: b.id, disabled: false })),
  { id: 'perpetuals', label: 'Perpetuals', market: 'perpetual', broker: null,        disabled: false },
  { id: 'spot',       label: 'Spot',       market: 'spot',      broker: null,        disabled: false },
  { id: 'stocks',     label: 'Stocks',     market: null,        broker: null,        disabled: true },
];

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

interface Props {
  onClose: () => void;
  /** Called when a row is clicked. */
  onSelect: (c: Contract) => void;
  /** Highlights a row as the current pick (orange name, grey row). */
  isActive: (c: Contract) => boolean;
  /** Hide the "Watchlist" category tab (e.g. when adding to the watchlist itself). */
  hideWatchlistTab?: boolean;
  /** Open on this broker's list instead of the current instrument's. */
  initialBroker?: string;
}

/** The "Symbol search" dialog: categories, exchange chips, search, results with watchlist stars. */
export function InstrumentSearchModal({ onClose, onSelect, isActive, hideWatchlistTab, initialBroker }: Props) {
  const contract = useStore(selectActiveContract);
  // A selected cTrader account narrows the CFD list to the symbols it can actually trade
  const ctraderAccountId = useStore((s) =>
    s.accounts.find((a) => a.id === s.activeAccountId && a.exchange === CTRADER_ID)?.id,
  );

  // Open on the category of the instrument currently on the chart.
  const [activeCategory, setActiveCategory] = useState<string>(() => {
    const initial = getBroker(initialBroker);
    if (initial) return initial.category.id;
    if (isViewOnlyContract(contract)) return contract?.market === 'spot' ? 'spot' : 'perpetuals';
    return (brokerOfContract(contract?.id) ?? getBroker(PROJECTX_ID)!).category.id;
  });
  // Starts on the chart's own network, so a testnet symbol opens the testnet list
  const [activeExchange, setActiveExchange] = useState<string>(() => initialBroker ?? brokerOfContract(contract?.id)?.id ?? ALL_EXCHANGES);
  const [viewOnlyExchanges, setViewOnlyExchanges] = useState<ViewOnlyExchange[]>(
    () => marketDataService.peekViewOnlyExchanges() ?? [],
  );

  const modalRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const categories = hideWatchlistTab ? CATEGORIES.filter((c) => c.id !== WATCHLIST) : CATEGORIES;
  const currentCategory = CATEGORIES.find((c) => c.id === activeCategory);
  const categoryMarket = currentCategory?.market ?? null;
  const mainBroker = getBroker(currentCategory?.broker ?? undefined);
  const connections = useStore((s) => s.connections);
  // Every network of this tab's broker is offered; ones that can't be listed are greyed out
  const networks = mainBroker ? networksOf(mainBroker) : [];
  const isUp = (b: { id: string }) => IS_DEMO || linkOf(connections, getBroker(b.id)!).status === 'connected';
  const broker = networks.find((b) => b.id === activeExchange) ?? networks.find(isUp) ?? mainBroker;
  // Public exchanges list their symbols without a login
  const brokerConnected = !!broker && canBrowse(broker, isUp(broker));
  const isWatchlist = activeCategory === WATCHLIST;

  const watchlist = useStore((s) => selectActiveWatchlist(s).symbols);
  const toggleWatchlist = useStore((s) => s.toggleWatchlist);

  // What to search: public exchange listings for Perpetuals/Spot, a broker for Futures/CFD, nothing for the watchlist.
  const brokerId = broker?.id;
  const scope: InstrumentSearchScope = useMemo(
    () => categoryMarket
      ? { kind: 'view-only', market: categoryMarket, exchange: activeExchange || undefined }
      : brokerId && brokerConnected
        ? { kind: 'broker', broker: brokerId, accountId: brokerId === CTRADER_ID ? ctraderAccountId : undefined }
        : { kind: 'none' },
    [categoryMarket, brokerId, brokerConnected, activeExchange, ctraderAccountId],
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
  const displayList = isWatchlist ? watchlistMatches : broker && !brokerConnected ? [] : searchList;

  useEffect(() => {
    marketDataService.listViewOnlyExchanges().then(setViewOnlyExchanges).catch(() => { /* picker still works for futures */ });
  }, []);

  useClickOutside(modalRef, true, onClose);

  useEffect(() => {
    const t = setTimeout(() => searchInputRef.current?.focus(), 50);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { clearTimeout(t); window.removeEventListener('keydown', onKey); };
  }, [onClose]);

  // Exchange chips: the broker for Futures/CFD; for Perpetuals/Spot, every exchange offering that market.
  const exchangeOptions: Array<{ id: string; label: string; logo: string | null }> = categoryMarket
    ? [
        { id: ALL_EXCHANGES, label: 'All', logo: null },
        ...viewOnlyExchanges
          .filter((x) => x.markets.includes(categoryMarket))
          .map((x) => ({ id: x.id, label: x.label, logo: exchangeLogoUrl(x.id) })),
      ]
    : networks.map((b) => ({ id: b.id, label: b.label, logo: b.logo }));

  return (
    <div
      ref={modalRef}
      className="fixed bg-(--color-surface) border border-(--color-border) rounded-xl shadow-lg"
      style={{ zIndex: Z.DROPDOWN, boxShadow: SHADOW.XL, width: 620, top: '50%', left: '50%', transform: 'translate(-50%, -50%)', display: 'flex', flexDirection: 'column', maxHeight: '90vh', minHeight: 560 }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', padding: '16px 20px 14px', gap: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--color-text)', flex: 1 }}>Symbol search</span>
        <button
          onClick={onClose}
          className="focus:outline-none flex items-center justify-center hover:bg-(--color-hover-soft) hover:text-(--color-text) text-(--color-text-muted) transition-colors"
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
          <SearchIcon className="text-(--color-text-muted)" />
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
        {categories.map((cat) => (
          <button
            key={cat.id}
            onClick={() => {
              if (cat.disabled) return;
              setActiveCategory(cat.id);
              setQuery('');
              setActiveExchange(ALL_EXCHANGES);
            }}
            disabled={cat.disabled}
            className={`text-xs font-medium transition-colors ${
              cat.disabled
                ? 'opacity-40 cursor-default'
                : `${optionState(cat.id === activeCategory)} text-(--color-text)`
            }`}
            style={{ padding: '4px 10px', borderRadius: RADIUS.XL, border: 'none', cursor: cat.disabled ? 'default' : 'pointer' }}
            title={cat.disabled ? 'Coming soon' : undefined}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Exchange filter row */}
      {!isWatchlist && (exchangeOptions.length > 1 || broker) ? (
        <div className="flex items-center gap-1 flex-wrap" style={{ padding: '6px 20px 0' }}>
          {exchangeOptions.map((ex) => {
            const selected = broker ? ex.id === broker.id : ex.id === activeExchange;
            const down = !categoryMarket && !canBrowse(getBroker(ex.id), isUp(ex));
            return (
              <button
                key={ex.id || 'all'}
                onClick={selected ? undefined : () => setActiveExchange(ex.id)}
                title={down && !selected ? `${ex.label} is not connected` : undefined}
                className={`text-xs font-medium transition-colors text-(--color-text) ${optionState(selected)}${down ? ' opacity-50 grayscale' : ''}`}
                style={{ padding: '3px 10px', borderRadius: RADIUS.XL, border: 'none', cursor: selected ? 'default' : 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}
              >
                {ex.id !== ALL_EXCHANGES && <SymbolLogo src={ex.logo} label={ex.label} size={14} round={false} />}
                {ex.label}
              </button>
            );
          })}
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
        {broker && !brokerConnected && (
          <BrokerDownNotice
            link={linkOf(connections, broker)}
            hint={`Add your ${broker.label} login to see its symbols. Perpetuals and Spot can be viewed without it.`}
            onOpenSettings={onClose}
          />
        )}
        {!isWatchlist && !showingSearch && bookmarks.length === 0 && (categoryMarket || brokerConnected) && (
          <div className="px-3 py-6 text-sm text-(--color-text-muted) text-center">Type to search instruments</div>
        )}
        {displayList.map((c) => {
          const active = isActive(c);
          const bookmarked = isBookmarked(c);
          const starred = watchlist.some((w) => w.id === c.id);
          return (
            <div
              key={c.id}
              className={`flex items-center transition-colors cursor-pointer ${active ? OPTION_SELECTED_BG : OPTION_HOVER}`}
              style={{ padding: '10px 12px', borderRadius: RADIUS.LG }}
              onClick={() => onSelect(c)}
            >
              {/* Pins are futures symbols — other instruments show a logo instead */}
              {isViewOnlyContract(c) || brokerOfContract(c.id) ? (
                <span style={{ marginRight: 12 }}>
                  <InstrumentLogo contract={c} size={28} />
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
                    <span>{brokerOfContract(c.id) ? c.exchangeLabel : `Futures · ${getBroker(PROJECTX_ID)!.label}`}</span>
                    <SymbolLogo
                      src={(brokerOfContract(c.id) ?? getBroker(PROJECTX_ID)!).logo}
                      label={c.exchangeLabel ?? getBroker(PROJECTX_ID)!.label}
                      size={16}
                      round={false}
                    />
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
