import { useState } from 'react';
import { useStore } from '../../store/useStore';
import { INPUT_SURFACE, SECTION_LABEL, optionState } from '../../constants/styles';
import type { Contract } from '../../services/marketDataService';
import { MAX_QUICK_SIZES, cleanQuickSizes, defaultQuickSizes, quickSizesKey } from '../../utils/quickSizes';
import { AddRowButton } from '../shared/AddRowButton';
import { Button } from '../shared/Button';
import { PencilIcon } from '../icons/PencilIcon';
import { TrashIcon } from '../icons/TrashIcon';

interface Props {
  contract: Contract | null;
  /** The values are amounts of money, not quantities. */
  byAmount: boolean;
  /** Unit shown in the editor, e.g. "USD" or "BTC". */
  unit: string;
  value: number;
  onPick: (value: number) => void;
}

/** Quick-pick size buttons with a pencil to edit them. Give it a `key` per list so the editor closes on a switch. */
export function QuickSizes({ contract, byAmount, unit, value, onPick }: Props) {
  const listKey = quickSizesKey(contract, byAmount);
  const saved = useStore((s) => s.quickSizes[listKey]);
  const setQuickSizes = useStore((s) => s.setQuickSizes);
  const [draft, setDraft] = useState<string[] | null>(null);
  const defaults = defaultQuickSizes(contract, byAmount);
  const sizes = saved ?? defaults;

  const save = () => {
    const list = cleanQuickSizes(draft ?? [], contract, byAmount);
    // An empty list, or the default one, means "no preference"
    setQuickSizes(listKey, list.length === 0 || list.join() === defaults.join() ? null : list);
    setDraft(null);
  };

  if (draft) {
    return (
      <form
        className="mt-2 rounded-lg border border-(--color-border)"
        style={{ padding: 8 }}
        onSubmit={(e) => { e.preventDefault(); save(); }}
        onKeyDown={(e) => { if (e.key === 'Escape') setDraft(null); }}
      >
        <div className={`${SECTION_LABEL} text-center`}>Quick sizes · {unit}</div>
        {draft.map((text, i) => (
          <div key={i} className="flex items-center gap-1.5 mt-1.5">
            <input
              type="text"
              inputMode="decimal"
              autoFocus={i === 0 || text === ''}
              aria-label={`Quick size ${i + 1}`}
              value={text}
              onChange={(e) => setDraft(draft.map((v, j) => (j === i ? e.target.value : v)))}
              className={`${INPUT_SURFACE} min-w-0 text-center`}
              style={{ height: 28 }}
            />
            <Button
              type="button"
              tone="danger"
              title="Remove"
              aria-label="Remove"
              className="shrink-0 !p-0"
              style={{ width: 28, height: 28, border: 'none' }}
              onClick={() => setDraft(draft.filter((_, j) => j !== i))}
            >
              <TrashIcon size={18} />
            </Button>
          </div>
        ))}
        {draft.length < MAX_QUICK_SIZES && <AddRowButton label="Add size" onClick={() => setDraft([...draft, ''])} />}
        <div className="flex gap-1.5 mt-2">
          <Button type="button" variant="secondary" className="flex-1 !px-0" onClick={() => setDraft(defaults.map(String))}>Reset</Button>
          <Button type="button" variant="secondary" className="flex-1 !px-0" onClick={() => setDraft(null)}>Cancel</Button>
          <Button type="submit" variant="filled" className="flex-1 !px-0">Save</Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex items-center gap-1 mt-2">
      {/* Long values (0.0001) wrap to a second row; the 1px gap + shadow draws the dividers both ways */}
      <div className="flex flex-1 flex-wrap gap-px min-w-0 rounded-lg border border-(--color-border) overflow-hidden">
        {sizes.map((n) => {
          const selected = value === n;
          return (
            <Button
              key={n}
              className={`flex-auto !rounded-none shadow-[0_0_0_1px_var(--color-border)] ${optionState(selected)}${selected ? ' cursor-default' : ''}`}
              style={{ height: 28, border: 'none', padding: '0 4px', fontSize: 12 }}
              onClick={selected ? undefined : () => onPick(n)}
            >
              {n}
            </Button>
          );
        })}
      </div>
      <Button
        title="Edit quick sizes"
        aria-label="Edit quick sizes"
        className="shrink-0 !p-0"
        style={{ width: 24, height: 28, border: 'none' }}
        onClick={() => setDraft(sizes.map(String))}
      >
        <PencilIcon size={13} />
      </Button>
    </div>
  );
}
