import { useStore } from '../../store/useStore';
import { Modal } from '../shared/Modal';
import { DIALOG_PANEL_CLASS } from '../shared/NameModal';
import { SELECTED_TEXT } from '../../constants/styles';
import { FolderIcon } from '../icons/FolderIcon';
import { PlusIcon } from '../icons/PlusIcon';
import { XIcon } from '../icons/XIcon';

/**
 * Picks a folder for one or more of my analyses. `current`: their folder when they all share one
 * (that row is already selected, so it does nothing). Shared folders say who'll get them.
 */
export function MoveToFolderModal({ count, current, onPick, onNewFolder, onClose }: {
  count: number;
  current: string | null | undefined;
  onPick: (folderId: string | null) => void;
  onNewFolder: () => void;
  onClose: () => void;
}) {
  const folders = useStore((s) => s.analysisFolders);
  const shared = useStore((s) => s.sharedFolders);

  const options: Array<{ id: string | null; name: string; hint?: string; icon: React.ReactNode }> = [
    { id: null, name: 'No folder', icon: <XIcon size={12} /> },
    ...folders.map((f) => {
      const n = shared.find((x) => x.id === f.id)?.members.length ?? 0;
      return { id: f.id, name: f.name, hint: n ? `Shared with ${n} ${n === 1 ? 'person' : 'people'}` : undefined, icon: <FolderIcon size={14} /> };
    }),
  ];

  return (
    <Modal onClose={onClose} title={count === 1 ? 'Move to folder' : `Move ${count} analyses`} className={`${DIALOG_PANEL_CLASS} w-[360px] max-h-[70vh]`} headerStyle={{ padding: '12px 20px' }}>
      <div className="overflow-y-auto scrollbar-thin" style={{ padding: '8px 8px 12px' }}>
        {options.map((o) => {
          const on = (current ?? null) === o.id;
          return (
            <div
              key={o.id ?? 'none'}
              onClick={on ? undefined : () => { onPick(o.id); onClose(); }}
              className={`flex items-center rounded-lg transition-colors ${on ? 'bg-(--color-hover-row) cursor-default' : 'cursor-pointer hover:bg-(--color-hover-soft)'}`}
              style={{ padding: '8px 10px', gap: 10 }}
            >
              <span className={`flex shrink-0 ${on ? SELECTED_TEXT : 'text-(--color-text-muted)'}`} style={{ width: 16, justifyContent: 'center' }}>{o.icon}</span>
              <span className="flex-1 min-w-0">
                <span className={`block truncate text-[13px] ${on ? SELECTED_TEXT : 'text-(--color-text)'}`}>{o.name}</span>
                {o.hint && <span className="block text-[11px] text-(--color-text-muted)">{o.hint}</span>}
              </span>
            </div>
          );
        })}
        <div
          onClick={() => { onClose(); onNewFolder(); }}
          className="flex items-center rounded-lg cursor-pointer hover:bg-(--color-hover-soft) transition-colors text-(--color-text)"
          style={{ padding: '8px 10px', gap: 10 }}
        >
          <span className="flex shrink-0" style={{ width: 16, justifyContent: 'center' }}><PlusIcon size={12} /></span>
          <span className="text-[13px]">New folder…</span>
        </div>
      </div>
    </Modal>
  );
}
