import { lazy, Suspense, useState, useRef, useEffect, useCallback } from 'react';
import { StrategyLabView } from '../backtest/StrategyLabView';
import { useIsAdmin } from '../../hooks/useIsAdmin';
import { useStore } from '../../store/useStore';
import { TimeframePicker } from '../shared/TimeframePicker';
import { Popover } from '../shared/Popover';
import { InstrumentSelectorPopover } from '../InstrumentSelectorPopover';
import { SettingsIcon } from '../icons/SettingsIcon';
import { AccountMenu } from '../auth/AccountMenu';
import { getChartEntry, type ChartEntry, type ScreenshotOptions } from './screenshot/chartRegistry';
import { addTimeBanner } from './screenshot/addTimeBanner';
import { ClockMenu } from './toolbar/ClockMenu';
import { COLOR_BG, COLOR_BORDER } from '../../constants/colors';
import { paintOverlays } from './screenshot/paintOverlays';
import { useRecording } from './recording/useRecording';
import { RecordingIndicator } from './recording/RecordingIndicator';
import { CHART_ICON_SIZE, RADIUS, SHADOW, Z } from '../../constants/layout';
import { MarketDepthSettingsPopover } from './toolbar/MarketDepthSettingsPopover';
import { LayoutPicker } from './toolbar/LayoutPicker';
import { LayoutTemplatesMenu } from '../layoutTemplates/LayoutTemplatesMenu';
import { useLayoutTemplatesAvailable } from '../../hooks/useLayoutTemplatesAvailable';
import { useShellPart } from '../../hooks/useShellLayout';
import { selectActiveTimeframe, selectVisibleChartCount } from '../../store/chartSelectors';
import type { Timeframe } from '../../store/useStore';
import { SearchInput } from '../shared/SearchInput';
import { useChartIndicators, OPEN_DOM_SETTINGS_EVENT, OPEN_STUDY_SETTINGS_EVENT, type StudySettingsTarget, type ChartIndicator } from './indicators/useChartIndicators';
import { StudySettingsPopover } from './indicators/StudySettingsPopover';
import { PlusIcon } from '../icons/PlusIcon';
import { useReplayStore } from './replay/replayStore';
import { Button } from '../shared/Button';
import { SELECTED_COLOR, SELECTED_TEXT } from '../../constants/styles';
import { TrashIcon } from '../icons/TrashIcon';

const SnapshotPreview = lazy(() => import('./screenshot/SnapshotPreview').then(m => ({ default: m.SnapshotPreview })));


