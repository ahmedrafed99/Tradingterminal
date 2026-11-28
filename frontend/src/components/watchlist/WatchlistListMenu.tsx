import { useMemo, useRef, useState } from 'react';
import { useStore } from '../../store/useStore';
import { selectActiveWatchlist, selectRecentWatchlists } from '../../store/slices/watchlistsSlice';
import { SECTION_LABEL, SELECTED_TEXT } from '../../constants/styles';
import { CheckIcon } from '../icons/CheckIcon';
import { useClickOutside } from '../../hooks/useClickOutside';
import { formatKeyCombo, getEffectiveShortcuts } from '../../constants/shortcuts';
import { Button } from '../shared/Button';
import { Dropdown } from '../shared/Dropdown';
import { MenuItem } from '../shared/MenuItem';
import { ChevronDown } from '../icons/ChevronDown';
import { CopyIcon } from '../icons/CopyIcon';
import { PencilIcon } from '../icons/PencilIcon';
import { XIcon } from '../icons/XIcon';
import { TrashIcon } from '../icons/TrashIcon';
import { PlusIcon } from '../icons/PlusIcon';
import { DownloadIcon } from '../icons/DownloadIcon';
import { FolderIcon } from '../icons/FolderIcon';
import type { WatchlistDialog } from './watchlistDialogTypes';

const Divider = () => <div className="border-t border-(--color-border) my-1" />;

/** How many lists the menu offers for quick switching before "Show all lists…". */
const QUICK_LIST_COUNT = 4;

/** Watchlist header title: the active list's name, opening the list menu (copy, rename, new, import, open…). */
export function WatchlistListMenu({ onDialog }: { onDialog: (d: WatchlistDialog) => void }) {
  const active = useStore(selectActiveWatchlist);
  const lists = useStore((s) => s.watchlists);
  const recentIds = useStore((s) => s.recentWatchlistIds);
  const setActive = useStore((s) => s.setActiveWatchlist);
  const listCount = lists.length;
  const quickLists = useMemo(
    () => selectRecentWatchlists({ watchlists: lists, activeWatchlistId: active.id, recentWatchlistIds: recentIds }, QUICK_LIST_COUNT),
    [lists, active.id, recentIds],
  );
  const customShortcuts = useStore((s) => s.customShortcuts);
  const openCombo = getEffectiveShortcuts(customShortcuts)['watchlist.open']?.[0];

  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, open, () => setOpen(false));

  const pick = (d: WatchlistDialog) => { setOpen(false); onDialog(d); };

  return (
    <div ref={ref} className="relative flex-1 min-w-0">
      <Button
        variant="ghost"
        onClick={() => setOpen((o) => !o)}
        title="Watchlist menu"
        className="max-w-full"
        style={{ border: 'none', padding: '4px 6px', gap: 6, marginLeft: -6, color: 'var(--color-text)', background: open ? 'var(--color-border)' : undefined }}
      >
        <span className="text-sm font-semibold truncate">{active.name}</span>
        <ChevronDown size={11} />
      </Button>

      {open && (
        <Dropdown offset={6} minWidth={240} className="rounded-xl animate-dropdown-in" style={{ padding: '6px 0' }}>
          <MenuItem icon={<CopyIcon />} onClick={() => pick({ kind: 'copy', id: active.id })}>Make a copy…</MenuItem>
          <MenuItem icon={<PencilIcon />} onClick={() => pick({ kind: 'rename', id: active.id })}>Rename…</MenuItem>
          <MenuItem icon={<XIcon />} disabled={active.symbols.length === 0} onClick={() => pick({ kind: 'clear', id: active.id })}>Clear list</MenuItem>
          <MenuItem icon={<TrashIcon />} danger disabled={listCount <= 1} onClick={() => pick({ kind: 'delete', id: active.id })}>Delete list</MenuItem>
          <Divider />
          <MenuItem icon={<PlusIcon />} onClick={() => pick({ kind: 'new' })}>Create new list…</MenuItem>
          <MenuItem icon={<DownloadIcon />} onClick={() => pick({ kind: 'import' })}>Import list…</MenuItem>
          <Divider />
          {listCount > 1 && (
            <>
              <div className={SECTION_LABEL} style={{ padding: '6px 16px 4px', fontSize: 11 }}>Recently used</div>
              {quickLists.map((w) => (
                <MenuItem
                  key={w.id}
                  icon={w.id === active.id ? <CheckIcon className={SELECTED_TEXT} /> : <span />}
                  hint={w.symbols.length}
                  onClick={() => { setActive(w.id); setOpen(false); }}
                >
                  <span className={`block truncate ${w.id === active.id ? SELECTED_TEXT : ''}`} style={{ maxWidth: 220 }}>{w.name}</span>
                </MenuItem>
              ))}
            </>
          )}
          <MenuItem icon={<FolderIcon />} onClick={() => pick({ kind: 'open' })} hint={openCombo ? formatKeyCombo(openCombo) : undefined}>
            {listCount > QUICK_LIST_COUNT ? `Show all lists (${listCount})…` : 'Open list…'}
          </MenuItem>
        </Dropdown>
      )}
    </div>
  );
}
