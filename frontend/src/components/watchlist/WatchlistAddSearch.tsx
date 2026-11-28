import { useEffect, useRef, useState } from 'react';
import { marketDataService, type Contract } from '../../services/marketDataService';
import { useStore } from '../../store/useStore';
import { selectActiveWatchlist } from '../../store/slices/watchlistsSlice';
import { coinLogoUrl, exchangeLogoUrl } from '../../constants/viewOnly';
import { SymbolLogo } from '../shared/SymbolLogo';
import { PlusIcon } from '../icons/PlusIcon';
import { CheckIcon } from '../icons/CheckIcon';
import { RADIUS } from '../../constants/layout';

const MAX_RESULTS = 30;

/** Inline "add a symbol" search shown under the watchlist header. Clicking a result adds/removes it. */
export function WatchlistAddSearch({ onClose }: { onClose: () => void }) {
  const watchlist = useStore((s) => selectActiveWatchlist(s).symbols);
  const toggleWatchlist = useStore((s) => s.toggleWatchlist);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Contract[]>([]);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const found = await marketDataService.searchViewOnlyContracts(query.trim());
        if (!cancelled) setResults(found.slice(0, MAX_RESULTS));
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, query.trim() ? 300 : 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query]);

  return (
    <div className="border-b border-(--color-border)" style={{ padding: '0 12px 8px' }}>
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
        placeholder="Add symbol…"
        className="w-full bg-(--color-input) border border-(--color-border) text-sm text-white placeholder-(--color-text-muted) focus:outline-none focus:border-(--color-text-dim)"
        style={{ padding: '6px 10px', borderRadius: RADIUS.LG }}
      />
      <div className="overflow-y-auto scrollbar-thin" style={{ maxHeight: 260, marginTop: 6 }}>
        {loading && results.length === 0 && (
          <div className="text-xs text-(--color-text-muted) text-center" style={{ padding: '12px 0' }}>Searching…</div>
        )}
        {!loading && results.length === 0 && (
          <div className="text-xs text-(--color-text-muted) text-center" style={{ padding: '12px 0' }}>No results</div>
        )}
        {results.map((c) => {
          const added = watchlist.some((w) => w.id === c.id);
          return (
            <div
              key={c.id}
              onClick={() => toggleWatchlist(c)}
              className="flex items-center gap-2 cursor-pointer hover:bg-(--color-hover-row) transition-colors"
              style={{ padding: '6px 8px', borderRadius: RADIUS.MD }}
            >
              <SymbolLogo src={coinLogoUrl(c.base)} label={c.base ?? c.name} size={18} />
              <span className="text-xs font-medium text-(--color-text)">{c.name}</span>
              <span className="text-xs text-(--color-text-muted) truncate flex-1">{c.description}</span>
              <SymbolLogo src={exchangeLogoUrl(c.exchange)} label={c.exchangeLabel ?? ''} size={14} />
              <span
                className={`flex justify-end ${added ? 'text-(--color-buy)' : 'text-(--color-text)'}`}
                style={{ width: 22 }}
                title={added ? 'In this list — click to remove' : 'Add to this list'}
              >
                {added ? <CheckIcon size={14} /> : <PlusIcon size={14} />}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
