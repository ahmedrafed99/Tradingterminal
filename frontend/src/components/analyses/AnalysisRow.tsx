import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SELECTED_TEXT, OPTION_SELECTED_BG, OPTION_HOVER } from '../../constants/styles';
import { charIndexAt } from '../../utils/charIndexAt';

/** Two clicks closer than this count as a double click. */
const DOUBLE_CLICK_MS = 400;
import { personColor, type Analysis, type SharedAnalysis } from '../../analyses/analysisScope';
import type { Contract } from '../../services/marketDataService';
import { coinLogoUrl } from '../../constants/viewOnly';
import { useClickOutside } from '../../hooks/useClickOutside';
import { Button } from '../shared/Button';
import { Dropdown } from '../shared/Dropdown';
import { MenuItem } from '../shared/MenuItem';
import { SymbolLogo } from '../shared/SymbolLogo';
import { Checkbox } from '../shared/Checkbox';
import { DuplicateIcon } from '../icons/DuplicateIcon';
import { ShareIcon } from '../icons/ShareIcon';
import { MoreIcon } from '../icons/MoreIcon';
import { PencilIcon } from '../icons/PencilIcon';
import { TrashIcon } from '../icons/TrashIcon';
import { FolderIcon } from '../icons/FolderIcon';
import { FolderOutIcon } from '../icons/FolderOutIcon';
import { PlusIcon } from '../icons/PlusIcon';
import { AnalysesContextMenu, type ContextMenuItem } from './AnalysesContextMenu';

export interface AnalysisRowData {
  id: string;
  name: string;
  symbol: string;
  contract: Contract;
  analysis?: Analysis; // missing = a Default analysis
  shared?: SharedAnalysis;
}

/** Colored dots for the people in a shared analysis. */
export function PeopleDots({ a, max = 4 }: { a: SharedAnalysis; max?: number }) {
  return (
    <span className="flex shrink-0">
      {a.members.slice(0, max).map((m, i) => (
        <span key={m.userId} className="rounded-full border border-(--color-panel)" style={{ width: 9, height: 9, marginLeft: i ? -3 : 0, background: personColor(m.userId) }} />
      ))}
    </span>
  );
}

const ICON_BTN = { padding: 5, border: 'none', cursor: 'pointer' } as const;
const MENU_WIDTH = 170;
/** Left padding of a row outside folders: its logo sits in the same column as the folder icons. */
const ROW_PAD = 12;
const LOGO_SIZE = 24;
const CHECKBOX_SIZE = 16;

/** ⋯ button + menu (rendered on top of the page so the list's scrolling can't clip it). */
export function MoreMenu({ onRename, onMove, onMoveOut, onDelete, deleteLabel, renameLabel = 'Rename', moveLabel = 'Move to folder…' }: {
  onRename?: () => void;
  onMove?: () => void;
  /** Shown when it's in a folder. */
  onMoveOut?: () => void;
  onDelete?: () => void;
  deleteLabel: string;
  renameLabel?: string;
  moveLabel?: string;
}) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useClickOutside(menuRef, pos !== null, () => setPos(null));

  function toggle(e: React.MouseEvent<HTMLButtonElement>) {
    e.stopPropagation();
    if (pos) { setPos(null); return; }
    const r = e.currentTarget.getBoundingClientRect();
    setPos({ top: r.bottom + 4, left: Math.max(8, r.right - MENU_WIDTH) });
  }

  const run = (fn: () => void) => () => { setPos(null); fn(); };

  return (
    <>
      <Button variant="ghost" title="More" onClick={toggle} className={pos ? 'bg-(--color-border)' : ''} style={ICON_BTN}>
        <MoreIcon size={16} />
      </Button>
      {pos && createPortal(
        <Dropdown
          ref={menuRef}
          minWidth={MENU_WIDTH}
          className="rounded-xl animate-dropdown-in"
          style={{ position: 'fixed', top: pos.top, left: pos.left, right: 'auto', marginTop: 0, padding: '6px 0' }}
          onClick={(e) => e.stopPropagation()}
        >
          {onRename && <MenuItem icon={<PencilIcon />} onClick={run(onRename)}>{renameLabel}</MenuItem>}
          {onMove && <MenuItem icon={<FolderIcon />} onClick={run(onMove)}>{moveLabel}</MenuItem>}
          {onMoveOut && <MenuItem icon={<FolderOutIcon />} onClick={run(onMoveOut)}>Move out of folder</MenuItem>}
          {(onRename || onMove || onMoveOut) && onDelete && <div className="border-t border-(--color-border) my-1" />}
          {onDelete && <MenuItem icon={<TrashIcon />} danger onClick={run(onDelete)}>{deleteLabel}</MenuItem>}
        </Dropdown>,
        document.body,
      )}
    </>
  );
}