/** Indicators button + popup. `defaultOpen` is for the dev dialog gallery. */
export function IndicatorsPopover({ defaultOpen = false }: { defaultOpen?: boolean } = {}) {
  // Indicators apply to the selected chart
  const selectedChart = useStore((s) => s.selectedChart);
  const indicators = useChartIndicators(selectedChart);

  const [open, setOpen] = useState(defaultOpen);
  const [domSettingsOpen, setDomSettingsOpen] = useState(false);
  const [studySettings, setStudySettings] = useState<StudySettingsTarget | null>(null);
  const [query, setQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Focus search when popover opens; clear on close
  useEffect(() => {
    if (open) {
      setTimeout(() => searchInputRef.current?.focus(), 50);
    } else {
      setQuery('');
    }
  }, [open]);

  // Allow other parts of the app to open DOM settings directly
  useEffect(() => {
    const handler = () => setDomSettingsOpen(true);
    window.addEventListener(OPEN_DOM_SETTINGS_EVENT, handler);
    return () => window.removeEventListener(OPEN_DOM_SETTINGS_EVENT, handler);
  }, []);

  // Study settings (from the legend or this popup)
  useEffect(() => {
    const handler = (e: Event) => setStudySettings((e as CustomEvent<StudySettingsTarget>).detail);
    window.addEventListener(OPEN_STUDY_SETTINGS_EVENT, handler);
    return () => window.removeEventListener(OPEN_STUDY_SETTINGS_EVENT, handler);
  }, []);

  const filtered = query.trim()
    ? indicators.filter((ind) => `${ind.label} ${ind.category}`.toLowerCase().includes(query.toLowerCase()))
    : indicators;
  // Sections in catalog order
  const groups: { category: string; items: ChartIndicator[] }[] = [];
  for (const ind of filtered) {
    const g = groups.find((x) => x.category === ind.category);
    if (g) g.items.push(ind); else groups.push({ category: ind.category, items: [ind] });
  }

  return (
    <div className="relative self-stretch flex items-center">
      {/* Trigger */}
      <button
        onClick={() => setOpen((o) => !o)}
        className="h-full flex items-center gap-1 text-xs font-medium rounded text-(--color-text) hover:bg-(--color-border) transition-colors"
        style={{ paddingLeft: 12, paddingRight: 12 }}
        title="Indicators"
      >
        <svg width={CHART_ICON_SIZE} height={CHART_ICON_SIZE} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ position: 'relative', top: -1 }}>
          <path d="M3 3v18h18" />
          <path d="M7 16l4-8 4 4 5-10" />
        </svg>
        Indicators
      </button>

      {open && (
        <Popover title="Indicators" onClose={() => setOpen(false)} width={460}>
          {/* Search input */}
          <div style={{ padding: '12px 16px 8px' }}>
            <SearchInput ref={searchInputRef} value={query} onChange={setQuery} placeholder="Search indicators..." />
          </div>

          {/* Indicator list, grouped by section */}
          <div className="overflow-y-auto scrollbar-hidden" style={{ padding: '4px 8px 8px', minHeight: 80, maxHeight: '60vh' }}>
            {filtered.length === 0 && (
              <div className="px-3 py-6 text-[13px] text-(--color-text-muted) text-center">No results</div>
            )}
            {groups.map((g) => (
              <div key={g.category}>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-(--color-text-muted) select-none" style={{ padding: '10px 12px 4px' }}>
                  {g.category}
                </div>
                {g.items.map((ind) => (
                  <IndicatorRow key={ind.id} ind={ind} />
                ))}
              </div>
            ))}
          </div>
        </Popover>
      )}

      {domSettingsOpen && (
        <MarketDepthSettingsPopover onClose={() => setDomSettingsOpen(false)} />
      )}

      {studySettings && (
        <StudySettingsPopover
          key={studySettings.uid}
          chartIndex={studySettings.chartIndex}
          uid={studySettings.uid}
          onClose={() => setStudySettings(null)}
        />
      )}
    </div>
  );
}


const ROW_ICON_BUTTON: React.CSSProperties = { padding: 3, border: 'none', borderRadius: RADIUS.SM };
const ROW_ACTIONS_HEIGHT = 24;
const ADD_PILL: React.CSSProperties = { padding: '2px 9px 2px 7px', border: 'none', borderRadius: RADIUS.PILL, gap: 4 };

/**
 * One row of the Indicators popup. Click the row to add the indicator (studies:
 * each click adds another copy) or, for the chart's built-in ones (Market Depth,
 * Bid/Ask, Volume), to turn it on / off. Indicators on the chart have an orange
 * name. Hover shows a bin (removes every copy) and a "+ Add" pill (studies: add
 * another; built-ins: turn on), right-aligned with "+ Add" always rightmost;
 * settings open from the indicator's row in the chart legend.
 */
function IndicatorRow({ ind }: { ind: ChartIndicator }) {
  const isStudy = !!ind.addAnother;
  const onRowClick = () => (isStudy ? ind.addAnother?.() : ind.setEnabled(!ind.enabled));
  const stop = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn(); };
  const canAdd = isStudy || !ind.enabled;

  return (
    <div
      className="group flex items-center transition-colors rounded-lg cursor-pointer select-none hover:bg-(--color-hover-soft)"
      style={{ padding: '7px 12px', minHeight: 36 }}
      onClick={onRowClick}
    >
      <span className={`flex-1 text-[13px] ${ind.enabled ? SELECTED_TEXT : 'text-(--color-text)'}`}>
        {ind.label}
        {(ind.count ?? 0) > 1 && <span className="text-(--color-text-muted)" style={{ marginLeft: 6 }}>×{ind.count}</span>}
      </span>

      <span className="flex items-center gap-1.5" style={{ height: ROW_ACTIONS_HEIGHT }}>
        {ind.enabled && (
          <Button variant="ghost" tone="danger" style={ROW_ICON_BUTTON} className="invisible group-hover:visible" title={(ind.count ?? 0) > 1 ? 'Remove all from chart' : 'Remove from chart'} onClick={stop(() => ind.setEnabled(false))}>
            <TrashIcon size={15} />
          </Button>
        )}
        {canAdd && (
          <Button
            variant="ghost"
            style={ADD_PILL}
            className="invisible group-hover:visible bg-(--color-hover-toolbar)! text-(--color-text-bright)! hover:bg-(--color-text-dim)!"
            onClick={stop(() => (isStudy ? ind.addAnother?.() : ind.setEnabled(true)))}
          >
            <PlusIcon size={11} />
            Add
          </Button>
        )}
      </span>
    </div>
  );
}


