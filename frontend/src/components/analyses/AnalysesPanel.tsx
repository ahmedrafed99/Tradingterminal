import { useMemo, useState } from 'react';
import { useStore } from '../../store/useStore';
import { selectActiveContract } from '../../store/chartSelectors';
import type { AlertsListScope } from '../../store/slices/layoutSlice';
import { RADIUS } from '../../constants/layout';
import { SECTION_LABEL, SELECTED_TEXT } from '../../constants/styles';
import { IS_DEMO } from '../../adapters/demo/index';
import {
  DEFAULT_ANALYSIS_NAME, defaultAnalysisId, drawingAnalysisId, instrumentKeyOf, instrumentLabel,
  paneAnalysisId, type Analysis,
} from '../../analyses/analysisScope';
import { openAnalysisOnChart } from './analysisActions';
import { SidePanelShell } from '../side-panel/SidePanelShell';
import { Button } from '../shared/Button';
import { NameModal } from '../shared/NameModal';
import { ConfirmModal } from '../shared/ConfirmModal';
import { ChevronRight } from '../icons/ChevronRight';
import { PencilIcon } from '../icons/PencilIcon';
import { TrashIcon } from '../icons/TrashIcon';
import { SymbolLogo } from '../shared/SymbolLogo';
import { coinLogoUrl } from '../../constants/viewOnly';
import type { Contract } from '../../services/marketDataService';

interface Row {
  id: string;
  name: string;
  symbol: string;
  contract: Contract;
  analysis?: Analysis; // missing = a Default analysis
}

type Dialog = { kind: 'new' } | { kind: 'rename'; analysis: Analysis } | { kind: 'delete'; analysis: Analysis; count: number };

