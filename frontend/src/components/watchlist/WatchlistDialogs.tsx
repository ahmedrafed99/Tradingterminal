import { useStore } from '../../store/useStore';
import { NameModal } from '../shared/NameModal';
import { ConfirmModal } from '../shared/ConfirmModal';
import { OpenWatchlistModal } from './OpenWatchlistModal';
import { WatchlistImportModal } from './WatchlistImportModal';
import { ShareWatchlistModal } from './ShareWatchlistModal';
import { copyFollowedWatchlist, unfollowWatchlist } from '../../analyses/watchlistShareSync';
import { showToast, errorMessage } from '../../utils/toast';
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
  const followed = useStore((s) => s.followedWatchlists);
  const isShared = useStore((s) => s.watchlistShares.some((w) => 'id' in dialog && w.id === dialog.id));
  const close = () => onChange(null);

  switch (dialog.kind) {
    case 'copyFollowed':
    case 'unfollow': {
      const f = followed.find((w) => w.id === dialog.id);
      if (!f) return null;
      if (dialog.kind === 'copyFollowed') {
        return (
          <NameModal
            title="Copy to my lists"
            confirmLabel="Copy"
            placeholder="List name"
            initialName={f.name}
            onSubmit={(n) => copyFollowedWatchlist(f.id, n)}
            onClose={close}
          />
        );
      }
      return (
        <ConfirmModal
          title="Stop following"
          message={<>Stop following <b>{f.name}</b>? It disappears from your lists. You'll need {f.ownerEmail} to share it again.</>}
          confirmLabel="Stop following"
          danger
          onConfirm={() => { unfollowWatchlist(f.id).catch((err) => showToast('error', "Couldn't stop following", errorMessage(err))); }}
          onClose={close}
        />
      );
    }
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
    case 'share':
      return <ShareWatchlistModal listId={list.id} onClose={close} />;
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
          message={<>Delete <b>{list.name}</b> and its {list.symbols.length} symbols?{isShared ? ' It also stops being shared.' : ''} This can’t be undone.</>}
          confirmLabel="Delete"
          danger
          onConfirm={() => deleteWatchlist(list.id)}
          onClose={close}
        />
      );
  }
}
