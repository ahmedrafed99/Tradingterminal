import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from '../../store/useStore';
import { selectShownWatchlist } from '../../store/slices/watchlistsSlice';
import { followAnalysisId, instrumentKeyOf } from '../../analyses/analysisScope';
import { getEffectiveShortcuts, matchesShortcut } from '../../constants/shortcuts';
import { isTyping } from '../../utils/dom';
import { WatchlistListMenu } from './WatchlistListMenu';
import { WatchlistDialogs } from './WatchlistDialogs';
import type { WatchlistDialog } from './watchlistDialogTypes';
import { selectActiveContract } from '../../store/chartSelectors';
import type { WatchlistGroupBy, WatchlistSettings } from '../../store/slices/layoutSlice';
import { useWatchlistQuotes, type WatchlistQuote } from '../../hooks/useWatchlistQuotes';
import type { Contract } from '../../services/marketDataService';
import { InstrumentLogo } from '../shared/InstrumentLogo';
import { Button } from '../shared/Button';
import { ChevronRight } from '../icons/ChevronRight';
import { PlusIcon } from '../icons/PlusIcon';
import { TrashIcon } from '../icons/TrashIcon';
import { SidePanelShell } from '../side-panel/SidePanelShell';
import { InstrumentSearchModal } from '../InstrumentSearchModal';
import { WatchlistSettingsMenu } from './WatchlistSettingsMenu';
import { SELECTED_TEXT, OPTION_SELECTED_BG, OPTION_HOVER } from '../../constants/styles';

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
  /** Missing on a list someone shares with me (it can't be changed). */
  onRemove?: () => void;
}) {
  const precision = contract.pricePrecision ?? 2;
  const last = quote?.last ?? null;
  const prev = quote?.prevClose ?? null;
  const change = last !== null && prev !== null ? last - prev : null;
  const changePct = change !== null && prev ? (change / prev) * 100 : null;
  const tone = change === null || change === 0
    ? 'text-(--color-text-muted)'
    : change > 0 ? 'text-(--color-buy)' : 'text-(--color-sell)';

  const cells: React.ReactNode[] = [
    <div key="symbol" className="flex items-center gap-2 min-w-0">
      {settings.showLogo && <InstrumentLogo contract={contract} size={18} />}
      <span className={`text-xs font-medium truncate ${active ? SELECTED_TEXT : 'text-(--color-text)'}`} title={`${contract.name} · ${contract.exchangeLabel ?? ''}`}>
        {settings.symbolDisplay === 'name' ? (contract.description || contract.name) : contract.name}
      </span>
    </div>,
  ];
  if (settings.columns.last) {
    cells.push(<span key="last" className="text-xs text-(--color-text) text-right tabular-nums">{last !== null ? formatPrice(last, precision) : '—'}</span>);
  }
  if (settings.columns.change) {
    cells.push(<span key="change" className={`text-xs text-right tabular-nums ${tone}`}>{change !== null ? signed(change, precision) : '—'}</span>);
  }
  if (settings.columns.changePct) {
    cells.push(<span key="changePct" className={`text-xs text-right tabular-nums ${tone}`}>{changePct !== null ? `${signed(changePct, 2)}%` : '—'}</span>);
  }

  // Remove button: on hover it covers the whole last cell (row bg, so the value underneath is hidden)
  const lastIndex = cells.length - 1;
  if (onRemove) cells[lastIndex] = (
    // grid, not a plain block: the value would otherwise sit on a taller text line, lower than its neighbours
    <div key="last-cell" className="relative grid min-w-0">
      {cells[lastIndex]}
      <Button
        variant="ghost"
        tone="danger"
        onClick={(e) => { e.stopPropagation(); onRemove(); }}
        title="Remove from watchlist"
        data-tip-icon
        className="absolute justify-end! opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto"
        // Inline background (same as the hovered row) so the value underneath is fully hidden
        style={{ top: -7, bottom: -7, right: -12, left: lastIndex === 0 ? 'auto' : -4, padding: '0 12px', border: 'none', borderRadius: 0, background: active ? 'var(--color-hover-row)' : 'var(--color-hover-soft)' }}
      >
        <TrashIcon size={16} />
      </Button>
    </div>
  );

  return (
    <div
      onClick={onSelect}
      className={`group relative grid items-center cursor-pointer transition-colors ${active ? OPTION_SELECTED_BG : OPTION_HOVER}`}
      style={{ gridTemplateColumns: gridTemplate(settings.columns), padding: '7px 12px', columnGap: 8 }}
    >
      {cells}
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
  // Followed list being viewed (someone else's, view only), else my active list
  const followed = useStore((s) => selectShownWatchlist(s).followed);
  const watchlist = useStore((s) => selectShownWatchlist(s).list.symbols);
  const toggleWatchlist = useStore((s) => s.toggleWatchlist);
  const activeContractId = useStore((s) => selectActiveContract(s)?.id);
  const customShortcuts = useStore((s) => s.customShortcuts);

  const settings = useStore((s) => s.watchlistSettings);

  const [adding, setAdding] = useState(false);
  const [dialog, setDialog] = useState<WatchlistDialog | null>(null);
  const quotes = useWatchlistQuotes(open ? watchlist : []);

  // Shift+W (rebindable): list of all watchlists, also when the panel is closed
  useEffect(() => {
    const combos = getEffectiveShortcuts(customShortcuts)['watchlist.open'];
    function onKey(e: KeyboardEvent) {
      if (!isTyping(e.target) && matchesShortcut(e, combos)) {
        e.preventDefault();
        setDialog({ kind: 'open' });
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [customShortcuts]);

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
    s.setChartContract(s.selectedChart, c);
    // A followed list with drawings: show the owner's (view-only) drawings on that chart
    if (followed?.includeDrawings) {
      const id = followAnalysisId(followed.id, instrumentKeyOf(String(c.id)));
      if (s.sharedAnalyses.some((a) => a.id === id)) s.setChartAnalysis(s.selectedChart, id);
    }
  }, [followed]);

  const dialogs = dialog ? <WatchlistDialogs dialog={dialog} onChange={setDialog} /> : null;
  if (!open) return dialogs;

  return (
    <SidePanelShell>
      {dialogs}
      {/* Header */}
      <div className="flex items-center" style={{ padding: '10px 12px', gap: 4 }}>
        <WatchlistListMenu onDialog={setDialog} />
        {!followed && (
          <Button variant="ghost" onClick={() => setAdding((a) => !a)} data-ignore-click-outside title="Add symbol" style={{ padding: 6, border: 'none' }}>
            <PlusIcon />
          </Button>
        )}
        <WatchlistSettingsMenu />
        <Button variant="ghost" onClick={() => setOpen(false)} title="Collapse watchlist" style={{ padding: 6, border: 'none' }}>
          <ChevronRight size={12} />
        </Button>
      </div>

      {adding && !followed && (
        <InstrumentSearchModal
          onClose={() => setAdding(false)}
          // Picking adds to this list; stays open so several symbols can be added in a row
          onSelect={(c) => { if (!watchlist.some((w) => w.id === c.id)) toggleWatchlist(c); }}
          isActive={(c) => watchlist.some((w) => w.id === c.id)}
          hideWatchlistTab
        />
      )}
      {followed && (
        <div className="text-[11px] text-(--color-text-muted) truncate" style={{ padding: '0 12px 8px' }} title={`Shared by ${followed.ownerEmail}`}>
          From {followed.ownerEmail}{followed.includeDrawings ? ' · with their drawings' : ''} · view only
        </div>
      )}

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
            This list is empty.
            <br />
            {followed ? 'Symbols appear here when its owner adds them.' : 'Use + to add a symbol, or star one in the symbol search.'}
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
                  onRemove={followed ? undefined : () => toggleWatchlist(c)}
                />
              ))}
            </div>
          ))
        )}
      </div>
    </SidePanelShell>
  );
}
