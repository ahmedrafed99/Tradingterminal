import { personColor, type SharedFolder } from '../../analyses/analysisScope';
import { Button } from '../shared/Button';
import { FolderIcon } from '../icons/FolderIcon';
import { FolderOpenIcon } from '../icons/FolderOpenIcon';
import { PlusIcon } from '../icons/PlusIcon';
import { ShareIcon } from '../icons/ShareIcon';
import { MoreMenu } from './AnalysisRow';

const ICON_BTN = { padding: 5, border: 'none', cursor: 'pointer' } as const;

/**
 * A folder in the Analyses panel (mine). Click: open / close. Hover: new analysis in it,
 * Share, ⋯ (Rename, Delete). A shared folder shows its people's dots.
 */
export function AnalysisFolderRow({ name, count, open, shared, onToggle, onNew, onShare, onRename, onDelete }: {
  name: string;
  count: number;
  open: boolean;
  shared?: SharedFolder;
  onToggle: () => void;
  /** New analysis (selected chart's instrument) inside this folder. */
  onNew?: () => void;
  onShare?: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const people = shared?.members ?? [];

  return (
    <div
      onClick={onToggle}
      className="group flex items-center select-none cursor-pointer hover:bg-(--color-hover-soft) transition-colors"
      style={{ padding: '8px 12px', gap: 10 }}
      title={open ? 'Close folder' : 'Open folder'}
    >
      {/* Plain folder icon that opens / closes with the folder (same 24px column as the coin logos) */}
      <span className={`shrink-0 flex items-center justify-center ${open ? 'text-(--color-text)' : 'text-(--color-text-muted)'}`} style={{ width: 24, height: 24 }}>
        {open ? <FolderOpenIcon size={18} /> : <FolderIcon size={18} />}
      </span>
      <div className="flex-1 min-w-0">
        <div className="text-xs font-medium truncate text-(--color-text)">{name}</div>
        {people.length > 0 && (
          <div className="text-[11px] text-(--color-text-muted) truncate" style={{ marginTop: 2 }}>
            Shared · {people.length} {people.length === 1 ? 'person' : 'people'}
          </div>
        )}
      </div>
      <span className="flex items-center shrink-0 group-hover:hidden" style={{ gap: 6 }}>
        {people.length > 0 && (
          <span className="flex">
            {people.slice(0, 4).map((m, i) => (
              <span key={m.userId} className="rounded-full border border-(--color-panel)" style={{ width: 9, height: 9, marginLeft: i ? -3 : 0, background: personColor(m.userId) }} />
            ))}
          </span>
        )}
        <span className="rounded-full bg-(--color-border) text-(--color-text-muted) text-[10px]" style={{ padding: '1px 7px' }} title={`${count} ${count === 1 ? 'analysis' : 'analyses'}`}>
          {count}
        </span>
      </span>
      {/* h-6 = icon column height: the slightly taller buttons overflow it instead of growing the row */}
      <div className="hidden group-hover:flex focus-within:flex items-center shrink-0 h-6" style={{ gap: 2 }} onClick={(e) => e.stopPropagation()}>
        {onNew && (
          <Button variant="ghost" title="New analysis in this folder" onClick={onNew} style={ICON_BTN}>
            <PlusIcon size={14} />
          </Button>
        )}
        {onShare && (
          <Button variant="ghost" title="Share folder" onClick={onShare} style={ICON_BTN}>
            <ShareIcon size={16} />
          </Button>
        )}
        <MoreMenu onRename={onRename} renameLabel="Rename folder…" onDelete={onDelete} deleteLabel="Delete folder" />
      </div>
    </div>
  );
}
