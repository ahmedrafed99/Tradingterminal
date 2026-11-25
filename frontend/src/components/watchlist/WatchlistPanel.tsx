import { useCallback, useMemo, useState } from 'react';
import { useStore } from '../../store/useStore';
import {
  WATCHLIST_MAX_WIDTH, WATCHLIST_MIN_WIDTH,
  type WatchlistGroupBy, type WatchlistSettings,
} from '../../store/slices/layoutSlice';
import { useWatchlistQuotes, type WatchlistQuote } from '../../hooks/useWatchlistQuotes';
import type { Contract } from '../../services/marketDataService';
import { coinLogoUrl } from '../../constants/viewOnly';
import { SymbolLogo } from '../shared/SymbolLogo';
import { Button } from '../shared/Button';
import { ChevronRight } from '../icons/ChevronRight';
import { WatchlistIcon } from '../icons/WatchlistIcon';
import { PlusIcon } from '../icons/PlusIcon';
import { XIcon } from '../icons/XIcon';
import { WatchlistAddSearch } from './WatchlistAddSearch';
import { WatchlistSettingsMenu } from './WatchlistSettingsMenu';

const RAIL_WIDTH = 44;
const COLUMN_DEFS: Array<{ id: keyof WatchlistSettings['columns']; label: string; width: string }> = [
  { id: 'last', label: 'Last', width: 'minmax(0, 1fr)' },
  { id: 'change', label: 'Chg', width: 'minmax(0, 1fr)' },
  { id: 'changePct', label: 'Chg%', width: 'minmax(0, 0.9fr)' },
];

/** Grid template for the symbol column plus whichever data columns are switched on. */
function gridTemplate(columns: WatchlistSettings['columns']): string {
  return ['minmax(0, 1.5fr)', ...COLUMN_DEFS.filter((c) => columns[c.id]).map((c) => c.width)].join(' ');
}

/** Section a contract belongs to for the chosen grouping (null = no sections). */
function groupLabel(c: Contract, groupBy: WatchlistGroupBy): string | null {
  if (groupBy === 'exchange') return c.exchangeLabel ?? 'Other';
  if (groupBy === 'market') return c.market === 'spot' ? 'Spot' : c.market === 'perpetual' ? 'Perpetual' : 'Other';
  return null;
}

function formatPrice(value: number, precision: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision });
}

function signed(value: number, precision: number): string {
  return `${value > 0 ? '+' : ''}${formatPrice(value, precision)}`;
}

function WatchlistRow({ contract, quote, settings, active, onSelect, onRemove }: {
  contract: Contract;
  quote: WatchlistQuote | undefined;
  settings: WatchlistSettings;
  active: boolean;
  onSelect: () => void;
  onRemove: () => void;
}) {
  const precision = contract.pricePrecision ?? 2;
  const last = quote?.last ?? null;
  const prev = quote?.prevClose ?? null;
  const change = last !== null && prev !== null ? last - prev : null;
  const changePct = change !== null && prev ? (change / prev) * 100 : null;
  const tone = change === null || change === 0
    ? 'text-(--color-text-muted)'
    : change > 0 ? 'text-(--color-buy)' : 'text-(--color-sell)';

  return (
    <div
      onClick={onSelect}
      className={`group relative grid items-center cursor-pointer hover:bg-(--color-hover-row) transition-colors ${active ? 'bg-(--color-hover-row)' : ''}`}
      style={{ gridTemplateColumns: gridTemplate(settings.columns), padding: '7px 12px', columnGap: 8 }}
    >
      <div className="flex items-center gap-2 min-w-0">
        {settings.showLogo && <SymbolLogo src={coinLogoUrl(contract.base)} label={contract.base ?? contract.name} size={18} />}
        <span className="text-xs font-medium text-(--color-text) truncate" title={`${contract.name} · ${contract.exchangeLabel ?? ''}`}>
          {settings.symbolDisplay === 'name' ? (contract.description || contract.name) : contract.name}
        </span>
      </div>
      {settings.columns.last && (
        <span className="text-xs text-(--color-text) text-right tabular-nums">{last !== null ? formatPrice(last, precision) : '—'}</span>
      )}
      {settings.columns.change && (
        <span className={`text-xs text-right tabular-nums ${tone}`}>{change !== null ? signed(change, precision) : '—'}</span>
      )}
      {settings.columns.changePct && (
        <span className={`text-xs text-right tabular-nums ${tone}`}>{changePct !== null ? `${signed(changePct, 2)}%` : '—'}</span>
      )}
      {/* Remove — appears on hover, over the Chg% column */}
      <Button
        variant="ghost"
        onClick={(e) => { e.stopPropagation(); onRemove(); }}
        title="Remove from watchlist"
        className="absolute right-1 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 bg-(--color-surface)"
        style={{ padding: 4, border: 'none' }}
      >
        <XIcon size={9} />
      </Button>
    </div>
  );
}

/**
 * TradingView-style watchlist side panel (right edge). Collapses to a thin rail; width is draggable.
 * Lists starred view-only instruments with live last price and change vs. the previous daily close.
 */
