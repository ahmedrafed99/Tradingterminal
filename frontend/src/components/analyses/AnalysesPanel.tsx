import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../store/useStore';
import { selectActiveContract } from '../../store/chartSelectors';
import type { AlertsListScope } from '../../store/slices/layoutSlice';
import { RADIUS } from '../../constants/layout';
import { SECTION_LABEL, optionState } from '../../constants/styles';
import { IS_DEMO } from '../../adapters/demo/index';
import {
  DEFAULT_ANALYSIS_NAME, defaultAnalysisId, drawingAnalysisId, instrumentKeyOf, instrumentLabel,
  isDefaultAnalysisId, paneAnalysisId, personColor, type Analysis, type SharedAnalysis,
} from '../../analyses/analysisScope';
import { analysisService } from '../../services/analysisService';
import {
  applyAnalysis, deleteFolderEverywhere, leaveOrDelete, moveAnalysisToFolder, renameFolderEverywhere, shareAnalysis,
} from '../../analyses/sharedSync';
import { AnalysisFolderRow } from './AnalysisFolderRow';
import { ShareFolderModal } from './ShareFolderModal';
import { AnalysesContextMenu } from './AnalysesContextMenu';
import { MoveToFolderModal } from './MoveToFolderModal';
import { FolderPlusIcon } from '../icons/FolderPlusIcon';
import { showToast, errorMessage } from '../../utils/toast';
import { openAnalysisOnChart } from './analysisActions';
import { ShareAnalysisModal } from './ShareAnalysisModal';
import { SidePanelShell } from '../side-panel/SidePanelShell';
import { Button } from '../shared/Button';
import { AddRowButton } from '../shared/AddRowButton';
import { ReorderSlot, type InsertPoint } from '../shared/ReorderSlot';
import { mergeOrder, moveInOrder, sortByOrder } from '../../utils/manualOrder';
import { Toggle } from '../shared/Toggle';
import { PlusIcon } from '../icons/PlusIcon';
import { NameModal } from '../shared/NameModal';
import { ConfirmModal } from '../shared/ConfirmModal';
import { ChevronRight } from '../icons/ChevronRight';
import { AnalysisRow, type AnalysisRowData } from './AnalysisRow';
import { BulkShareModal } from './BulkShareModal';
import { PeopleModal } from './PeopleModal';
import { UserIcon } from '../icons/UserIcon';
import { XIcon } from '../icons/XIcon';

type Row = AnalysisRowData;

type Dialog =
  | { kind: 'new'; after?: string }
  | { kind: 'delete'; row: Row; count: number }
  | { kind: 'share'; id: string }
  | { kind: 'duplicate'; row: Row; thenShare?: boolean }
  | { kind: 'bulkShare' }
  | { kind: 'bulkDelete' }
  | { kind: 'people' }
  | { kind: 'newFolder'; thenMove?: string[] }
  | { kind: 'renameFolder'; id: string }
  | { kind: 'deleteFolder'; id: string }
  | { kind: 'shareFolder'; id: string }
  | { kind: 'move'; ids: string[] }
  | { kind: 'newInFolder'; folderId: string };

const ROLE_LABEL = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' } as const;

/** Drag data type for analysis rows, and the drop area meaning "no folder". */
const DRAG_TYPE = 'application/x-analysis-ids';
const FOLDER_DRAG_TYPE = 'application/x-analysis-folder';
const OUT_OF_FOLDERS = '__out__';
/** The round + buttons show on hover only (their space stays, so rows don't jump). */
const ADD_ON_HOVER = 'opacity-0 focus-within:opacity-100 transition-opacity';
/** Inside a folder: while that folder is hovered. It floats over the folder's bottom edge
 *  (takes no height), so it only catches clicks while it is showing. */
const ADD_IN_FOLDER = `${ADD_ON_HOVER} group-hover/folder:opacity-100 absolute inset-x-0 z-[2] pointer-events-none group-hover/folder:[&_button]:pointer-events-auto focus-within:[&_button]:pointer-events-auto`;
/** Under loose rows that have a folder after them: floats the same way, while those rows are hovered. */
const ADD_IN_RUN = `${ADD_ON_HOVER} group-hover/run:opacity-100 absolute inset-x-0 z-[2] pointer-events-none group-hover/run:[&_button]:pointer-events-auto focus-within:[&_button]:pointer-events-auto`;
/** Floating under the loose rows that end the list: also shows from the list's empty space. */
const ADD_AT_END = `${ADD_ON_HOVER} group-hover/list:opacity-100 group-has-[[data-own-add]:hover]/list:opacity-0 absolute inset-x-0 z-[2] pointer-events-none group-hover/list:[&_button]:pointer-events-auto focus-within:[&_button]:pointer-events-auto`;
/** End of the list: while the list is hovered anywhere but on something with its own +. */
const ADD_IN_LIST = `${ADD_ON_HOVER} group-hover/list:opacity-100 group-has-[[data-own-add]:hover]/list:opacity-0`;
/** While dragging rows, this close to a folder's top / bottom edge means "above / below it", not "into it". */
const FOLDER_EDGE_PX = 10;
/** While dragging over a drop area. */
const DROP_HIGHLIGHT = 'bg-(--color-hover-row) shadow-[inset_0_0_0_1px_var(--color-text-muted)] rounded-md';