function AnalysisRow({ row, current, count, onOpen, onRename, onDelete }: {
  row: Row;
  current: boolean;
  count: number;
  onOpen: () => void;
  onRename?: () => void;
  onDelete?: () => void;
}) {
  return (
    <div
      onClick={onOpen}
      className={`group relative flex items-center cursor-pointer transition-colors ${current ? 'bg-(--color-accent)/12' : 'hover:bg-(--color-hover-row)'}`}
      style={{ padding: '8px 12px', gap: 10 }}
      title={current ? 'Shown on the selected chart' : 'Show on the selected chart'}
    >
      {current && <span className="absolute left-0 bg-(--color-accent)" style={{ top: 6, bottom: 6, width: 2, borderRadius: 2 }} />}
      <SymbolLogo src={coinLogoUrl(row.contract.base)} label={row.contract.base ?? row.symbol} size={24} />
      <div className="flex-1 min-w-0">
        <div className="text-xs font-medium text-(--color-text) truncate">{row.name}</div>
        <div className="text-[11px] text-(--color-text-muted)" style={{ marginTop: 2 }}>
          {count} drawing{count === 1 ? '' : 's'}{current ? ' · on selected chart' : ''}
        </div>
      </div>
      {(onRename || onDelete) && (
        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
          {onRename && (
            <Button variant="ghost" title="Rename" onClick={(e) => { e.stopPropagation(); onRename(); }} className="bg-(--color-surface)" style={{ padding: 5, border: 'none' }}>
              <PencilIcon size={13} />
            </Button>
          )}
          {onDelete && (
            <Button variant="ghost" tone="danger" title="Delete" onClick={(e) => { e.stopPropagation(); onDelete(); }} className="bg-(--color-surface)" style={{ padding: 5, border: 'none' }}>
              <TrashIcon size={13} />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Analyses side panel (right edge): separate analyses per instrument (docs/shared/analyses/).
 * Follows the selected chart: clicking an analysis shows it there.
 */
export function AnalysesPanel() {
  const open = useStore((s) => s.analysesPanelOpen);
  const setOpen = useStore((s) => s.setAnalysesPanelOpen);
  const scope = useStore((s) => s.analysesListScope);
  const setScope = useStore((s) => s.setAnalysesListScope);
  const analyses = useStore((s) => s.analyses);
  const drawings = useStore((s) => s.drawings);
  const selectedChart = useStore((s) => s.selectedChart);
  const currentId = useStore((s) => paneAnalysisId(s.chartPanes[s.selectedChart], s.analyses));
  const contract = useStore(selectActiveContract);
  const signedIn = useStore((s) => s.user != null);
  const openAuthModal = useStore((s) => s.openAuthModal);
  const createAnalysis = useStore((s) => s.createAnalysis);
  const renameAnalysis = useStore((s) => s.renameAnalysis);
  const deleteAnalysis = useStore((s) => s.deleteAnalysis);
  const [dialog, setDialog] = useState<Dialog | null>(null);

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

  const rows: Row[] = useMemo(() => {
    const own = (a: Analysis): Row => ({ id: a.id, name: a.name, symbol: instrumentLabel(a.contract), contract: a.contract, analysis: a });
    if (scope === 'all') {
      return [...analyses].sort((a, b) => instrumentLabel(a.contract).localeCompare(instrumentLabel(b.contract)) || a.createdAt - b.createdAt).map(own);
    }
    if (!key || !contract) return [];
    return [
      { id: defaultAnalysisId(key), name: DEFAULT_ANALYSIS_NAME, symbol, contract },
      ...analyses.filter((a) => a.instrumentKey === key).sort((a, b) => a.createdAt - b.createdAt).map(own),
    ];
  }, [analyses, scope, key, symbol, contract]);

  if (!open) return null;

  function startNew() {
    if (!signedIn) { openAuthModal(); return; }
    setDialog({ kind: 'new' });
  }

  const scopeOptions: Array<{ id: AlertsListScope; label: string }> = [
    { id: 'symbol', label: symbol || 'This symbol' },
    { id: 'all', label: 'All' },
  ];

  return (
    <SidePanelShell>
      {/* Header */}
      <div className="flex items-center" style={{ padding: '10px 12px', gap: 4 }}>
        <span className="text-sm font-semibold text-(--color-text) flex-1">Analyses</span>
        {contract && !IS_DEMO && (
          <Button variant="ghost" onClick={startNew} title={`New ${symbol} analysis on the selected chart`} style={{ padding: '4px 8px', border: 'none' }}>
            + New
          </Button>
        )}
        <Button variant="ghost" onClick={() => setOpen(false)} title="Collapse analyses" style={{ padding: 6, border: 'none' }}>
          <ChevronRight size={12} />
        </Button>
      </div>

      {/* Scope chips */}
      <div className="flex items-center gap-1 border-b border-(--color-border)" style={{ padding: '0 12px 8px' }}>
        {scopeOptions.map((opt) => {
          const active = opt.id === scope;
          return (
            <Button
              key={opt.id}
              variant="ghost"
              onClick={() => setScope(opt.id)}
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
        {rows.length > 0 && <div className={SECTION_LABEL} style={{ fontSize: 11, padding: '12px 12px 4px' }}>Mine</div>}
        {rows.map((row) => (
          <AnalysisRow
            key={row.id}
            row={row}
            current={row.id === currentId}
            count={counts.get(row.id) ?? 0}
            onOpen={() => { void openAnalysisOnChart(selectedChart, row.id, row.analysis); }}
            onRename={row.analysis ? () => setDialog({ kind: 'rename', analysis: row.analysis! }) : undefined}
            onDelete={row.analysis ? () => setDialog({ kind: 'delete', analysis: row.analysis!, count: counts.get(row.id) ?? 0 }) : undefined}
          />
        ))}
        {(rows.length === 0 || (scope === 'symbol' && rows.length === 1)) && (
          <div className="text-xs text-(--color-text-muted) text-center" style={{ padding: '20px 16px', lineHeight: 1.5 }}>
            {!contract && scope === 'symbol'
              ? 'Pick an instrument on the chart to see its analyses.'
              : scope === 'all'
                ? <>No analyses yet.<br />Click + New to start a separate analysis.</>
                : <>Keep different ideas apart.<br />Click + New to start a separate {symbol} analysis.</>}
          </div>
        )}
      </div>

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
      {dialog?.kind === 'rename' && (
        <NameModal
          title="Rename analysis"
          initialName={dialog.analysis.name}
          confirmLabel="Rename"
          onSubmit={(name) => renameAnalysis(dialog.analysis.id, name)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmModal
          title="Delete analysis"
          message={<>Delete <b>{dialog.analysis.name}</b> and its {dialog.count} drawing{dialog.count === 1 ? '' : 's'}? Charts showing it go back to {DEFAULT_ANALYSIS_NAME}. This can't be undone.</>}
          confirmLabel="Delete"
          danger
          onConfirm={() => deleteAnalysis(dialog.analysis.id)}
          onClose={() => setDialog(null)}
        />
      )}
    </SidePanelShell>
  );
}
