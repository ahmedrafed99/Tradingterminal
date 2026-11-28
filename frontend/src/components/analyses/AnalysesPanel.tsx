import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../store/useStore';
import { selectActiveContract } from '../../store/chartSelectors';
import type { AlertsListScope } from '../../store/slices/layoutSlice';
import { RADIUS } from '../../constants/layout';
import { SECTION_LABEL, SELECTED_TEXT } from '../../constants/styles';
import { IS_DEMO } from '../../adapters/demo/index';
import {
  DEFAULT_ANALYSIS_NAME, defaultAnalysisId, drawingAnalysisId, instrumentKeyOf, instrumentLabel,
  isDefaultAnalysisId, paneAnalysisId, personColor, type Analysis, type SharedAnalysis,
} from '../../analyses/analysisScope';
import { analysisService } from '../../services/analysisService';
import { applyAnalysis, leaveOrDelete, shareAnalysis } from '../../analyses/sharedSync';
import { showToast, errorMessage } from '../../utils/toast';
import { openAnalysisOnChart } from './analysisActions';
import { ShareAnalysisModal } from './ShareAnalysisModal';
import { SidePanelShell } from '../side-panel/SidePanelShell';
import { Button } from '../shared/Button';
import { Toggle } from '../shared/Toggle';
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
  | { kind: 'new' }
  | { kind: 'delete'; row: Row; count: number }
  | { kind: 'share'; id: string }
  | { kind: 'duplicate'; row: Row; thenShare?: boolean }
  | { kind: 'bulkShare' }
  | { kind: 'bulkDelete' }
  | { kind: 'people' };

const ROLE_LABEL = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' } as const;

