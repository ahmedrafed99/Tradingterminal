import { personColor, type SharedFolder } from '../../analyses/analysisScope';
import { Button } from '../shared/Button';
import { ChevronRight } from '../icons/ChevronRight';
import { FolderIcon } from '../icons/FolderIcon';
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
  const subtitle = people.length > 0
    ? `Shared · ${people.length} ${people.length === 1 ? 'person' : 'people'} · ${count} ${count === 1 ? 'analysis' : 'analyses'}`
    : `${count} ${count === 1 ? 'analysis' : 'analyses'}`;

  return (
    <div
      onClick={onToggle}
      className="group flex items-center select-none cursor-pointer hover:bg-(--color-hover-soft) transition-colors"
      style={{ padding: '8px 12px', gap: 8 }}
      title={open ? 'Close folder' : 'Open folder'}
    >
      <span className="shrink-0 text-(--color-text-muted) flex transition-transform" style={{ transform: open ? 'rotate(90deg)' : undefined }}>
        <ChevronRight size={10} />
      </span>
      <span className="shrink-0 flex items-center justify-center rounded-md bg-(--color-border) text-(--color-text)" style={{ width: 24, height: 24 }}>
        <FolderIcon size={14} />
      </span>
      <div className="flex-1 min-w-0">
        <div className="text-xs font-medium truncate text-(--color-text)">{name}</div>
        <div className="text-[11px] text-(--color-text-muted) truncate" style={{ marginTop: 2 }}>{subtitle}</div>
      </div>
      {people.length > 0 && (
        <span className="flex shrink-0 group-hover:hidden">
          {people.slice(0, 4).map((m, i) => (
            <span key={m.userId} className="rounded-full border border-(--color-panel)" style={{ width: 9, height: 9, marginLeft: i ? -3 : 0, background: personColor(m.userId) }} />
          ))}
        </span>
      )}
      <div className="hidden group-hover:flex focus-within:flex items-center shrink-0" style={{ gap: 2 }} onClick={(e) => e.stopPropagation()}>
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