function rowSubtitle(row: Row, count: number, myId: number | null): string {
  const n = `${count} drawing${count === 1 ? '' : 's'}`;
  if (!row.analysis) return n;
  const s = row.shared;
  if (!s) return `Private · ${n}`;
  if (s.followOf) return `From a watchlist you follow · view only · ${n}`;
  if (s.ownerId === myId) return `Shared · ${s.members.length} ${s.members.length === 1 ? 'person' : 'people'} · ${n}`;
  const owner = s.members.find((m) => m.role === 'owner')?.email ?? 'someone';
  return `by ${owner} · ${ROLE_LABEL[s.myRole]} · ${n}`;
}

/** Bottom section: the selected chart's analysis — its people (show/hide) and sharing. */
function SelectedAnalysisSection({ currentId, onShare, onShareCopy }: { currentId: string | null; onShare: (id: string) => void; onShareCopy: () => void }) {
  const shared = useStore((s) => (currentId ? s.sharedAnalyses.find((a) => a.id === currentId) : undefined));
  const priv = useStore((s) => (currentId ? s.analyses.find((a) => a.id === currentId) : undefined));
  const hidden = useStore((s) => (currentId ? s.hiddenAuthors[currentId] : undefined));
  const toggleHidden = useStore((s) => s.toggleHiddenAuthor);
  const myId = useStore((s) => s.user?.id ?? null);
  const signedIn = useStore((s) => s.user != null);
  const [busy, setBusy] = useState(false);

  if (!currentId) return null;

  async function sharePrivate() {
    if (!priv) return;
    setBusy(true);
    try {
      await shareAnalysis(priv.id);
      onShare(priv.id);
    } catch (err) {
      showToast('error', "Couldn't share the analysis", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const label = shared?.name ?? priv?.name ?? DEFAULT_ANALYSIS_NAME;

  return (
    <div className="border-t border-(--color-border) shrink-0" style={{ padding: '10px 12px 12px' }}>
      <div className={`${SECTION_LABEL} truncate`} style={{ fontSize: 11, marginBottom: 6 }}>On selected chart · {label}</div>

      {isDefaultAnalysisId(currentId) && (
        <>
          <div className="text-xs text-(--color-text-muted)" style={{ lineHeight: 1.5, marginBottom: 8 }}>
            Default stays private. To share these drawings, share a copy: it becomes a new analysis you can share.
          </div>
          {!IS_DEMO && <Button variant="secondary" onClick={onShareCopy}>Share a copy…</Button>}
        </>
      )}

      {priv && (
        <>
          <div className="text-xs text-(--color-text-muted)" style={{ lineHeight: 1.5, marginBottom: 8 }}>Private, only you. Share it to work on it with others.</div>
          {signedIn && !IS_DEMO && <Button variant="secondary" disabled={busy} onClick={() => void sharePrivate()}>Share…</Button>}
        </>
      )}

      {shared?.followOf && (
        <div className="text-xs text-(--color-text-muted)" style={{ lineHeight: 1.5 }}>
          {shared.members[0]?.email ?? 'Its owner'}'s drawings from a watchlist you follow. View only; Duplicate it to make your own copy.
        </div>
      )}

      {shared && !shared.followOf && (
        <>
          <div className="flex flex-col" style={{ gap: 2, marginBottom: 8 }}>
            {shared.members.map((m) => (
              <div key={m.userId} className="flex items-center" style={{ gap: 8, minHeight: 28 }}>
                <span className="shrink-0 rounded-full" style={{ width: 10, height: 10, background: personColor(m.userId) }} />
                <span className="flex-1 min-w-0 truncate text-xs text-(--color-text)">{m.userId === myId ? 'You' : m.email}</span>
                <span className="text-[11px] text-(--color-text-muted)">{ROLE_LABEL[m.role]}</span>
                <span title={`Show ${m.userId === myId ? 'your' : 'their'} drawings`}>
                  <Toggle value={!hidden?.includes(m.userId)} onChange={() => toggleHidden(shared.id, m.userId)} />
                </span>
              </div>
            ))}
          </div>
          <div className="text-[11px] text-(--color-text-muted)" style={{ marginBottom: 8, lineHeight: 1.5 }}>
            {shared.myRole === 'viewer'
              ? 'You can view this analysis.'
              : shared.editMode === 'own' ? 'Everyone can change only their own drawings.' : "Editors can change everyone's drawings."}
          </div>
          <Button variant="secondary" onClick={() => onShare(shared.id)}>{shared.myRole === 'owner' ? 'Share…' : 'People…'}</Button>
        </>
      )}
    </div>
  );
}

/**
 * Analyses side panel (right edge): separate analyses per instrument, private or shared
 * (docs/shared/analyses/). Follows the selected chart: clicking an analysis shows it there.
 */
export function AnalysesPanel() {
  const open = useStore((s) => s.analysesPanelOpen);
  const setOpen = useStore((s) => s.setAnalysesPanelOpen);
  const scope = useStore((s) => s.analysesListScope);
  const setScope = useStore((s) => s.setAnalysesListScope);
  const analyses = useStore((s) => s.analyses);
  const sharedAnalyses = useStore((s) => s.sharedAnalyses);
  const drawings = useStore((s) => s.drawings);
  const selectedChart = useStore((s) => s.selectedChart);
  const currentId = useStore((s) => paneAnalysisId(s.chartPanes[s.selectedChart], s));
  const contract = useStore(selectActiveContract);
  const myId = useStore((s) => s.user?.id ?? null);
  const openAuthModal = useStore((s) => s.openAuthModal);
  const createAnalysis = useStore((s) => s.createAnalysis);
  const renameAnalysis = useStore((s) => s.renameAnalysis);
  const deleteAnalysis = useStore((s) => s.deleteAnalysis);
  const createCopy = useStore((s) => s.duplicateAnalysis);
  const folders = useStore((s) => s.analysisFolders);
  const sharedFolders = useStore((s) => s.sharedFolders);
  const openFolderIds = useStore((s) => s.openFolderIds);
  const toggleFolderOpen = useStore((s) => s.toggleFolderOpen);
  const createFolder = useStore((s) => s.createFolder);
  const order = useStore((s) => s.analysisOrder);
  const setOrder = useStore((s) => s.setAnalysisOrder);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // Right-click menu; `folderId` set = opened on that folder or on a row inside it
  const [menu, setMenu] = useState<{ x: number; y: number; folderId?: string } | null>(null);
  // Drag and drop into / out of folders: rows being dragged, and the area under the pointer
  const [dragIds, setDragIds] = useState<string[] | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  // Reordering: the folder being dragged, and where the dragged thing would land
  const [dragFolder, setDragFolder] = useState<string | null>(null);
  const [insert, setInsert] = useState<InsertPoint | null>(null);
  // Multi-select: ticked analysis ids (Default can't be ticked); `anchor` is the last ticked, for Shift ranges
  const [checked, setChecked] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of drawings) {
      const id = drawingAnalysisId(d);
      m.set(id, (m.get(id) ?? 0) + 1);
    }
    return m;
  }, [drawings]);

  const key = contract ? instrumentKeyOf(String(contract.id)) : null;
  const symbol = contract ? instrumentLabel(contract) : '';

  const { mine, withMe, rowOrder } = useMemo(() => {
    const toRow = (a: Analysis, shared?: SharedAnalysis): Row => ({ id: a.id, name: a.name, symbol: instrumentLabel(a.contract), contract: a.contract, analysis: a, shared });
    // Every instrument's rows in order (by default age, grouped by symbol under "All"; then as dragged)
    const every: Row[] = sortByOrder([...analyses.map((a) => toRow(a)), ...sharedAnalyses.map((a) => toRow(a, a))]
      .sort((a, b) => (scope === 'all' ? a.symbol.localeCompare(b.symbol) : 0) || a.analysis!.createdAt - b.analysis!.createdAt), order);
    const all = every.filter((r) => scope === 'all' || r.analysis!.instrumentKey === key);
    const own = all.filter((r) => !r.shared || r.shared.ownerId === myId);
    const others = all.filter((r) => r.shared && r.shared.ownerId !== myId);
    const def: Row[] = scope === 'symbol' && key && contract ? [{ id: defaultAnalysisId(key), name: DEFAULT_ANALYSIS_NAME, symbol, contract }] : [];
    const rowOrder = every.filter((r) => !r.shared || r.shared.ownerId === myId).map((r) => r.id);
    return { mine: [...def, ...own], withMe: others, rowOrder };
  }, [analyses, sharedAnalyses, scope, key, symbol, contract, myId, order]);

  // Mine: folders (with the rows in them) and the rows outside any folder
  const { loose, folderGroups } = useMemo(() => {
    const folderOf = (r: Row) => (r.shared ? r.shared.folderId : r.analysis?.folderId) ?? null;
    const known = new Set(folders.map((f) => f.id));
    const sorted = sortByOrder([...folders].sort((a, b) => a.createdAt - b.createdAt), order);
    return {
      loose: mine.filter((r) => !r.analysis || !known.has(folderOf(r) ?? '')),
      folderGroups: sorted.map((f) => ({ folder: f, rows: mine.filter((r) => r.analysis && folderOf(r) === f.id) })),
    };
  }, [mine, folders, order]);

  // Top level of "Mine": folders and loose analyses in one hand-made order. By default folders come first.
  // Consecutive loose rows are kept together as a "run"; Default is pinned at the top.
  const segments = useMemo(() => {
    type Segment = { type: 'folder'; group: (typeof folderGroups)[number] } | { type: 'run'; rows: Row[] };
    const top = sortByOrder<{ id: string; group?: (typeof folderGroups)[number]; row?: Row }>([
      ...folderGroups.map((g) => ({ id: g.folder.id, group: g })),
      ...loose.filter((r) => r.analysis).map((r) => ({ id: r.id, row: r })),
    ], order);
    const out: Segment[] = [];
    const addRow = (row: Row) => {
      const last = out[out.length - 1];
      if (last?.type === 'run') last.rows.push(row);
      else out.push({ type: 'run', rows: [row] });
    };
    loose.filter((r) => !r.analysis).forEach(addRow);
    for (const item of top) {
      if (item.group) out.push({ type: 'folder', group: item.group });
      else addRow(item.row!);
    }
    return out;
  }, [folderGroups, loose, order]);

  // "Shared with me", grouped by who shared (and the shared folder it came in)
  const byOwner = useMemo(() => {
    const groups = new Map<string, Row[]>();
    for (const r of withMe) {
      const owner = r.shared!.members.find((m) => m.role === 'owner')?.email ?? 'someone';
      const key = r.shared!.folderName ? `${owner} · ${r.shared!.folderName}` : owner;
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    return [...groups.entries()];
  }, [withMe]);

  // Rows in screen order that can be ticked; ticks outside the list (scope switch, deleted, closed folder) are dropped
  const selectable = useMemo(() => [
    ...segments.flatMap((s) => (s.type === 'run' ? s.rows : openFolderIds.includes(s.group.folder.id) ? s.group.rows : [])),
    ...byOwner.flatMap(([, rows]) => rows),
  ].filter((r) => r.analysis && !r.shared?.followOf), [segments, openFolderIds, byOwner]);
  const ticked = selectable.filter((r) => checked.includes(r.id));
  const selecting = ticked.length > 0;

  useEffect(() => {
    if (!selecting) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setChecked([]); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selecting]);

  if (!open) return null;

  /** New analysis of the selected chart's instrument, optionally inside a folder. */
  function startNew(folderId?: string, after?: string) {
    if (myId === null) { openAuthModal(); return; }
    setDialog(folderId ? { kind: 'newInFolder', folderId } : { kind: 'new', after });
  }

  function startNewFolder() {
    if (myId === null) { openAuthModal(); return; }
    setDialog({ kind: 'newFolder' });
  }

  const canCreate = !!contract && !IS_DEMO;

  function openMenu(e: React.MouseEvent, folderId?: string) {
    // Text boxes keep the browser's own menu (copy / paste)
    if (IS_DEMO || (e.target as HTMLElement).closest('input')) return;
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, folderId });
  }

  function startDuplicate(row: Row, thenShare = false) {
    if (myId === null) { openAuthModal(); return; }
    setDialog({ kind: 'duplicate', row, thenShare });
  }

  async function duplicate(row: Row, name: string, thenShare: boolean) {
    const id = createCopy(row.id, row.contract, name);
    // A copy of an analysis in one of my folders stays in that folder
    const folderId = folderOfId(row.id);
    if (folderId) {
      try {
        await moveAnalysisToFolder(id, folderId);
      } catch (err) {
        showToast('error', "Couldn't share it with the folder's people", errorMessage(err));
      }
    }
    await openAnalysisOnChart(selectedChart, id, useStore.getState().analyses.find((a) => a.id === id));
    if (!thenShare) return;
    try {
      await shareAnalysis(id);
      setDialog({ kind: 'share', id });
    } catch (err) {
      showToast('error', "Couldn't share the analysis", errorMessage(err));
    }
  }

  async function shareRow(row: Row) {
    if (row.shared) { setDialog({ kind: 'share', id: row.id }); return; }
    try {
      await shareAnalysis(row.id);
      setDialog({ kind: 'share', id: row.id });
    } catch (err) {
      showToast('error', "Couldn't share the analysis", errorMessage(err));
    }
  }

  async function renameRow(row: Row, name: string) {
    if (!row.shared) { renameAnalysis(row.id, name); return; }
    try {
      applyAnalysis(await analysisService.update(row.id, { name }));
    } catch (err) {
      showToast('error', "Couldn't rename", errorMessage(err));
    }
  }

  async function deleteRow(row: Row) {
    if (!row.shared) { deleteAnalysis(row.id); return; }
    try {
      await leaveOrDelete(row.shared);
    } catch (err) {
      showToast('error', row.shared.myRole === 'owner' ? "Couldn't delete" : "Couldn't leave", errorMessage(err));
    }
  }

  function toggleCheck(id: string, range: boolean) {
    const order = selectable.map((r) => r.id);
    if (range && anchor.current && order.includes(anchor.current)) {
      const [a, b] = [order.indexOf(anchor.current), order.indexOf(id)].sort((x, y) => x - y);
      setChecked((cur) => [...new Set([...cur, ...order.slice(a, b + 1)])]);
    } else {
      setChecked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
    }
    anchor.current = id;
  }

  const isMine = (r: Row) => !r.shared || r.shared.ownerId === myId;
  const tickedMine = ticked.filter(isMine);
  const tickedOthers = ticked.filter((r) => !isMine(r));

  function bulkDelete() {
    if (tickedOthers.length === 0 && ticked.every((r) => !r.shared) && !useStore.getState().confirmAnalysisDelete) { void runBulkDelete(); return; }
    setDialog({ kind: 'bulkDelete' });
  }

  async function runBulkDelete() {
    const rows = [...ticked];
    setChecked([]);
    let failed = 0;
    for (const r of rows) {
      try {
        if (r.shared) await leaveOrDelete(r.shared);
        else deleteAnalysis(r.id);
      } catch {
        failed += 1;
      }
    }
    if (failed) showToast('error', `${failed} couldn't be removed`, 'Try again in a moment.');
  }

  async function moveRows(ids: string[], folderId: string | null) {
    setChecked([]);
    let failed = 0;
    for (const id of ids) {
      try {
        await moveAnalysisToFolder(id, folderId);
      } catch {
        failed += 1;
      }
    }
    if (failed) showToast('error', `${failed} couldn't be moved`, 'Try again in a moment.');
    if (folderId) toggleFolderOpen(folderId, true);
  }

  async function deleteFolderRow(id: string) {
    try {
      await deleteFolderEverywhere(id);
    } catch (err) {
      showToast('error', "Couldn't delete the folder", errorMessage(err));
    }
  }

  // Drag rows into a folder or out of folders. Dragging a ticked row carries every ticked one of mine.
  const folderOfId = (id: string) => {
    const r = mine.find((x) => x.id === id);
    return (r?.shared ? r.shared.folderId : r?.analysis?.folderId) ?? null;
  };
  function startDrag(row: Row, e: React.DragEvent) {
    const ids = checked.includes(row.id) ? tickedMine.map((r) => r.id) : [row.id];
    e.dataTransfer.setData(DRAG_TYPE, ids.join(','));
    e.dataTransfer.effectAllowed = 'move';
    setDragIds(ids);
  }
  function endDrag() {
    setDragIds(null);
    setDropTarget(null);
    setDragFolder(null);
    setInsert(null);
  }
  /** Every folder and own analysis as one list: top-level items interleaved, each folder followed by its rows. */
  function flatOrder(): string[] {
    const known = new Set(folders.map((f) => f.id));
    const folderOf = new Map([...analyses, ...sharedAnalyses].map((a) => {
      const id = ('folderId' in a ? a.folderId : null) ?? null;
      return [a.id, id && known.has(id) ? id : null] as const;
    }));
    const top = sortByOrder([
      ...[...folders].sort((a, b) => a.createdAt - b.createdAt).map((f) => ({ id: f.id })),
      ...rowOrder.filter((id) => !folderOf.get(id)).map((id) => ({ id })),
    ], order);
    return top.flatMap((t) => [t.id, ...(known.has(t.id) ? rowOrder.filter((id) => folderOf.get(id) === t.id) : [])]);
  }
  function place(ids: string[], target: string, after: boolean) {
    setOrder(mergeOrder(order, moveInOrder(flatOrder(), ids, target, after)));
  }
  /** Dropped next to a row of mine (rows take that row's folder), or next to a folder (rows land outside it). */
  function dropNextTo(point: InsertPoint, folderId: string | null) {
    const folder = dragFolder;
    const ids = folder ? [folder] : dragIds ?? [];
    endDrag();
    if (ids.includes(point.id)) return;
    place(ids, point.id, point.after);
    if (folder) return;
    const moving = ids.filter((id) => folderOfId(id) !== folderId);
    if (moving.length) void moveRows(moving, folderId);
  }
  /** Dropped under Default, which stays pinned: goes to the top of everything else. */
  function dropUnderDefault() {
    const first = flatOrder()[0];
    if (first) dropNextTo({ id: first, after: false }, null);
  }
  function startFolderDrag(id: string, e: React.DragEvent) {
    e.dataTransfer.setData(FOLDER_DRAG_TYPE, id);
    e.dataTransfer.effectAllowed = 'move';
    setDragFolder(id);
  }
  /** Rows dragged over a folder: its edges mean above / below it; anywhere else is left to "into". */
  function folderEdge(id: string, e: React.DragEvent): InsertPoint | null {
    if (!dragIds) return null;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientY - r.top < FOLDER_EDGE_PX) return { id, after: false };
    if (r.bottom - e.clientY < FOLDER_EDGE_PX) return { id, after: true };
    return null;
  }
  /** Handlers for a drop area: a folder id, or null for "out of folders". */
  const dropArea = (folderId: string | null) => {
    const key = folderId ?? OUT_OF_FOLDERS;
    return {
      onDragOver: (e: React.DragEvent) => {
        if (!dragIds) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (dropTarget !== key) setDropTarget(key);
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget((t) => (t === key ? null : t));
      },
      onDrop: (e: React.DragEvent) => {
        if (!dragIds) return;
        e.preventDefault();
        const ids = (dragIds ?? []).filter((id) => folderOfId(id) !== folderId);
        endDrag();
        if (ids.length) void moveRows(ids, folderId);
      },
    };
  };
  const draggingFromFolder = !!dragIds?.some((id) => folderOfId(id) !== null);

  const renderRow = (row: Row, indent = 0) => {
    const role = row.shared?.myRole;
    const follow = !!row.shared?.followOf;
    const mineRow = !!row.analysis && (!row.shared || role === 'owner');
    const movable = mineRow && !IS_DEMO;
    const folder = indent > 0 ? folders.find((f) => f.id === folderOfId(row.id)) : undefined;
    const view = (
      <AnalysisRow
        key={row.id}
        row={row}
        indent={indent}
        onDragStart={movable ? (e) => startDrag(row, e) : undefined}
        onDragEnd={endDrag}
        dragging={!!dragIds?.includes(row.id)}
        current={row.id === currentId}
        selecting={selecting}
        checked={checked.includes(row.id)}
        onCheck={row.analysis && !follow && !IS_DEMO && myId !== null ? (range) => toggleCheck(row.id, range) : undefined}
        subtitle={rowSubtitle(row, counts.get(row.id) ?? 0, myId)}
        onOpen={() => { void openAnalysisOnChart(selectedChart, row.id, row.analysis); }}
        onDuplicate={IS_DEMO ? undefined : () => startDuplicate(row)}
        onShare={!IS_DEMO && myId !== null && row.analysis && (!row.shared || role === 'owner') ? () => void shareRow(row) : undefined}
        onRename={row.analysis && !follow && role !== 'viewer' ? (name) => void renameRow(row, name) : undefined}
        onMove={mineRow && !IS_DEMO ? () => setDialog({ kind: 'move', ids: [row.id] }) : undefined}
        onMoveOut={mineRow && !IS_DEMO && indent > 0 ? () => void moveRows([row.id], null) : undefined}
        onDelete={row.analysis && !follow ? () => {
          // Private ones can skip the question ("Don't ask again"); shared delete / leave always asks
          if (!row.shared && !useStore.getState().confirmAnalysisDelete) { void deleteRow(row); return; }
          setDialog({ kind: 'delete', row, count: counts.get(row.id) ?? 0 });
        } : undefined}
        deleteLabel={role && role !== 'owner' ? 'Leave' : 'Delete'}
        onNewInFolder={folder && canCreate ? { folderName: folder.name, run: () => startNew(folder.id) } : undefined}
      />
    );
    const isDefault = !row.analysis;
    if (!movable && !isDefault) return view;
    const topLevel = indent === 0;
    return (
      <ReorderSlot
        key={row.id}
        id={row.id}
        active={(!!dragIds && !dragIds.includes(row.id)) || (!!dragFolder && topLevel)}
        insert={insert}
        onInsert={(p) => { setInsert(p && isDefault ? { ...p, after: true } : p); setDropTarget(null); }}
        onDrop={(p) => (isDefault ? dropUnderDefault() : dropNextTo(p, folderOfId(row.id)))}
      >
        {view}
      </ReorderSlot>
    );
  };

  const scopeOptions: Array<{ id: AlertsListScope; label: string }> = [
    { id: 'symbol', label: symbol || 'This symbol' },
    { id: 'all', label: 'All' },
  ];
  // The list's own + comes straight after an open folder: push it clear of that folder's floating +
  const lastSegment = segments[segments.length - 1];
  const followsOpenFolder = lastSegment?.type === 'folder' && openFolderIds.includes(lastSegment.group.folder.id);
  const reorderable = !IS_DEMO && folderGroups.length + loose.filter((r) => r.analysis).length > 1;
  const empty = folders.length === 0 && (mine.length + withMe.length === 0 || (scope === 'symbol' && mine.length === 1 && withMe.length === 0));
  const leaving = dialog?.kind === 'delete' && dialog.row.shared && dialog.row.shared.myRole !== 'owner';

  return (
    <SidePanelShell>
      {/* Header — while selecting, the action bar */}
      {selecting ? (
        <div className="bg-(--color-hover-row)">
          <div className="flex items-center" style={{ padding: '7px 8px 7px 12px', gap: 6, minHeight: 41 }}>
            <span className="text-sm font-semibold text-(--color-text) flex-1">{ticked.length} selected</span>
            <Button variant="secondary" disabled={tickedMine.length === 0} onClick={() => setDialog({ kind: 'bulkShare' })} style={{ padding: '4px 10px' }}>Share</Button>
            <Button variant="ghost" disabled={tickedMine.length === 0} title="Move to folder" onClick={() => setDialog({ kind: 'move', ids: tickedMine.map((r) => r.id) })} style={{ padding: '4px 8px' }}>Move</Button>
            <Button variant="ghost" tone="danger" onClick={bulkDelete} style={{ padding: '4px 10px' }}>{tickedMine.length === 0 ? 'Leave' : 'Delete'}</Button>
            <Button variant="ghost" title="Stop selecting (Esc)" onClick={() => setChecked([])} style={{ padding: 6, border: 'none' }}>
              <XIcon size={12} />
            </Button>
          </div>
          {tickedOthers.length > 0 && tickedMine.length > 0 && (
            <div className="text-[11px] text-(--color-text-muted)" style={{ padding: '0 12px 7px', lineHeight: 1.4 }}>
              Share applies to your {tickedMine.length}. Delete removes your {tickedMine.length} and leaves {tickedOthers.length} shared with you.
            </div>
          )}
        </div>
      ) : (
      <div className="flex items-center" style={{ padding: '10px 12px', gap: 4 }}>
        <span className="text-sm font-semibold text-(--color-text) flex-1">Analyses</span>
        {myId !== null && !IS_DEMO && (
          <Button variant="ghost" onClick={() => setDialog({ kind: 'people' })} title="People you share with" style={{ padding: 6, border: 'none' }}>
            <UserIcon size={15} />
          </Button>
        )}
        {!IS_DEMO && (
          <Button variant="ghost" onClick={startNewFolder} title="New folder" style={{ padding: 6, border: 'none' }}>
            <FolderPlusIcon size={15} />
          </Button>
        )}
        {canCreate && (
          <Button variant="ghost" onClick={() => startNew()} title={`New ${symbol} analysis on the selected chart`} style={{ padding: '4px 8px', border: 'none' }}>
            + New
          </Button>
        )}
        <Button variant="ghost" onClick={() => setOpen(false)} title="Collapse analyses" style={{ padding: 6, border: 'none' }}>
          <ChevronRight size={12} />
        </Button>
      </div>
      )}

      {/* Scope chips */}
      <div className="flex items-center gap-1 border-b border-(--color-border)" style={{ padding: '0 12px 8px' }}>
        {scopeOptions.map((opt) => {
          const active = opt.id === scope;
          return (
            <Button
              key={opt.id}
              variant="ghost"
              onClick={() => { setScope(opt.id); setChecked([]); }}
              title={opt.id === 'symbol' ? 'Analyses of the selected chart\'s instrument' : 'Your analyses on every instrument'}
              className={`truncate ${optionState(active)}`}
              style={{ padding: '4px 10px', borderRadius: RADIUS.XL, border: 'none', maxWidth: 180 }}
            >
              {opt.label}
            </Button>
          );
        })}
      </div>

      {/* Rows */}
      <div className="group/list flex-1 min-h-0 overflow-y-auto scrollbar-thin" onContextMenu={(e) => openMenu(e)}>
        {(mine.length > 0 || folders.length > 0) && <div className={SECTION_LABEL} style={{ fontSize: 11, padding: '12px 12px 4px' }}>Mine</div>}
        {segments.map((segment, index) => {
          if (segment.type === 'run') {
            const atEnd = index === segments.length - 1;
            const last = segment.rows[segment.rows.length - 1];
            return (
              <div key={segment.rows[0].id} className="group/run" data-own-add={(canCreate && !atEnd) || undefined}>
                {segment.rows.map((r) => renderRow(r))}
                {canCreate && (
                  <div className="relative">
                    <div className={atEnd ? ADD_AT_END : ADD_IN_RUN} style={{ top: -19 }}>
                      <AddRowButton label={`New ${symbol} analysis here`} onClick={() => startNew(undefined, last.id)} />
                    </div>
                  </div>
                )}
              </div>
            );
          }
          const { folder, rows } = segment.group;
          const isOpen = openFolderIds.includes(folder.id);
          const share = sharedFolders.find((f) => f.id === folder.id);
          return (
            <ReorderSlot
              key={folder.id}
              id={folder.id}
              active={(!!dragFolder && dragFolder !== folder.id) || (!!dragIds && insert?.id === folder.id)}
              insert={insert}
              onInsert={setInsert}
              onDrop={(p) => dropNextTo(p, null)}
              onDragOverCapture={(e) => {
                const edge = folderEdge(folder.id, e);
                if (!edge) { if (dragIds && insert?.id === folder.id) setInsert(null); return; }
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = 'move';
                setDropTarget(null);
                if (insert?.id !== edge.id || insert.after !== edge.after) setInsert(edge);
              }}
              onDropCapture={(e) => {
                const edge = folderEdge(folder.id, e);
                if (!edge) return;
                e.preventDefault();
                e.stopPropagation();
                dropNextTo(edge, null);
              }}
              onContextMenu={(e) => openMenu(e, folder.id)}
              data-own-add
              className={`group/folder ${dragFolder === folder.id ? 'opacity-40' : ''}`}
            >
              <div {...dropArea(folder.id)} className={dropTarget === folder.id ? DROP_HIGHLIGHT : ''}>
              <div draggable={reorderable} onDragStart={(e) => startFolderDrag(folder.id, e)} onDragEnd={endDrag}>
                <AnalysisFolderRow
                  name={folder.name}
                  count={rows.length}
                  open={isOpen}
                  shared={share}
                  onToggle={() => toggleFolderOpen(folder.id)}
                  onNew={contract ? () => startNew(folder.id) : undefined}
                  onShare={myId !== null ? () => setDialog({ kind: 'shareFolder', id: folder.id }) : undefined}
                  onRename={() => setDialog({ kind: 'renameFolder', id: folder.id })}
                  onDelete={() => setDialog({ kind: 'deleteFolder', id: folder.id })}
                />
              </div>
              {isOpen && (
                <>
                {/* Guide line under the folder icon ties its analyses to it */}
                <div className="relative">
                  <span className="absolute z-[1] bg-(--color-border) pointer-events-none" style={{ left: 24, top: 0, bottom: 6, width: 1 }} />
                  {rows.map((r) => renderRow(r, 28))}
                </div>
                </>
              )}
              {/* Under the last item of an open folder; an empty folder gets it right under its name */}
              {canCreate && (isOpen || rows.length === 0) && (
                <div className="relative">
                  <div className={ADD_IN_FOLDER} style={{ top: -19 }}>
                    <AddRowButton label={`New ${symbol} analysis in this folder`} onClick={() => startNew(folder.id)} />
                  </div>
                </div>
              )}
              </div>
            </ReorderSlot>
          );
        })}
        <div {...dropArea(null)} className={dropTarget === OUT_OF_FOLDERS ? DROP_HIGHLIGHT : ''}>
          {draggingFromFolder && (
            <div className="text-[11px] text-(--color-text-muted) text-center border border-dashed border-(--color-border) rounded-md" style={{ margin: '6px 12px', padding: '8px 0' }}>
              Drop here to take it out of the folder
            </div>
          )}
          {canCreate && lastSegment?.type !== 'run' && (
            <div className={ADD_IN_LIST} style={{ paddingTop: followsOpenFolder ? 24 : 0, paddingBottom: 8 }}>
              <AddRowButton label={`New ${symbol} analysis`} onClick={() => startNew()} />
            </div>
          )}
        </div>
        {withMe.length > 0 && <div className={SECTION_LABEL} style={{ fontSize: 11, padding: '12px 12px 4px' }}>Shared with me</div>}
        {byOwner.map(([owner, rows]) => (
          <div key={owner}>
            {byOwner.length > 1 || rows.length > 1 || owner.includes(' · ') ? (
              <div className="text-[11px] text-(--color-text-muted) truncate" style={{ padding: '6px 12px 2px' }}>From {owner} ({rows.length})</div>
            ) : null}
            {rows.map((r) => renderRow(r))}
          </div>
        ))}
        {empty && (
          <div className="text-xs text-(--color-text-muted) text-center" style={{ padding: '20px 16px', lineHeight: 1.5 }}>
            {!contract && scope === 'symbol'
              ? 'Pick an instrument on the chart to see its analyses.'
              : scope === 'all'
                ? <>No analyses yet.<br />Click + to start a separate analysis.</>
                : <>Keep different ideas apart.<br />Click + to start a separate {symbol} analysis.</>}
          </div>
        )}
      </div>

      <SelectedAnalysisSection
        currentId={currentId}
        onShare={(id) => setDialog({ kind: 'share', id })}
        onShareCopy={() => { const def = mine.find((r) => r.id === currentId); if (def) startDuplicate(def, true); }}
      />

      {menu && (
        <AnalysesContextMenu
          x={menu.x}
          y={menu.y}
          items={[
            { label: 'New analysis', icon: <PlusIcon />, run: canCreate ? () => startNew(menu.folderId) : undefined },
            { label: 'New folder', icon: <FolderPlusIcon />, run: startNewFolder },
          ]}
          onClose={() => setMenu(null)}
        />
      )}

      {dialog?.kind === 'new' && contract && (
        <NameModal
          title={`New ${symbol} analysis`}
          initialName=""
          placeholder="e.g. Bear case"
          confirmLabel="Create"
          onSubmit={(name) => {
            const id = createAnalysis(contract, name);
            const { after } = dialog;
            if (after) {
              // Put it where the + was: under that row (under Default = first of everything else)
              const flat = flatOrder();
              const under = flat.includes(after);
              const target = under ? after : flat[0];
              if (target) setOrder(mergeOrder(order, moveInOrder([...flat, id], [id], target, under)));
            }
            void openAnalysisOnChart(selectedChart, id);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmModal
          title={leaving ? 'Leave analysis' : 'Delete analysis'}
          message={leaving
            ? <>Leave <b>{dialog.row.name}</b>? You'll need a new invite to see it again.</>
            : <>Delete <b>{dialog.row.name}</b> and its {dialog.count} drawing{dialog.count === 1 ? '' : 's'}{dialog.row.shared ? ' for everyone' : ''}? Charts showing it go back to {DEFAULT_ANALYSIS_NAME}. This can't be undone.</>}
          confirmLabel={leaving ? 'Leave' : 'Delete'}
          danger
          onDontAskAgain={dialog.row.shared ? undefined : () => useStore.getState().setConfirmAnalysisDelete(false)}
          onConfirm={() => void deleteRow(dialog.row)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'duplicate' && (
        <NameModal
          title={dialog.thenShare ? 'Share a copy' : 'Duplicate analysis'}
          initialName={`${dialog.row.name} copy`}
          confirmLabel={dialog.thenShare ? 'Create and share' : 'Duplicate'}
          onSubmit={(name) => { const { row, thenShare } = dialog; void duplicate(row, name, !!thenShare); }}
          onClose={() => setDialog((d) => (d?.kind === 'duplicate' ? null : d))}
        />
      )}
      {dialog?.kind === 'share' && <ShareAnalysisModal analysisId={dialog.id} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'bulkShare' && (
        <BulkShareModal
          ids={tickedMine.map((r) => r.id)}
          names={tickedMine.map((r) => r.name)}
          skippedCount={tickedOthers.length}
          onDone={() => setChecked([])}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'bulkDelete' && (
        <ConfirmModal
          title={tickedMine.length === 0 ? 'Leave analyses' : 'Delete analyses'}
          message={<>
            {tickedMine.length > 0 && <>Delete <b>{tickedMine.length}</b> {tickedMine.length === 1 ? 'analysis' : 'analyses'} and {tickedMine.length === 1 ? 'its' : 'their'} drawings{tickedMine.some((r) => r.shared) ? ' (shared ones for everyone)' : ''}. </>}
            {tickedOthers.length > 0 && <>Leave <b>{tickedOthers.length}</b> shared with you. </>}
            This can't be undone.
          </>}
          confirmLabel={tickedMine.length === 0 ? 'Leave' : 'Delete'}
          danger
          onDontAskAgain={ticked.every((r) => !r.shared) ? () => useStore.getState().setConfirmAnalysisDelete(false) : undefined}
          onConfirm={() => void runBulkDelete()}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'people' && <PeopleModal onClose={() => setDialog(null)} />}
      {dialog?.kind === 'newFolder' && (
        <NameModal
          title="New folder"
          initialName=""
          placeholder="e.g. Swing ideas"
          confirmLabel="Create"
          onSubmit={(name) => {
            const id = createFolder(name);
            if (dialog.thenMove?.length) void moveRows(dialog.thenMove, id);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'renameFolder' && (
        <NameModal
          title="Rename folder"
          initialName={folders.find((f) => f.id === dialog.id)?.name ?? ''}
          confirmLabel="Rename"
          onSubmit={(name) => { renameFolderEverywhere(dialog.id, name).catch((err) => showToast('error', "Couldn't rename", errorMessage(err))); }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'deleteFolder' && (() => {
        const group = folderGroups.find((g) => g.folder.id === dialog.id);
        const isShared = (sharedFolders.find((f) => f.id === dialog.id)?.members.length ?? 0) > 0;
        return (
          <ConfirmModal
            title="Delete folder"
            message={<>Delete the folder <b>{group?.folder.name}</b>? Its analyses aren't deleted; they move out of it.{isShared ? ' People it was shared with lose the analyses they got through it.' : ''}</>}
            confirmLabel="Delete folder"
            danger
            onConfirm={() => void deleteFolderRow(dialog.id)}
            onClose={() => setDialog(null)}
          />
        );
      })()}
      {dialog?.kind === 'shareFolder' && <ShareFolderModal folderId={dialog.id} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'move' && (() => {
        const rows = dialog.ids.map((id) => mine.find((r) => r.id === id)).filter(Boolean) as Row[];
        const folderIds = new Set(rows.map((r) => (r.shared ? r.shared.folderId : r.analysis?.folderId) ?? null));
        return (
          <MoveToFolderModal
            count={dialog.ids.length}
            current={folderIds.size === 1 ? [...folderIds][0] : undefined}
            onPick={(folderId) => void moveRows(dialog.ids, folderId)}
            onNewFolder={() => setDialog({ kind: 'newFolder', thenMove: dialog.ids })}
            onClose={() => setDialog((d) => (d?.kind === 'move' ? null : d))}
          />
        );
      })()}
      {dialog?.kind === 'newInFolder' && contract && (
        <NameModal
          title={`New ${symbol} analysis in "${folders.find((f) => f.id === dialog.folderId)?.name ?? ''}"`}
          initialName=""
          placeholder="e.g. Bear case"
          confirmLabel="Create"
          onSubmit={(name) => {
            const id = createAnalysis(contract, name);
            const folderId = dialog.folderId;
            toggleFolderOpen(folderId, true);
            void openAnalysisOnChart(selectedChart, id);
            moveAnalysisToFolder(id, folderId).catch((err) => showToast('error', "Couldn't share it with the folder's people", errorMessage(err)));
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </SidePanelShell>
  );
}