export function WatchlistPanel() {
  const open = useStore((s) => s.watchlistOpen);
  const setOpen = useStore((s) => s.setWatchlistOpen);
  const width = useStore((s) => s.watchlistWidth);
  const setWidth = useStore((s) => s.setWatchlistWidth);
  const watchlist = useStore((s) => s.watchlist);
  const toggleWatchlist = useStore((s) => s.toggleWatchlist);
  const activeContractId = useStore((s) => (s.selectedChart === 'left' ? s.contract : s.secondContract)?.id);

  const settings = useStore((s) => s.watchlistSettings);

  const [adding, setAdding] = useState(false);
  const quotes = useWatchlistQuotes(open ? watchlist : []);

  // Rows grouped into sections (a single unlabeled section when grouping is off), in first-seen order.
  const sections = useMemo(() => {
    const bySection = new Map<string | null, Contract[]>();
    for (const c of watchlist) {
      const key = groupLabel(c, settings.groupBy);
      bySection.set(key, [...(bySection.get(key) ?? []), c]);
    }
    return [...bySection].map(([label, items]) => ({ label, items }));
  }, [watchlist, settings.groupBy]);

  const openOnChart = useCallback((c: Contract) => {
    const s = useStore.getState();
    (s.selectedChart === 'left' ? s.setContract : s.setSecondContract)(c);
  }, []);

  // Drag the left edge to resize (the panel hugs the right edge of the window).
  const startResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const onMove = (ev: MouseEvent) => setWidth(window.innerWidth - RAIL_WIDTH - ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.userSelect = '';
    };
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [setWidth]);

  // Static rail on the far right — always visible; its buttons toggle the panels to its left.
  const rail = (
    <aside
      className="flex-shrink-0 flex flex-col items-center bg-(--color-panel) border-l border-(--color-border)"
      style={{ width: RAIL_WIDTH, paddingTop: 8 }}
    >
      <Button
        variant="ghost"
        onClick={() => setOpen(!open)}
        title="Watchlist"
        className={open ? 'bg-(--color-hover-row) text-(--color-text)' : ''}
        style={{ padding: 8, border: 'none' }}
      >
        <WatchlistIcon />
      </Button>
    </aside>
  );

  if (!open) return rail;

  return (
    <>
    <aside
      className="relative flex-shrink-0 flex flex-col min-h-0 bg-(--color-panel) border-l border-(--color-border)"
      style={{ width: Math.max(WATCHLIST_MIN_WIDTH, Math.min(WATCHLIST_MAX_WIDTH, width)) }}
    >
      <div
        onMouseDown={startResize}
        className="absolute left-0 top-0 bottom-0 z-10 cursor-col-resize hover:bg-(--color-text-dim)/40 transition-colors"
        style={{ width: 4, marginLeft: -2 }}
      />

      {/* Header */}
      <div className="flex items-center" style={{ padding: '10px 12px', gap: 4 }}>
        <span className="text-sm font-semibold text-(--color-text) flex-1">Watchlist</span>
        <Button variant="ghost" onClick={() => setAdding((a) => !a)} title="Add symbol" style={{ padding: 6, border: 'none' }}>
          <PlusIcon />
        </Button>
        <WatchlistSettingsMenu />
        <Button variant="ghost" onClick={() => setOpen(false)} title="Collapse watchlist" style={{ padding: 6, border: 'none' }}>
          <ChevronRight size={12} />
        </Button>
      </div>

      {adding && <WatchlistAddSearch onClose={() => setAdding(false)} />}

      {/* Column headings */}
      <div
        className="grid text-xs text-(--color-text-muted) border-y border-(--color-border)"
        style={{ gridTemplateColumns: gridTemplate(settings.columns), padding: '5px 12px', columnGap: 8 }}
      >
        <span>Symbol</span>
        {COLUMN_DEFS.filter((c) => settings.columns[c.id]).map((c) => (
          <span key={c.id} className="text-right">{c.label}</span>
        ))}
      </div>

      {/* Rows */}
      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin">
        {watchlist.length === 0 ? (
          <div className="text-xs text-(--color-text-muted) text-center" style={{ padding: '24px 16px', lineHeight: 1.5 }}>
            Your watchlist is empty.
            <br />
            Use + to add a symbol, or star one in the symbol search.
          </div>
        ) : (
          sections.map((section) => (
            <div key={section.label ?? 'all'}>
              {section.label && (
                <div
                  className="text-(--color-text-muted)"
                  style={{ fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', padding: '10px 12px 4px' }}
                >
                  {section.label}
                </div>
              )}
              {section.items.map((c) => (
                <WatchlistRow
                  key={c.id}
                  contract={c}
                  quote={quotes[c.id]}
                  settings={settings}
                  active={c.id === activeContractId}
                  onSelect={() => openOnChart(c)}
                  onRemove={() => toggleWatchlist(c)}
                />
              ))}
            </div>
          ))
        )}
      </div>
    </aside>
    {rail}
    </>
  );
}
