import { useState, useEffect, useRef } from 'react';
import type { Contract } from '../services/marketDataService';
import { useStore } from '../store/useStore';
import { selectActiveContract } from '../store/chartSelectors';
import { useInstrumentSearch } from '../hooks/useInstrumentSearch';
import { useClickOutside } from '../hooks/useClickOutside';
import { SHADOW, Z } from '../constants/layout';
import { OPTION_SELECTED_BG, OPTION_HOVER } from '../constants/styles';

function StarIcon({ filled }: { filled: boolean }) {
  return filled ? (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" className="text-yellow-400">
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
    </svg>
  ) : (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-(--color-text-muted)">
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
    </svg>
  );
}

export function InstrumentSelector({ fixed }: { fixed?: boolean }) {
  const contract = useStore((s) => (fixed ? s.orderContract : selectActiveContract(s)));

  function setContract(c: Contract) {
    const s = useStore.getState();
    if (fixed) s.setOrderContract(c);
    else s.setChartContract(s.selectedChart, c);
  }
  /** Order panel linked to a chart: picking here also changes that chart. */
  function setLinkedChartContract(c: Contract) {
    const s = useStore.getState();
    if (fixed && s.orderLinkedToChart != null) s.setChartContract(s.orderLinkedToChart, c);
  }

  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const isBlacklisted = useStore((s) => s.isBlacklisted);

  const {
    query, setQuery, searching, results,
    showingSearch, displayList,
    isBookmarked, toggleBookmark,
  } = useInstrumentSearch();

  useClickOutside(containerRef, true, () => setOpen(false));

  function handleSelect(c: Contract) {
    setContract(c);
    setLinkedChartContract(c);
    setQuery('');
    setOpen(false);
  }

  // Compute dropdown position to align with the correct parent edge
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({});
  useEffect(() => {
    if (open && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      if (fixed) {
        const wrapper = containerRef.current.parentElement;
        if (wrapper) {
          const wrapperRect = wrapper.getBoundingClientRect();
          setDropdownStyle({
            left: `${wrapperRect.left - rect.left}px`,
            width: `${wrapperRect.width}px`,
          });
        }
      } else {
        const toolbar = containerRef.current.closest('.flex');
        const toolbarLeft = toolbar ? toolbar.getBoundingClientRect().left : 0;
        setDropdownStyle({ left: `${toolbarLeft - rect.left}px`, width: '256px' });
      }
    }
  }, [open, fixed]);

  return (
    <div ref={containerRef} className="relative hover:bg-(--color-hover-soft)/50 rounded transition-colors" style={fixed ? undefined : { marginLeft: '8px' }}>
      <input
        type="text"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder={contract ? contract.name : 'Search instrument...'}
        className="bg-transparent border-none px-1 py-1.5 text-xs text-white w-full
                   focus:outline-none placeholder-(--color-text-muted) text-center cursor-pointer"
      />

      {open && (
        <div
          className="absolute top-full mt-1 bg-(--color-panel) border border-(--color-border) rounded-lg shadow-lg overflow-y-auto py-2 animate-dropdown-in scrollbar-thin"
          style={{
            zIndex: Z.DROPDOWN,
            boxShadow: SHADOW.XL,
            maxHeight: 240,
            overflowX: 'hidden',
            scrollbarWidth: 'thin',
            scrollbarColor: 'var(--color-border) transparent',
            ...dropdownStyle,
          }}
        >
          {searching && results.length === 0 && (
            <div className="px-3 py-2 text-xs text-(--color-text-muted) text-center">Searching...</div>
          )}
          {showingSearch && !searching && results.length === 0 && (
            <div className="px-3 py-2 text-xs text-(--color-text-muted) text-center">No results</div>
          )}

          {displayList.map((c) => {
            const active = contract?.id === c.id;
            const bookmarked = isBookmarked(c);
            const sym = c.name.replace(/[A-Z]\d+$/i, '');
            const blocked = isBlacklisted(sym);
            return (
              <div
                key={c.id}
                className={`flex items-center transition-colors rounded-md mx-1.5 cursor-pointer ${
                  active ? OPTION_SELECTED_BG : OPTION_HOVER
                }`}
                style={{ padding: '7px 10px' }}
                onClick={() => handleSelect(c)}
              >
                <div className="flex-1 text-center">
                  <div className={`text-xs font-medium ${active ? 'text-(--color-warning)' : 'text-(--color-text)'}`}>
                    {c.name}
                    {blocked && (
                      <span
                        title="Blocked"
                        className="text-(--color-warning)"
                        style={{ marginLeft: 4, fontSize: 10, opacity: 0.7 }}
                      >
                        ⊘
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-(--color-text-muted) truncate">{c.description}</div>
                </div>
                <button
                  onClick={(e) => toggleBookmark(c, e)}
                  className="ml-2 p-0.5 hover:opacity-80 transition-opacity"
                >
                  <StarIcon filled={bookmarked} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