/** Bar replay on/off for the selected chart (see chart/replay/). */
function ReplayButton() {
  const selectedChart = useStore((s) => s.selectedChart);
  const replayChart = useReplayStore((s) => s.chartId);
  const on = replayChart !== null;
  const toggle = () => {
    const replay = useReplayStore.getState();
    if (on) replay.exit();
    else replay.pick(selectedChart);
  };
  return (
    <Button
      variant="ghost"
      onClick={toggle}
      className="h-full flex items-center gap-1 text-xs font-medium hover:bg-(--color-border)"
      // inline color: the ghost variant's own text colour classes would win over a class here
      style={{ border: 'none', paddingLeft: 12, paddingRight: 12, fontSize: undefined, color: on ? SELECTED_COLOR : undefined }}
      title={on ? 'Exit bar replay' : 'Bar replay'}
    >
      <svg width={CHART_ICON_SIZE} height={CHART_ICON_SIZE} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 12a9 9 0 1 0 3-6.7" />
        <path d="M3 4v5h5" />
        <path d="M10 9l5 3-5 3z" />
      </svg>
      Replay
    </Button>
  );
}

function StrategyButton() {
  const open    = useStore((s) => s.backtestOpen);
  const setOpen = useStore((s) => s.setBacktestOpen);
  const isAdmin = useIsAdmin();
  if (!isAdmin) return null;
  return (
    <button
      onClick={() => setOpen(!open)}
      className={`h-full flex items-center gap-1 text-xs font-medium rounded transition-colors hover:bg-(--color-border) ${open ? 'text-(--color-accent)' : 'text-(--color-text)'}`}
      style={{ paddingLeft: 12, paddingRight: 12 }}
      title="Strategy Lab"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
      </svg>
      Strategy
    </button>
  );
}