function rowSubtitle(row: Row, count: number, myId: number | null): string {
  const n = `${count} drawing${count === 1 ? '' : 's'}`;
  if (!row.analysis) return n;
  const s = row.shared;
  if (!s) return `Private · ${n}`;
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

      {shared && (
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
  const [dialog, setDialog] = useState<Dialog | null>(null);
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

  const { mine, withMe } = useMemo(() => {
    const toRow = (a: Analysis, shared?: SharedAnalysis): Row => ({ id: a.id, name: a.name, symbol: instrumentLabel(a.contract), contract: a.contract, analysis: a, shared });
    const all: Row[] = [...analyses.map((a) => toRow(a)), ...sharedAnalyses.map((a) => toRow(a, a))]
      .filter((r) => scope === 'all' || r.analysis!.instrumentKey === key)
      .sort((a, b) => (scope === 'all' ? a.symbol.localeCompare(b.symbol) : 0) || a.analysis!.createdAt - b.analysis!.createdAt);
    const own = all.filter((r) => !r.shared || r.shared.ownerId === myId);
    const others = all.filter((r) => r.shared && r.shared.ownerId !== myId);
    const def: Row[] = scope === 'symbol' && key && contract ? [{ id: defaultAnalysisId(key), name: DEFAULT_ANALYSIS_NAME, symbol, contract }] : [];
    return { mine: [...def, ...own], withMe: others };
  }, [analyses, sharedAnalyses, scope, key, symbol, contract, myId]);

  // "Shared with me", grouped by who shared
  const byOwner = useMemo(() => {
    const groups = new Map<string, Row[]>();
    for (const r of withMe) {
      const owner = r.shared!.members.find((m) => m.role === 'owner')?.email ?? 'someone';
      groups.set(owner, [...(groups.get(owner) ?? []), r]);
    }
    return [...groups.entries()];
  }, [withMe]);

  // Rows in screen order that can be ticked; ticks outside the list (scope switch, deleted) are dropped
  const selectable = useMemo(() => [...mine, ...byOwner.flatMap(([, rows]) => rows)].filter((r) => r.analysis), [mine, byOwner]);
  const ticked = selectable.filter((r) => checked.includes(r.id));
  const selecting = ticked.length > 0;

  useEffect(() => {
    if (!selecting) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setChecked([]); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selecting]);

  if (!open) return null;

  function startNew() {
    if (myId === null) { openAuthModal(); return; }
    setDialog({ kind: 'new' });
  }

  function startDuplicate(row: Row, thenShare = false) {
    if (myId === null) { openAuthModal(); return; }
    setDialog({ kind: 'duplicate', row, thenShare });
  }

  async function duplicate(row: Row, name: string, thenShare: boolean) {
    const id = createCopy(row.id, row.contract, name);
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

  const renderRow = (row: Row) => {
    const role = row.shared?.myRole;
    return (
      <AnalysisRow
        key={row.id}
        row={row}
        current={row.id === currentId}
        selecting={selecting}
        checked={checked.includes(row.id)}
        onCheck={row.analysis && !IS_DEMO && myId !== null ? (range) => toggleCheck(row.id, range) : undefined}
        subtitle={rowSubtitle(row, counts.get(row.id) ?? 0, myId)}
        onOpen={() => { void openAnalysisOnChart(selectedChart, row.id, row.analysis); }}
        onDuplicate={IS_DEMO ? undefined : () => startDuplicate(row)}
        onShare={!IS_DEMO && myId !== null && row.analysis && (!row.shared || role === 'owner') ? () => void shareRow(row) : undefined}
        onRename={row.analysis && role !== 'viewer' ? (name) => void renameRow(row, name) : undefined}
        onDelete={row.analysis ? () => {
          // Private ones can skip the question ("Don't ask again"); shared delete / leave always asks
          if (!row.shared && !useStore.getState().confirmAnalysisDelete) { void deleteRow(row); return; }
          setDialog({ kind: 'delete', row, count: counts.get(row.id) ?? 0 });
        } : undefined}
        deleteLabel={role && role !== 'owner' ? 'Leave' : 'Delete'}
      />
    );
  };

  const scopeOptions: Array<{ id: AlertsListScope; label: string }> = [
    { id: 'symbol', label: symbol || 'This symbol' },
    { id: 'all', label: 'All' },
  ];
  const empty = mine.length + withMe.length === 0 || (scope === 'symbol' && mine.length === 1 && withMe.length === 0);
  const leaving = dialog?.kind === 'delete' && dialog.row.shared && dialog.row.shared.myRole !== 'owner';

  return (
    <SidePanelShell>
      {/* Header — while selecting, the action bar */}
      {selecting ? (
        <div className="bg-(--color-hover-row)">
          <div className="flex items-center" style={{ padding: '7px 8px 7px 12px', gap: 6, minHeight: 41 }}>
            <span className="text-sm font-semibold text-(--color-text) flex-1">{ticked.length} selected</span>
            <Button variant="secondary" disabled={tickedMine.length === 0} onClick={() => setDialog({ kind: 'bulkShare' })} style={{ padding: '4px 10px' }}>Share</Button>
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
        {contract && !IS_DEMO && (
          <Button variant="ghost" onClick={startNew} title={`New ${symbol} analysis on the selected chart`} style={{ padding: '4px 8px', border: 'none' }}>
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
              className={`truncate ${active ? SELECTED_TEXT : ''}`}
              style={{ padding: '4px 10px', borderRadius: RADIUS.XL, border: 'none', maxWidth: 180, background: active ? 'var(--color-border)' : 'transparent' }}
            >
              {opt.label}
            </Button>
          );
        })}
      </div>

      {/* Rows */}
      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin">
        {mine.length > 0 && <div className={SECTION_LABEL} style={{ fontSize: 11, padding: '12px 12px 4px' }}>Mine</div>}
        {mine.map(renderRow)}
        {withMe.length > 0 && <div className={SECTION_LABEL} style={{ fontSize: 11, padding: '12px 12px 4px' }}>Shared with me</div>}
        {byOwner.map(([owner, rows]) => (
          <div key={owner}>
            {byOwner.length > 1 || rows.length > 1 ? (
              <div className="text-[11px] text-(--color-text-muted) truncate" style={{ padding: '6px 12px 2px' }}>From {owner} ({rows.length})</div>
            ) : null}
            {rows.map(renderRow)}
          </div>
        ))}
        {empty && (
          <div className="text-xs text-(--color-text-muted) text-center" style={{ padding: '20px 16px', lineHeight: 1.5 }}>
            {!contract && scope === 'symbol'
              ? 'Pick an instrument on the chart to see its analyses.'
              : scope === 'all'
                ? <>No analyses yet.<br />Click + New to start a separate analysis.</>
                : <>Keep different ideas apart.<br />Click + New to start a separate {symbol} analysis.</>}
          </div>
        )}
      </div>

      <SelectedAnalysisSection
        currentId={currentId}
        onShare={(id) => setDialog({ kind: 'share', id })}
        onShareCopy={() => { const def = mine.find((r) => r.id === currentId); if (def) startDuplicate(def, true); }}
      />

      {dialog?.kind === 'new' && contract && (
        <NameModal
          title={`New ${symbol} analysis`}
          initialName=""
          placeholder="e.g. Bear case"
          confirmLabel="Create"
          onSubmit={(name) => {
            const id = createAnalysis(contract, name);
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
    </SidePanelShell>
  );
}
