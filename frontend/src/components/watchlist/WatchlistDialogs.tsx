import { useStore } from '../../store/useStore';
import { NameModal } from '../shared/NameModal';
import { ConfirmModal } from '../shared/ConfirmModal';
import { OpenWatchlistModal } from './OpenWatchlistModal';
import { WatchlistImportModal } from './WatchlistImportModal';
import type { WatchlistDialog } from './watchlistDialogTypes';

const DEFAULT_NEW_LIST_NAME = 'Untitled list';

interface Props {
  dialog: WatchlistDialog;
  onChange: (d: WatchlistDialog | null) => void;
}

/** Renders whichever watchlist dialog is open (name prompts, confirmations, import, open list). */
export function WatchlistDialogs({ dialog, onChange }: Props) {
  const lists = useStore((s) => s.watchlists);
  const createWatchlist = useStore((s) => s.createWatchlist);
  const copyWatchlist = useStore((s) => s.copyWatchlist);
  const renameWatchlist = useStore((s) => s.renameWatchlist);
  const clearWatchlist = useStore((s) => s.clearWatchlist);
  const deleteWatchlist = useStore((s) => s.deleteWatchlist);
  const close = () => onChange(null);

  switch (dialog.kind) {
    case 'new':
      return <NameModal title="Create new list" confirmLabel="Create" placeholder="List name" initialName={DEFAULT_NEW_LIST_NAME} onSubmit={(n) => createWatchlist(n)} onClose={close} />;
    case 'import':
      return <WatchlistImportModal onClose={close} />;
    case 'open':
      return (
        <OpenWatchlistModal
          onRename={(id) => onChange({ kind: 'rename', id })}
          onDelete={(id) => onChange({ kind: 'delete', id })}
          onClose={close}
        />
      );
  }

  const list = lists.find((w) => w.id === dialog.id);
  if (!list) return null;

  switch (dialog.kind) {
    case 'copy':
      return <NameModal title="Make a copy" confirmLabel="Save" placeholder="List name" initialName={`${list.name} copy`} onSubmit={(n) => copyWatchlist(list.id, n)} onClose={close} />;
    case 'rename':
      return <NameModal title="Rename list" confirmLabel="Rename" placeholder="List name" initialName={list.name} onSubmit={(n) => renameWatchlist(list.id, n)} onClose={close} />;
    case 'clear':
      return (
        <ConfirmModal
          title="Clear list"
          message={<>Remove all {list.symbols.length} symbols from <b>{list.name}</b>?</>}
          confirmLabel="Clear"
          danger
          onConfirm={() => clearWatchlist(list.id)}
          onClose={close}
        />
      );
    case 'delete':
      return (
        <ConfirmModal
          title="Delete list"
          message={<>Delete <b>{list.name}</b> and its {list.symbols.length} symbols? This can’t be undone.</>}
          confirmLabel="Delete"
          danger
          onConfirm={() => deleteWatchlist(list.id)}
          onClose={close}
        />
      );
  }
}