export function ChartToolbar() {
  const isAdmin = useIsAdmin();
  const pinnedTimeframes = useStore((s) => s.pinnedTimeframes);
  const customTimeframes = useStore((s) => s.customTimeframes);
  const pinTimeframe = useStore((s) => s.pinTimeframe);
  const unpinTimeframe = useStore((s) => s.unpinTimeframe);
  const addCustomTimeframe = useStore((s) => s.addCustomTimeframe);
  const removeCustomTimeframe = useStore((s) => s.removeCustomTimeframe);
  // Selection-aware timeframe: routes to the selected chart
  const timeframe = useStore(selectActiveTimeframe);
  const setTimeframe = useCallback((tf: Timeframe) => {
    const s = useStore.getState();
    s.setChartTimeframe(s.selectedChart, tf);
  }, []);

  const connected = useStore((s) => s.connected);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const layoutTemplatesAvailable = useLayoutTemplatesAvailable();
  const showLayoutTemplates = useShellPart('layouts', layoutTemplatesAvailable);
  const topBarVisible = useShellPart('topBar', connected);


  // Screenshot state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const cameraRef = useRef<HTMLDivElement>(null);

  // Recording state
  const selectedChart = useStore((s) => s.selectedChart);
  const { isRecording, elapsed, start: startRecording, stop: stopRecording } = useRecording();

  // Click outside to close camera dropdown
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (cameraRef.current && !cameraRef.current.contains(e.target as Node)) {
        setCameraOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  /** Take a screenshot of a single chart entry, painting PriceLevelLine instances onto the canvas */
  function screenshotEntry(entry: ChartEntry, options: ScreenshotOptions): HTMLCanvasElement {
    if (entry.primitive && !options.showDrawings) entry.primitive.visible = false;
    if (entry.tradeZonePrimitive && !options.showTrades) entry.tradeZonePrimitive.visible = false;
    for (const e of entry.orderEntriesRef.current) {
      if (e.meta.kind === 'phantom-bracket' || !options.showPositions) e.line.visible = false;
    }
    for (const l of entry.previewLinesRef.current) l.visible = false;

    const canvas = entry.chart.takeScreenshot(true);

    if (entry.primitive && !options.showDrawings) entry.primitive.visible = true;
    if (entry.tradeZonePrimitive && !options.showTrades) entry.tradeZonePrimitive.visible = true;
    for (const e of entry.orderEntriesRef.current) {
      if (e.meta.kind === 'phantom-bracket' || !options.showPositions) e.line.visible = true;
    }
    for (const l of entry.previewLinesRef.current) l.visible = true;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      const plotWidth = entry.chart.timeScale().width();
      const cssWidth = entry.containerEl?.clientWidth ?? canvas.width;
      const dpr = canvas.width / cssWidth;
      if (dpr !== 1) ctx.scale(dpr, dpr);
      paintOverlays(ctx, entry, plotWidth, canvas.height / dpr, cssWidth);
    }

    return canvas;
  }

  /** Screenshot of every chart on screen, composited at their on-screen positions. */
  const captureChartCanvas = useCallback((options: ScreenshotOptions): HTMLCanvasElement | null => {
    const count = selectVisibleChartCount(useStore.getState());
    const shots: { canvas: HTMLCanvasElement; rect: DOMRect }[] = [];
    for (let i = 0; i < count; i++) {
      const entry = getChartEntry(String(i));
      if (!entry?.containerEl) continue;
      shots.push({ canvas: screenshotEntry(entry, options), rect: entry.containerEl.getBoundingClientRect() });
    }
    if (shots.length === 0) return null;
    if (shots.length === 1) return shots[0].canvas;

    // Scale from CSS px to canvas px (all charts share the device pixel ratio)
    const dpr = shots[0].canvas.width / shots[0].rect.width;
    const left = Math.min(...shots.map((s) => s.rect.left));
    const top = Math.min(...shots.map((s) => s.rect.top));
    const right = Math.max(...shots.map((s) => s.rect.right));
    const bottom = Math.max(...shots.map((s) => s.rect.bottom));

    const chartCanvas = document.createElement('canvas');
    chartCanvas.width = Math.round((right - left) * dpr);
    chartCanvas.height = Math.round((bottom - top) * dpr);
    const ctx = chartCanvas.getContext('2d')!;
    // Gaps between charts show the divider color
    ctx.fillStyle = COLOR_BORDER;
    ctx.fillRect(0, 0, chartCanvas.width, chartCanvas.height);
    for (const s of shots) {
      const x = Math.round((s.rect.left - left) * dpr);
      const y = Math.round((s.rect.top - top) * dpr);
      ctx.fillStyle = COLOR_BG;
      ctx.fillRect(x, y, s.canvas.width, s.canvas.height);
      ctx.drawImage(s.canvas, x, y);
    }
    return chartCanvas;
  }, []);

  async function handleCopyChartImage() {
    const canvas = captureChartCanvas({ showDrawings: true, showPositions: true, showTrades: true });
    if (!canvas) return;
    setCameraOpen(false);
    try {
      const final = addTimeBanner(canvas);
      await navigator.clipboard.write([
        new ClipboardItem({
          'image/png': new Promise((resolve) => {
            final.toBlob((blob) => resolve(blob!), 'image/png');
          }),
        }),
      ]);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API may be blocked — non-critical
    }
  }

  function handleCustomSnapshot() {
    setCameraOpen(false);
    setSnapshotOpen(true);
  }

  async function handleToggleRecording() {
    if (isRecording) {
      await stopRecording();
    } else {
      const withMic = localStorage.getItem('recording-mic-enabled') === 'true';
      await startRecording(String(selectedChart), { withMic });
    }
  }


  return (
    <div className="flex items-center gap-2 px-4 bg-(--color-panel) border-b border-(--color-border)" style={{ paddingTop: '7px', paddingBottom: '7px' }}>
      <InstrumentSelectorPopover />

      {/* Timeframe picker */}
      <TimeframePicker
        value={timeframe}
        onChange={setTimeframe}
        pinnedTimeframes={pinnedTimeframes}
        onPin={pinTimeframe}
        onUnpin={unpinTimeframe}
        customTimeframes={customTimeframes}
        onAddCustom={addCustomTimeframe}
        onRemoveCustom={removeCustomTimeframe}
      />


      {/* Indicators */}
      <IndicatorsPopover />

      {/* Bar replay */}
      <ReplayButton />

      {/* Strategy */}
      <StrategyButton />

      {/* Spacer */}
      <div className="flex-1" />

      {/* Right icon group — flush hit areas */}
      <div className="flex items-stretch self-stretch">

      {/* Saved layout templates (signed-in only) + chart layout picker */}
      {showLayoutTemplates && (
        // Held from last time: not usable until the sign-in is confirmed
        <div className="contents" inert={!layoutTemplatesAvailable}><LayoutTemplatesMenu /></div>
      )}
      <LayoutPicker />

      {/* Screenshot button */}
      <div ref={cameraRef} className="relative self-stretch flex items-center">
        <button
          onClick={() => setCameraOpen((o) => !o)}
          className={`h-full flex items-center justify-center rounded hover:bg-(--color-border) transition-colors ${copied ? 'text-green-400' : 'text-(--color-text)'}`}
          style={{ paddingLeft: 12, paddingRight: 12 }}
          title="Chart screenshot"
        >
          {copied ? (
            <svg width={CHART_ICON_SIZE} height={CHART_ICON_SIZE} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M20 6L9 17l-5-5" />
            </svg>
          ) : (
            <svg width={CHART_ICON_SIZE} height={CHART_ICON_SIZE} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
          )}
        </button>

        {cameraOpen && (
          <div
            className="absolute top-full right-0 mt-1.5 bg-(--color-panel) border border-(--color-border)/60 rounded-xl animate-dropdown-in"
            style={{ zIndex: Z.DROPDOWN, boxShadow: SHADOW.XXL, padding: '6px' }}
          >
            <button
              onClick={handleCopyChartImage}
              className="w-full flex items-center gap-2.5 text-xs text-(--color-text) hover:bg-(--color-hover-soft) transition-colors rounded-lg"
              style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}
            >
              <svg width={CHART_ICON_SIZE} height={CHART_ICON_SIZE} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="9" y="9" width="13" height="13" rx="2" />
                <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
              </svg>
              Copy chart image
            </button>
            <div className="border-t border-(--color-border)/40 my-1 mx-2" />
            <button
              onClick={handleCustomSnapshot}
              className="w-full flex items-center gap-2.5 text-xs text-(--color-text) hover:bg-(--color-hover-soft) transition-colors rounded-lg"
              style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}
            >
              <svg width={CHART_ICON_SIZE} height={CHART_ICON_SIZE} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
              Custom snapshot
            </button>
          </div>
        )}
      </div>


      {/* Record button */}
      <button
        onClick={handleToggleRecording}
        className={`self-stretch flex items-center justify-center rounded transition-colors hover:bg-(--color-border) ${isRecording ? 'text-(--color-sell)' : 'text-(--color-text)'}`}
        style={{ paddingLeft: 12, paddingRight: 12 }}
        title={isRecording ? 'Stop recording' : 'Record chart'}
      >
        {isRecording ? (
          <RecordingIndicator elapsed={elapsed} />
        ) : (
          <svg width={CHART_ICON_SIZE} height={CHART_ICON_SIZE} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <rect x="2" y="4" width="15" height="16" rx="2" />
            <path d="M17 9l5-3v12l-5-3V9z" />
          </svg>
        )}
      </button>

      </div>{/* end right icon group */}

      {/* Clock — click to change timezone */}
      <div className="flex items-stretch self-stretch" style={{ marginRight: '4px' }}>
        <ClockMenu />
      </div>

      {/* Account area — only here while the top bar is hidden (not connected) */}
      {!topBarVisible && (
        <div className="flex items-stretch self-stretch">
          <AccountMenu
            size={CHART_ICON_SIZE}
            className="self-stretch flex items-center rounded text-(--color-text-muted) hover:bg-(--color-border) hover:text-(--color-text) transition-colors"
            style={{ paddingLeft: 12, paddingRight: 12 }}
          />
          <button
            onClick={() => setSettingsOpen(true)}
            className="self-stretch flex items-center rounded text-(--color-text-muted) hover:bg-(--color-border) hover:text-(--color-text) transition-colors"
            style={{ paddingLeft: 12, paddingRight: 12 }}
            title="Settings"
          >
            <SettingsIcon size={CHART_ICON_SIZE} />
          </button>
        </div>
      )}

      {snapshotOpen && (
        <Suspense fallback={null}>
          <SnapshotPreview
            captureChartCanvas={captureChartCanvas}
            onClose={() => setSnapshotOpen(false)}
          />
        </Suspense>
      )}
      {isAdmin && <StrategyLabView />}
    </div>
  );
}
