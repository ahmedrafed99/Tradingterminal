import { useState } from 'react';
import type { Contract } from '../services/marketDataService';
import { useStore } from '../store/useStore';
import { selectActiveContract } from '../store/chartSelectors';
import { InstrumentSearchModal } from './InstrumentSearchModal';

/** Chart header symbol button; opens the Symbol search dialog to switch the chart's instrument. */
export function InstrumentSelectorPopover() {
  const contract = useStore(selectActiveContract);
  const [open, setOpen] = useState(false);

  function handleSelect(c: Contract) {
    const s = useStore.getState();
    s.setChartContract(s.selectedChart, c);
    setOpen(false);
  }

  return (
    <div className="relative" style={{ marginLeft: '8px' }}>
      {/* Trigger button */}
      <button
        onClick={() => setOpen((o) => !o)}
        data-ignore-click-outside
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

      {open && (
        <InstrumentSearchModal
          onClose={() => setOpen(false)}
          onSelect={handleSelect}
          isActive={(c) => contract?.id === c.id}
        />
      )}
    </div>
  );
}