/**
 * One analysis in the Analyses panel. Click: show it on the selected chart. On the row already
 * shown, one click on the name renames it in place. Hover: Duplicate, Share and ⋯ (Rename, Delete / Leave); the text
 * shortens to make room, so nothing covers it.
 * Right-click: the same actions as a menu (plus New analysis in its folder).
 * Selecting: hovering a row shows a checkbox just under the logo (overlapping its bottom edge). While any row is ticked (`selecting`), a click
 * anywhere on a row ticks it; Ctrl-click ticks without opening; Shift-click selects a range.
 */
export function AnalysisRow({ row, current, subtitle, onOpen, onDuplicate, onShare, onRename, onMove, onMoveOut, onDelete, onNewInFolder, deleteLabel, selecting, checked, onCheck, indent = 0, onDragStart, onDragEnd, dragging }: {
  row: AnalysisRowData;
  current: boolean;
  subtitle: string;
  onOpen: () => void;
  /** Any row ticked: clicks tick rows instead of opening them. */
  selecting: boolean;
  checked: boolean;
  /** Missing = can't be selected (Default). `range`: Shift held. */
  onCheck?: (range: boolean) => void;
  onDuplicate?: () => void;
  onShare?: () => void;
  onRename?: (name: string) => void;
  /** Move to another folder (mine only). */
  onMove?: () => void;
  /** Take it out of its folder (rows inside a folder only). */
  onMoveOut?: () => void;
  onDelete?: () => void;
  /** Right-click only, on rows inside a folder: new analysis in that folder. */
  onNewInFolder?: { folderName: string; run: () => void };
  deleteLabel: string;
  /** Extra left padding (rows inside a folder). */
  indent?: number;
  /** Set on rows that can be dragged into / out of folders. */
  onDragStart?: (e: React.DragEvent) => void;
  onDragEnd?: () => void;
  /** Being dragged right now (faded). */
  dragging?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(row.name);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const hasActions = !!(onDuplicate || onShare || onRename || onMove || onDelete);

  /** Where the caret starts when renaming (character index); null = at the end. */
  const caretAt = useRef<number | null>(null);
  /** When the click that opened the editor happened: a second click right after it is a double click. */
  const editStartedAt = useRef(0);

  function startEdit(caret: number | null = null) {
    if (!onRename) return;
    caretAt.current = caret;
    editStartedAt.current = Date.now();
    setDraft(row.name);
    setEditing(true);
  }

  function commit() {
    const name = draft.trim();
    setEditing(false);
    if (name && name !== row.name) onRename?.(name);
  }

  function onRowClick(e: React.MouseEvent) {
    if (editing) return;
    if (onCheck && (selecting || e.ctrlKey || e.metaKey || (e.shiftKey && selecting))) { onCheck(e.shiftKey); return; }
    if (!selecting && !current) onOpen();
  }

  const menuItems: ContextMenuItem[] = [
    { label: 'Duplicate', icon: <DuplicateIcon size={14} />, run: onDuplicate },
    { label: 'Share', icon: <ShareIcon size={14} />, run: onShare },
    { label: 'Rename', icon: <PencilIcon />, run: onRename ? () => startEdit() : undefined },
    { label: 'Move to folder…', icon: <FolderIcon />, run: onMove },
    { label: 'Move out of folder', icon: <FolderOutIcon />, run: onMoveOut },
    { label: `New analysis in ${onNewInFolder?.folderName}`, icon: <PlusIcon />, run: onNewInFolder?.run, separated: true },
    { label: deleteLabel, icon: <TrashIcon />, run: onDelete, danger: true, separated: true },
  ];

  function openMenu(e: React.MouseEvent) {
    // Text boxes keep the browser's own menu (copy / paste)
    if ((e.target as HTMLElement).closest('input')) return;
    // Never the list's or folder's menu on a row
    e.preventDefault();
    e.stopPropagation();
    if (menuItems.some((i) => i.run)) setMenuAt({ x: e.clientX, y: e.clientY });
  }

  // Already on the chart (and not selecting): clicking does nothing, so no hand cursor
  const idle = current && !selecting;
  const logo = <SymbolLogo src={coinLogoUrl(row.contract.base)} label={row.contract.base ?? row.symbol} size={LOGO_SIZE} />;

  return (
    <div
      onClick={onRowClick}
      onContextMenu={openMenu}
      draggable={!!onDragStart && !editing}
      onDragStart={onDragStart && !editing ? onDragStart : undefined}
      onDragEnd={onDragEnd}
      className={`group relative flex items-center select-none transition-colors ${dragging ? 'opacity-40' : ''} ${idle ? 'cursor-default' : 'cursor-pointer'} ${current || checked ? OPTION_SELECTED_BG : OPTION_HOVER}`}
      style={{ padding: `8px 12px 8px ${ROW_PAD + indent}px`, gap: 10 }}
    >
      {onCheck && (
        // Checkbox just under the logo, over its bottom edge (filled so it reads on any logo):
        // shown on hover, and on every row while selecting
        <span
          className={`absolute z-[2] flex rounded-md bg-(--color-panel) cursor-pointer ${selecting ? '' : 'opacity-0 group-hover:opacity-100'}`}
          style={{ left: ROW_PAD + indent + (LOGO_SIZE - CHECKBOX_SIZE) / 2, top: 'calc(50% + 4px)' }}
          title={checked ? 'Unselect' : 'Select'}
          onClick={(e) => { e.stopPropagation(); onCheck(e.shiftKey); }}
        >
          <Checkbox checked={checked} onChange={() => {}} className="pointer-events-none" />
        </span>
      )}
      <span className={`shrink-0 ${selecting && !onCheck ? 'opacity-40' : ''}`}>{logo}</span>
      <div className="flex-1 min-w-0">
        {editing ? (
          <input
            autoFocus
            value={draft}
            maxLength={80}
            // Edit in place: looks exactly like the title, caret where the name was clicked
            onFocus={(e) => { const n = Math.min(caretAt.current ?? e.target.value.length, e.target.value.length); e.target.setSelectionRange(n, n); }}
            onChange={(e) => setDraft(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            // Double click selects the whole name — also when the first click is the one that opened the editor
            onMouseDown={(e) => {
              if (e.detail >= 2 || Date.now() - editStartedAt.current < DOUBLE_CLICK_MS) {
                e.preventDefault();
                e.currentTarget.select();
              }
            }}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') setEditing(false);
            }}
            className={`block w-full text-xs leading-4 font-medium bg-transparent border-0 outline-none p-0 m-0 cursor-text ${current ? SELECTED_TEXT : 'text-(--color-text)'}`}
          />
        ) : (
          <div
            // On the row already shown on the chart, one click on the name renames it
            // (other rows: a click opens them). Text cursor over the name itself only.
            onClick={idle && onRename ? (e) => { e.stopPropagation(); startEdit(charIndexAt(e.clientX, e.clientY)); } : undefined}
            title={idle && onRename ? 'Click to rename' : undefined}
            className={`text-xs font-medium truncate ${idle && onRename ? 'w-fit max-w-full cursor-text' : ''} ${current ? SELECTED_TEXT : 'text-(--color-text)'}`}
          >
            {row.name}
          </div>
        )}
        <div className="text-[11px] text-(--color-text-muted) truncate" style={{ marginTop: 2 }}>{subtitle}</div>
      </div>
      {row.shared && <span className={hasActions && !editing && !selecting ? 'group-hover:hidden' : ''}><PeopleDots a={row.shared} /></span>}
      {hasActions && !editing && !selecting && (
        <div className="hidden group-hover:flex focus-within:flex items-center shrink-0" style={{ gap: 2 }} onClick={(e) => e.stopPropagation()}>
          {onDuplicate && (
            <Button variant="ghost" title="Duplicate" onClick={onDuplicate} style={ICON_BTN}>
              <DuplicateIcon size={16} />
            </Button>
          )}
          {onShare && (
            <Button variant="ghost" title="Share" onClick={onShare} style={ICON_BTN}>
              <ShareIcon size={16} />
            </Button>
          )}
          {(onRename || onMove || onMoveOut || onDelete) && <MoreMenu onRename={onRename ? () => startEdit() : undefined} onMove={onMove} onMoveOut={onMoveOut} onDelete={onDelete} deleteLabel={deleteLabel} />}
        </div>
      )}
      {menuAt && (
        // Clicks in the menu must not reach the row behind it (React events cross the portal)
        <span onClick={(e) => e.stopPropagation()}>
          <AnalysesContextMenu x={menuAt.x} y={menuAt.y} items={menuItems} onClose={() => setMenuAt(null)} />
        </span>
      )}
    </div>
  );
}
