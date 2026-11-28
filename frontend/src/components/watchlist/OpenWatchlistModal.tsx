import { useMemo, useState } from 'react';
import { useStore } from '../../store/useStore';
import { SECTION_LABEL, SELECTED_TEXT } from '../../constants/styles';
import { SearchInput } from '../shared/SearchInput';
import { Modal } from '../shared/Modal';
import { Button } from '../shared/Button';
import { DIALOG_PANEL_CLASS } from '../shared/NameModal';
import { PencilIcon } from '../icons/PencilIcon';
import { TrashIcon } from '../icons/TrashIcon';

const ICON_BTN = 'flex items-center justify-center rounded-md text-(--color-text) hover:text-(--color-text-bright) hover:bg-(--color-border) transition-colors opacity-0 group-hover:opacity-100';
const ICON_BTN_STYLE: React.CSSProperties = { width: 28, height: 28, padding: 0, border: 'none' };

interface Props {
  onRename: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

/** Every watchlist with its symbol count: search, open, rename, delete. Lists shared with me below. */
export function OpenWatchlistModal({ onRename, onDelete, onClose }: Props) {
  const lists = useStore((s) => s.watchlists);
  const followed = useStore((s) => s.followedWatchlists);
  const viewedFollowedId = useStore((s) => s.viewedFollowedId);
  const activeId = useStore((s) => (s.viewedFollowedId ? null : s.activeWatchlistId));
  const setActive = useStore((s) => s.setActiveWatchlist);
  const viewFollowed = useStore((s) => s.viewFollowedWatchlist);
  const setPanelOpen = useStore((s) => s.setWatchlistOpen);
  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();
  const rows = useMemo(() => lists.filter((w) => !q || w.name.toLowerCase().includes(q)), [lists, q]);
  const followedRows = useMemo(() => followed.filter((w) => !q || w.name.toLowerCase().includes(q)), [followed, q]);

  function open(id: string, isFollowed: boolean) {
    if (isFollowed) viewFollowed(id);
    else setActive(id);
    setPanelOpen(true);
    onClose();
  }

  return (
    <Modal onClose={onClose} title="Watchlists" className={`${DIALOG_PANEL_CLASS} w-[520px] max-h-[75vh]`} headerStyle={{ padding: '12px 20px' }}>
      <div style={{ padding: '12px 20px 8px' }}>
        <SearchInput autoFocus value={query} onChange={setQuery} placeholder="Search lists..." />
      </div>
      <div className="flex justify-between" style={{ padding: '8px 22px 4px' }}>
        <span className={SECTION_LABEL} style={{ fontSize: 11 }}>My lists</span>
        <span className={SECTION_LABEL} style={{ fontSize: 11, marginRight: 70 }}>Symbols</span>
      </div>
      <div className="overflow-y-auto scrollbar-thin" style={{ padding: '0 12px 12px' }}>
        {rows.length === 0 && followedRows.length === 0 && (
          <div className="text-center text-(--color-text-muted)" style={{ padding: '24px 0', fontSize: 13 }}>No lists</div>
        )}
        {rows.map((w) => (
          <div
            key={w.id}
            onClick={() => open(w.id, false)}
            className={`group flex items-center rounded-lg cursor-pointer transition-colors ${w.id === activeId ? 'bg-(--color-hover-row)' : 'hover:bg-(--color-hover-soft)/50'}`}
            style={{ padding: '6px 8px 6px 10px', gap: 10 }}
          >
            <span className={`flex-1 min-w-0 truncate font-medium ${w.id === activeId ? SELECTED_TEXT : 'text-(--color-text)'}`} style={{ fontSize: 13 }}>
              {w.name}
            </span>
            <span className="text-(--color-text-muted) tabular-nums shrink-0" style={{ fontSize: 13 }}>{w.symbols.length}</span>
            <div className="flex items-center shrink-0" style={{ gap: 2 }} onClick={(e) => e.stopPropagation()}>
              <Button variant="ghost" className={ICON_BTN} style={ICON_BTN_STYLE} title="Rename" onClick={() => onRename(w.id)}>
                <PencilIcon size={15} />
              </Button>
              <Button
                variant="ghost"
                className={`${ICON_BTN} hover:text-(--color-error)`}
                style={ICON_BTN_STYLE}
                title={lists.length <= 1 ? 'The last list can’t be deleted' : 'Delete'}
                disabled={lists.length <= 1}
                onClick={() => onDelete(w.id)}
              >
                <TrashIcon size={15} />
              </Button>
            </div>
          </div>
        ))}

        {followedRows.length > 0 && (
          <div className={SECTION_LABEL} style={{ fontSize: 11, padding: '14px 10px 4px' }}>Shared with me</div>
        )}
        {followedRows.map((w) => {
          const on = w.id === viewedFollowedId;
          return (
            <div
              key={w.id}
              onClick={on ? undefined : () => open(w.id, true)}
              className={`flex items-center rounded-lg transition-colors ${on ? 'bg-(--color-hover-row) cursor-default' : 'cursor-pointer hover:bg-(--color-hover-soft)/50'}`}
              style={{ padding: '6px 8px 6px 10px', gap: 10 }}
            >
              <span className="flex-1 min-w-0">
                <span className={`block truncate font-medium ${on ? SELECTED_TEXT : 'text-(--color-text)'}`} style={{ fontSize: 13 }}>{w.name}</span>
                <span className="block truncate text-[11px] text-(--color-text-muted)">from {w.ownerEmail}</span>
              </span>
              <span className="text-(--color-text-muted) tabular-nums shrink-0" style={{ fontSize: 13, marginRight: 60 }}>{w.symbols.length}</span>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
