import { memo, forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { FONT_FAMILY, RADIUS, Z } from '../../constants/layout';
import { createChart, CandlestickSeries, LineSeries } from 'lightweight-charts';
import type { IChartApi, ISeriesApi, CandlestickData, UTCTimestamp } from 'lightweight-charts';
import type { Contract, Bar } from '../../services/marketDataService';
import type { Timeframe } from '../../store/useStore';
import { useStore } from '../../store/useStore';
import { CHART_OPTIONS, CANDLESTICK_OPTIONS, nyTimeFormatterRaw, nyTickMarkFormatterRaw } from './chartTheme';
import { DrawingEditToolbar } from './DrawingEditToolbar';
import { ChartSettingsButton } from './ChartSettingsButton';
import { DrawingsPrimitive } from './drawings/DrawingsPrimitive';
import { CountdownPrimitive } from './CountdownPrimitive';
import { CrosshairLabelPrimitive } from './CrosshairLabelPrimitive';
import { LoadingCrosshairPrimitive } from './LoadingCrosshairPrimitive';
import { GoToMarkerPrimitive } from './GoToMarkerPrimitive';
import { registerChart, unregisterChart } from './screenshot/chartRegistry';
import { TradeZonePrimitive } from './TradeZonePrimitive';
import { MarketDepthPrimitive } from './MarketDepthPrimitive';
import { BidAskPrimitive } from './BidAskPrimitive';
import { VolumePrimitive } from './VolumePrimitive';
import { NewsEventsPrimitive } from './primitives/NewsEventsPrimitive';
import type { PriceLevelPrimitive } from './primitives/PriceLevelPrimitive';
import { getPriceScaleWidth, snapToTickSize } from './barUtils';
import { ensureWindowCovers } from './barWindow';
import { useChartWidgets } from './hooks/useChartWidgets';
import { useBacktestTradeMarkers } from './hooks/useBacktestTradeMarkers';
import { useChartBars } from './hooks/useChartBars';
import { ChartStatusOverlay } from './ChartStatusOverlay';
import { blocksChart, quickOrderBlocker } from '../../utils/brokerLink';
import { useBarReplay } from './replay/useBarReplay';
import { BarReplayOverlay } from './replay/BarReplayOverlay';
import { useChartDrawings } from './hooks/useChartDrawings';
import { AnalysisLabel } from '../analyses/AnalysisLabel';
import { IndicatorLegend, StudyPaneLegends } from './indicators/IndicatorLegend';
import { StudyLegendStore } from './indicators/studies/studyLegendStore';
import { openStudySettings } from './indicators/useChartIndicators';
import { StudiesController } from './indicators/studies/StudiesController';
import { useChartStudies } from './indicators/studies/useChartStudies';
import { useChartContextMenu } from './hooks/useChartContextMenu';
import { ChartContextMenu, type ChartMenuAlert } from './ChartContextMenu';
import { useAlertLines, formatAlertPrice } from './hooks/useAlertLines';
import type { AlertConditionType } from '../../services/alertService';
import { useAlertsAvailable } from '../../hooks/useAlertsAvailable';
import { usePriceScaleMemory } from './hooks/usePriceScaleMemory';
import { crossFor } from '../../constants/alerts';
import { AlertCreateModal } from '../alerts/AlertCreateModal';
import { ChartTimeScaleContextMenu } from './ChartTimeScaleContextMenu';
import { ChartHeaderMenu } from './ChartHeaderMenu';
import { openChartSettings } from './chartSettingsEvents';
import { GoToModal } from './GoToModal';
import { useQuickOrder } from './hooks/useQuickOrder';
import { useOrderLines } from './hooks/useOrderLines';
import { useOverlayLabels } from './hooks/useOverlayLabels';
import { usePendingOrderLines } from './hooks/usePendingOrderLines';
import { useConditionLines } from './hooks/useConditionLines';
import { useNewsEvents } from './hooks/useNewsEvents';
import { useFpsCounter } from './hooks/useFpsCounter';
import { usePriceLimitLines } from './hooks/usePriceLimitLines';
import { useRiskGuardLine } from './hooks/useRiskGuardLine';
import { useLiquidationLine } from './hooks/useLiquidationLine';
import { MarketStatusBadge } from './MarketStatusBadge';
import { isViewOnlyContract } from '../../utils/viewOnly';
import { exchangeLogoUrl } from '../../constants/viewOnly';
import { brokerOfContract } from '../../constants/brokers';
import { InstrumentLogo } from '../shared/InstrumentLogo';
import { getBroker } from '../../constants/brokers';
import { instrumentLabel } from '../../analyses/analysisScope';
import { SymbolLogo } from '../shared/SymbolLogo';
import type { ChartId, ChartRefs, HitTarget, PreviewLineRole, OrderLineEntry, PosDragState } from './hooks/types';

/** Header logo: large enough for both circles of a pair to stay sharp. */
const CHART_LOGO_SIZE = 22;

export interface BacktestConfig {
  exchange: string;
  symbol:   string;
  dateFrom: string;
  dateTo:   string;
}

export interface CandlestickChartProps {
  /** Index of this chart in the layout, or 'backtest' for the Strategy Lab chart. */
  chartId: ChartId;
  contract: Contract | null;
  timeframe: Timeframe;
  /** When provided the chart loads historical tick-aggregated bars instead of live data. */
  backtestConfig?: BacktestConfig;
  /**
   * Called whenever this component creates or removes its chart instance, so a
   * parent holding on to the chart (layout sync) can re-subscribe to the new one.
   */
  onChartInstanceChange?: () => void;
}

export interface CandlestickChartHandle {
  getChartApi: () => IChartApi | null;
  getSeriesApi: () => ISeriesApi<'Candlestick'> | null;
  getDataMap: () => Map<number, number>;
  isQoHovered: () => boolean;
  /** Directly update the HTML crosshair price label (for dual-chart sync). */
  setCrosshairPrice: (price: number | null) => void;
  /** Set a callback that syncs crosshair to the peer chart (for dual-chart QO drag). */
  setPeerSync: (fn: ((price: number, time: unknown) => void) | null) => void;
  /** Signal that the peer chart is currently being hovered (suppresses QO display). */
  setPeerHovered: (value: boolean) => void;
  /** Make sure bars back to this time (unix s) are rendered, so the chart can scroll there (see barWindow.ts). */
  ensureTimeRendered: (sec: number) => void;
}

export const CandlestickChart = memo(forwardRef<CandlestickChartHandle, CandlestickChartProps>(
  function CandlestickChart({ chartId, contract, timeframe, backtestConfig, onChartInstanceChange }, ref) {

  const containerRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const lastBarRef = useRef<CandlestickData<UTCTimestamp> | null>(null);
  const dataMapRef = useRef<Map<number, number>>(new Map());
  const barsRef = useRef<Bar[]>([]);
  const windowStartSecRef = useRef(0);
  const replayRef = useRef<{ endSec: number } | null>(null);
  // Persistent P&L cache — survives overlay effect rebuilds so labels never flash $0
  const lastPnlCache = useRef<{ text: string; bg: string }>({ text: '', bg: '' });
  const drawingsPrimitiveRef = useRef<DrawingsPrimitive | null>(null);
  const countdownRef = useRef<CountdownPrimitive | null>(null);
  const crosshairLabelRef = useRef<CrosshairLabelPrimitive | null>(null);
  const goToMarkerRef = useRef<GoToMarkerPrimitive | null>(null);
  const whitespaceSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const tradeZonePrimitiveRef = useRef<TradeZonePrimitive | null>(null);
  const domPrimitiveRef = useRef<MarketDepthPrimitive | null>(null);
  const bidAskPrimitiveRef = useRef<BidAskPrimitive | null>(null);
  const volumePrimitiveRef = useRef<VolumePrimitive | null>(null);
  const newsEventsPrimitiveRef = useRef<NewsEventsPrimitive | null>(null);
  const studiesRef = useRef<StudiesController | null>(null);
  // Live legend values + study pane positions; outlives chart re-creation
  const [studyLegend] = useState(() => new StudyLegendStore());
  const ohlcRef = useRef<HTMLDivElement>(null);
  const instrumentLabelRef = useRef<HTMLDivElement>(null);
  const qoHoveredRef = useRef(false);
  const labelHoveredRef = useRef(false);

  // Preview line refs
  const previewLinesRef = useRef<PriceLevelPrimitive[]>([]);
  const previewRolesRef = useRef<PreviewLineRole[]>([]);
  const previewPricesRef = useRef<number[]>([]);

  // Order line refs
  const orderEntriesRef = useRef<OrderLineEntry[]>([]);
  const isDraggingRef = useRef(false);
  const draggingKeyRef = useRef<string | null>(null);
  const labelPosCacheRef = useRef<Map<string, 'right' | 'mid'>>(new Map());

  // Hit-target registry (shared between drawings + overlay labels)
  const hitTargetsRef = useRef<HitTarget[]>([]);

  // Position drag-to-create SL/TP refs
  const posDragRef = useRef<PosDragState | null>(null);
  const posDragLineRef = useRef<PriceLevelPrimitive | null>(null);
  const posDragLabelRef = useRef<HTMLDivElement | null>(null);

  // Overlay label system
  const updateOverlayRef = useRef<() => void>(() => {});
  const scheduleOverlaySyncRef = useRef<() => void>(() => {});

  // TP size +/- redistribution
  const hoveredTpOrderIdRef = useRef<string | null>(null);
  const tpRedistInFlightRef = useRef(false);

  // Scroll button
  const scrollBtnShownRef = useRef(false);

  // Peer-chart crosshair sync (populated by ChartArea in dual-chart mode)
  const peerSyncRef = useRef<((price: number, time: unknown) => void) | null>(null);
  const peerHoveredRef = useRef(false);

  // --- ChartRefs bag (passed to all hooks) ---
  // Memoized so hooks that depend on refs don't re-run their effects on every render.
  // All values are useRef results (stable across renders), so empty deps is correct.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const refs: ChartRefs = useMemo(() => ({
    container: containerRef,
    overlay: overlayRef,
    chart: chartRef,
    series: seriesRef,
    lastBar: lastBarRef,
    dataMap: dataMapRef,
    bars: barsRef,
    windowStartSec: windowStartSecRef,
    replay: replayRef,
    drawingsPrimitive: drawingsPrimitiveRef,
    countdown: countdownRef,
    crosshairLabel: crosshairLabelRef,
    whitespaceSeries: whitespaceSeriesRef,
    tradeZonePrimitive: tradeZonePrimitiveRef,
    domPrimitive: domPrimitiveRef,
    bidAskPrimitive: bidAskPrimitiveRef,
    volumePrimitive: volumePrimitiveRef,
    studies: studiesRef,
    newsEventsPrimitive: newsEventsPrimitiveRef,
    ohlc: ohlcRef,
    instrumentLabel: instrumentLabelRef,
    qoHovered: qoHoveredRef,
    labelHovered: labelHoveredRef,
    lastPnlCache,
    hitTargets: hitTargetsRef,
    updateOverlay: updateOverlayRef,
    scheduleOverlaySync: scheduleOverlaySyncRef,
    previewLines: previewLinesRef,
    previewRoles: previewRolesRef,
    previewPrices: previewPricesRef,
    orderEntries: orderEntriesRef,
    isDragging: isDraggingRef,
    draggingKey: draggingKeyRef,
    labelPosCache: labelPosCacheRef,
    posDrag: posDragRef,
    posDragLine: posDragLineRef,
    posDragLabel: posDragLabelRef,
    hoveredTpOrderId: hoveredTpOrderIdRef,
    tpRedistInFlight: tpRedistInFlightRef,
    scrollBtnShown: scrollBtnShownRef,
    peerSync: peerSyncRef,
    peerHovered: peerHoveredRef,
  }), []);

  useImperativeHandle(ref, () => ({
    getChartApi: () => chartRef.current,
    getSeriesApi: () => seriesRef.current,
    getDataMap: () => dataMapRef.current,
    isQoHovered: () => qoHoveredRef.current,
    ensureTimeRendered: (sec: number) => { ensureWindowCovers(refs, sec); },
    setCrosshairPrice: (price: number | null) => crosshairLabelRef.current?.updateCrosshairPrice(price),
    setPeerSync: (fn: ((price: number, time: unknown) => void) | null) => { peerSyncRef.current = fn; },
    setPeerHovered: (value: boolean) => { peerHoveredRef.current = value; },
  }));

  // loading/error come from useChartBars below

  // Latest callback, read from the init effect without making it a dependency.
  const onChartInstanceChangeRef = useRef(onChartInstanceChange);
  onChartInstanceChangeRef.current = onChartInstanceChange;

  // -- Chart initialization (runs once) --
  useEffect(() => {
    if (!containerRef.current) return;

    const chart = createChart(containerRef.current, {
      ...CHART_OPTIONS,
      localization: {
        timeFormatter: (t: number) => nyTimeFormatterRaw(t),
      },
      timeScale: {
        ...CHART_OPTIONS.timeScale,
        tickMarkFormatter: (t: number, type: number) => nyTickMarkFormatterRaw(t, type),
      },
    });
    const series = chart.addSeries(CandlestickSeries, CANDLESTICK_OPTIONS);

    chartRef.current = chart;
    seriesRef.current = series;

    // Invisible series whose sole job is to hold future whitespace timestamps
    // so the time scale extends and the crosshair time label stays visible
    // beyond the last real candle. Kept separate so series.update() still works.
    const wsSeries = chart.addSeries(LineSeries, {
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
      priceScaleId: '',
    });
    whitespaceSeriesRef.current = wsSeries;
    wsSeries.attachPrimitive(new LoadingCrosshairPrimitive(series));

    // Attach countdown (price + bar-close timer) primitive — attached first so
    // DrawingsPrimitive's priceAxisPaneViews renders on top of it
    const countdown = new CountdownPrimitive();
    series.attachPrimitive(countdown);
    countdownRef.current = countdown;

    // Attach market depth primitive — renders behind everything else
    const domPrimitive = new MarketDepthPrimitive();
    series.attachPrimitive(domPrimitive);
    domPrimitiveRef.current = domPrimitive;

    // Attach bid/ask footprint primitive — per-candle bid/ask bars
    const bidAskPrimitive = new BidAskPrimitive();
    series.attachPrimitive(bidAskPrimitive);
    bidAskPrimitiveRef.current = bidAskPrimitive;

    // Attach volume primitive — histogram along the bottom, reads live bars at draw time
    const volumePrimitive = new VolumePrimitive(() => barsRef.current, () => replayRef.current?.endSec ?? Infinity);
    series.attachPrimitive(volumePrimitive);
    volumePrimitiveRef.current = volumePrimitive;

    // Technical indicators (studies): own series/panes, recomputed when the bars change
    const studies = new StudiesController(chart, {
      getBars: () => barsRef.current,
      getWindowStartSec: () => windowStartSecRef.current,
      getEndSec: () => replayRef.current?.endSec ?? Infinity,
      getMainPriceFormat: () => series.options().priceFormat,
      legend: studyLegend,
      onOpenSettings: (uid) => { if (chartId !== 'backtest') openStudySettings({ chartIndex: chartId, uid }); },
      getAxisCoordinator: () => drawingsPrimitiveRef.current,
    });
    series.attachPrimitive(studies.createSyncPrimitive());
    studiesRef.current = studies;

    // Attach news events primitive — calendar markers at bottom of chart
    const newsEventsPrimitive = new NewsEventsPrimitive();
    series.attachPrimitive(newsEventsPrimitive);
    newsEventsPrimitive.setOverlay(overlayRef.current!, containerRef.current!, chart);
    newsEventsPrimitiveRef.current = newsEventsPrimitive;

    // Attach trade zone primitive — renders entry/exit rectangles behind everything
    const tradeZonePrimitive = new TradeZonePrimitive();
    series.attachPrimitive(tradeZonePrimitive);
    tradeZonePrimitiveRef.current = tradeZonePrimitive;

    // Attach drawings primitive — selected drawing's price label paints over current-price
    const drawingsPrimitive = new DrawingsPrimitive();
    series.attachPrimitive(drawingsPrimitive);
    drawingsPrimitiveRef.current = drawingsPrimitive;

    const crosshairLabel = new CrosshairLabelPrimitive();
    series.attachPrimitive(crosshairLabel);
    crosshairLabelRef.current = crosshairLabel;

    const goToMarker = new GoToMarkerPrimitive();
    series.attachPrimitive(goToMarker);
    goToMarkerRef.current = goToMarker;
    drawingsPrimitive.setCrosshairSuppressor((b) => crosshairLabel.suppress(b));

    // Selection click — mark this chart as the selected one in the layout
    const el = containerRef.current;
    const onSelectClick = () => {
      if (chartId !== 'backtest') useStore.getState().setSelectedChart(chartId);
    };
    el.addEventListener('mousedown', onSelectClick);

    registerChart(String(chartId), {
      chart,
      primitive: drawingsPrimitive,
      overlayEl: overlayRef.current,
      tradeZonePrimitive,
      instrumentEl: instrumentLabelRef.current,
      ohlcEl: ohlcRef.current,
      containerEl: containerRef.current,
      orderEntriesRef,
      previewLinesRef,
    });

    onChartInstanceChangeRef.current?.();

    return () => {
      unregisterChart(String(chartId));
      // chart.remove() does not detach series primitives, so the countdown's
      // 1-second timer would keep asking the removed chart to redraw forever
      // ("Object is disposed" every second, per removed chart). Detach it first.
      series.detachPrimitive(countdown);
      studies.dispose();
      studiesRef.current = null;
      chart.remove();
      chartRef.current = null;
      onChartInstanceChangeRef.current?.();
      seriesRef.current = null;
      whitespaceSeriesRef.current = null;
      drawingsPrimitiveRef.current = null;
      countdownRef.current = null;
      crosshairLabelRef.current = null;
      tradeZonePrimitiveRef.current = null;
      domPrimitiveRef.current = null;
      bidAskPrimitiveRef.current = null;
      volumePrimitiveRef.current = null;
      newsEventsPrimitiveRef.current = null;
      el.removeEventListener('mousedown', onSelectClick);
    };
  }, [chartId, studyLegend]);

  // -- Widgets: trade zones, OHLC tooltip, crosshair label, scroll button --
  const { showScrollBtn, scrollBtnPos } = useChartWidgets(refs, contract, timeframe, chartId);
  useBacktestTradeMarkers(refs, chartId);
  const { loading, error, link, retry } = useChartBars(refs, chartId, contract, timeframe, backtestConfig);
  usePriceScaleMemory(refs, contract?.id, loading);
  const replay = useBarReplay(refs, chartId, contract, timeframe);
  useChartStudies(studiesRef, chartId);

  const analysisId = useChartDrawings(refs, contract, chartId);
  useNewsEvents(refs, contract, analysisId);

  // -- Apply chart settings (bar colors, background) from store --
  const chartSettings = useStore((s) => s.chartSettings);
  // `!== false` so settings persisted before these existed default to visible
  const showSymbol = chartSettings.showSymbol !== false;
  const showTimeframe = chartSettings.showTimeframe !== false;
  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!chart || !series) return;

    // Candle colors
    countdownRef.current?.setColors(chartSettings.upColor, chartSettings.downColor);
    series.applyOptions({
      upColor: chartSettings.bodyVisible ? chartSettings.upColor : 'transparent',
      downColor: chartSettings.bodyVisible ? chartSettings.downColor : 'transparent',
      borderVisible: chartSettings.borderVisible,
      borderUpColor: chartSettings.borderUpColor,
      borderDownColor: chartSettings.borderDownColor,
      wickUpColor: chartSettings.wickVisible ? chartSettings.wickUpColor : 'transparent',
      wickDownColor: chartSettings.wickVisible ? chartSettings.wickDownColor : 'transparent',
    });

    // Background — ColorType enum values are strings: 'solid' and 'gradient'
    if (chartSettings.bgType === 'gradient') {
      chart.applyOptions({
        layout: {
          background: {
            type: 'gradient' as any,
            topColor: chartSettings.gradientTopColor,
            bottomColor: chartSettings.gradientBottomColor,
          },
        },
      });
    } else {
      chart.applyOptions({
        layout: {
          background: {
            type: 'solid' as any,
            color: chartSettings.bgColor,
          },
        },
      });
    }
  }, [chartSettings]);

  // -- Overlays show on whichever chart is currently selected --
  const isOrderChart = useStore((s) => s.selectedChart) === chartId;

  // View-only instruments have no trading: skip every order / position / risk overlay.
  const viewOnly = isViewOnlyContract(contract);
  const tradeContract = viewOnly ? null : contract;
  const quickOrderNote = quickOrderBlocker(viewOnly, link);
  useQuickOrder(refs, quickOrderNote ? null : tradeContract, timeframe, isOrderChart);
  useOrderLines(refs, tradeContract, isOrderChart);
  useOverlayLabels(refs, tradeContract, isOrderChart);
  usePendingOrderLines(refs, tradeContract, isOrderChart);
  useConditionLines(refs, tradeContract, timeframe);
  usePriceLimitLines(refs, tradeContract, chartId, loading);
  useRiskGuardLine(refs, tradeContract, chartId);
  useLiquidationLine(refs, tradeContract, chartId);

  // Price alerts (signed-in only; view-only instruments included; not on the backtest chart)
  const alertsAvailable = useAlertsAvailable();
  const alertContract = alertsAvailable && chartId !== 'backtest' ? contract : null;
  useAlertLines(refs, alertContract);

  const priceLimitBlocked = useStore((s) => s.priceLimitBlocked);
  const showFps = chartSettings.showFpsCounter;
  const fps = useFpsCounter(showFps);

  // Instrument the chart menu offers trade markers for (signed in to a broker; not the backtest chart)
  const hasTradeAccount = useStore((s) => s.connected && s.activeAccountId != null);
  const markersContractId = hasTradeAccount && chartId !== 'backtest' && tradeContract ? String(tradeContract.id) : null;

  const { menuState, closeMenu, timeScaleMenuState, closeTimeScaleMenu } = useChartContextMenu(refs, timeframe, alertContract != null || markersContractId != null);

  // "Create alert" modal, prefilled from the right-clicked price.
  const [alertDraft, setAlertDraft] = useState<{ priceText: string; condition: AlertConditionType } | null>(null);

  /** "Create alert" menu row for the right-clicked price — opens the modal. */
  function alertMenuFor(rawPrice: number | null): ChartMenuAlert | undefined {
    if (!alertContract || rawPrice == null) return undefined;
    const price = snapToTickSize(rawPrice, alertContract.tickSize);
    const priceText = formatAlertPrice(price, alertContract.tickSize);
    return {
      priceText,
      onOpen: () => setAlertDraft({ priceText, condition: crossFor(price, lastBarRef.current?.close ?? null) }),
    };
  }
  const [goToOpen, setGoToOpen] = useState(false);
  // Right-click menu on the header's OHLC values
  const [headerMenu, setHeaderMenu] = useState<{ x: number; y: number } | null>(null);
  const closeHeaderMenu = useCallback(() => setHeaderMenu(null), []);
  const [goToTarget, setGoToTarget] = useState<number | null>(null);

  // Sync go-to target with the primitive
  useEffect(() => {
    goToMarkerRef.current?.setTarget(goToTarget);
  }, [goToTarget]);

  // Dismiss marker on next click anywhere in the chart
  useEffect(() => {
    if (goToTarget === null) return;
    const container = refs.container.current;
    if (!container) return;
    const dismiss = () => setGoToTarget(null);
    container.addEventListener('mousedown', dismiss);
    return () => container.removeEventListener('mousedown', dismiss);
  }, [goToTarget, refs.container]);

  function goToTime(utcSeconds: number) {
    const chart = chartRef.current;
    if (!chart) return;
    const ts = chart.timeScale();
    const range = ts.getVisibleRange();
    const windowSec = range
      ? (range.to as number) - (range.from as number)
      : 3600;
    const half = Math.floor(windowSec / 2);
    ensureWindowCovers(refs, utcSeconds - half);
    chart.priceScale('right').applyOptions({ autoScale: true });
    ts.setVisibleRange({
      from: (utcSeconds - half) as UTCTimestamp,
      to: (utcSeconds + half) as UTCTimestamp,
    });
    setGoToTarget(utcSeconds);
  }

  function drillIntoCandle(candleTime: number, targetTf: Timeframe) {
    if (chartId === 'backtest') return;
    const store = useStore.getState();
    store.setPendingDrillTarget({ chartId, time: candleTime });
    store.setChartTimeframe(chartId, targetTf);
  }

  return (
    <div className="flex-1 relative min-h-0 min-w-0 overflow-hidden">
      <ChartStatusOverlay chartIndex={chartId === 'backtest' ? undefined : chartId} contract={contract} link={link} error={error} loading={loading} onRetry={retry} />
      <div ref={containerRef} className="w-full h-full" />
      {/* Legends of studies drawn in their own pane (RSI, MACD...), inside that pane */}
      {chartId !== 'backtest' && <StudyPaneLegends chartIndex={chartId} legendStore={studyLegend} />}
      {contract && (
        <div className="absolute top-2 left-2 pointer-events-none select-none flex flex-col items-start gap-1" style={{ zIndex: Z.HEADER, fontFamily: FONT_FAMILY, maxWidth: 'calc(100% - 90px)' }}>
         {/* Header row (symbol, timeframe, market status, OHLC) is one clickable unit:
             double-click → Settings (Canvas), right-click → header toggles menu */}
         <div
           className="flex items-center gap-2 max-w-full min-w-0 pointer-events-auto cursor-pointer border border-transparent hover:border-(--color-text-dim)"
           style={{ borderRadius: RADIUS.SM, padding: 1, margin: -2 }}
           title="Double-click for settings, right-click to choose what's shown"
           onDoubleClick={() => openChartSettings('canvas')}
           onContextMenu={(e) => { e.preventDefault(); setHeaderMenu({ x: e.clientX, y: e.currentTarget.getBoundingClientRect().bottom + 4 }); }}
         >
          <div
            ref={instrumentLabelRef}
            className="text-(--color-text) text-xs font-medium leading-tight whitespace-nowrap shrink-0 inline-flex items-center gap-1"
            style={{ background: '#00000080', borderRadius: RADIUS.SM, padding: '1px 3px', display: showSymbol || showTimeframe ? undefined : 'none' }}
          >
            {showSymbol && (viewOnly || brokerOfContract(contract.id)) && <InstrumentLogo contract={contract} size={CHART_LOGO_SIZE} />}
            {showSymbol && <span>{instrumentLabel(contract)}</span>}
            {showSymbol && showTimeframe && <span>·</span>}
            {showTimeframe && <span>{timeframe.label}</span>}
            {showSymbol && contract.exchangeLabel && (
              <>
                <span>·</span>
                <SymbolLogo src={getBroker(contract.exchange)?.logo ?? exchangeLogoUrl(contract.exchange)} label={contract.exchangeLabel} size={12} round={false} />
                <span>{contract.exchangeLabel}</span>
              </>
            )}
          </div>
          <MarketStatusBadge contract={contract} />
          <div
            ref={ohlcRef}
            className="text-xs font-medium leading-tight overflow-hidden whitespace-nowrap min-w-0"
            style={{ background: '#00000080', borderRadius: RADIUS.SM, padding: '1px 3px', visibility: blocksChart(link) ? 'hidden' : undefined }}
          />
          {loading && (
            <span className="flex items-center gap-[3px]">
              {[0, 200, 400].map((delay) => (
                <span
                  key={delay}
                  className="chart-loading-dot rounded-full bg-(--color-text-muted)"
                  style={{ width: 3, height: 3, display: 'inline-block', animationDelay: `${delay}ms` }}
                />
              ))}
            </span>
          )}
         </div>
          {/* Analysis name, under the instrument */}
          {chartId !== 'backtest' && <AnalysisLabel chartIndex={chartId} contract={contract} analysisId={analysisId} />}
          {/* Indicators on this chart, under the instrument */}
          {chartId !== 'backtest' && <IndicatorLegend chartIndex={chartId} legendStore={studyLegend} />}
        </div>
      )}
      {priceLimitBlocked && chartId !== 'backtest' && (
        <div
          className="absolute pointer-events-none select-none flex items-center gap-1.5"
          style={{
            zIndex: Z.HEADER,
            top: 32,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(239,68,68,0.18)',
            border: '1px solid rgba(239,68,68,0.55)',
            borderRadius: RADIUS.LG,
            padding: '3px 10px',
            fontSize: 11,
            fontFamily: FONT_FAMILY,
            color: 'rgba(255,120,120,1)',
            whiteSpace: 'nowrap',
          }}
        >
          <span style={{ fontSize: 13 }}>⚠</span>
          Price near CME limit — trading disabled
        </div>
      )}
      {showFps && (
        <div
          className="absolute pointer-events-none select-none"
          style={{
            zIndex: Z.HEADER,
            top: 8,
            right: (chartRef.current ? getPriceScaleWidth(chartRef.current) : 56) + 4,
            fontSize: 10,
            fontFamily: 'var(--font-family)',
            color: chartSettings.fpsCounterColor,
            background: '#00000080',
            borderRadius: RADIUS.SM,
            padding: '1px 4px',
          }}
        >
          {fps} FPS
        </div>
      )}
      <div
        ref={overlayRef}
        className="absolute inset-0 pointer-events-none overflow-hidden"
        style={{ zIndex: Z.OVERLAY }}
      />
      {/* Scroll-to-latest button — appears when user has scrolled away from latest candle */}
      <button
        onClick={() => {
          const chart = chartRef.current;
          if (!chart) return;
          const ts = chart.timeScale();
          const range = ts.getVisibleLogicalRange();
          if (!range) return;
          const barsVisible = range.to - range.from;
          const startOffset = ts.scrollPosition();
          const targetOffset = Math.round(barsVisible * 0.25);
          const duration = 600; // ms
          const startTime = performance.now();
          const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
          const animate = (now: number) => {
            const elapsed = now - startTime;
            const progress = Math.min(elapsed / duration, 1);
            const eased = easeOutCubic(progress);
            const current = startOffset + (targetOffset - startOffset) * eased;
            ts.scrollToPosition(current, false);
            if (progress < 1) requestAnimationFrame(animate);
          };
          requestAnimationFrame(animate);
        }}
        style={{
          position: 'absolute',
          bottom: scrollBtnPos.bottom,
          right: scrollBtnPos.right,
          zIndex: Z.TOOLBAR,
          width: 28,
          height: 28,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--color-border)',
          border: 'none',
          borderRadius: RADIUS.LG,
          cursor: 'pointer',
          opacity: showScrollBtn ? 0.85 : 0,
          pointerEvents: showScrollBtn ? 'auto' as const : 'none' as const,
          transition: 'opacity var(--transition-normal) ease',
        }}
        onMouseEnter={(e) => { e.currentTarget.style.opacity = '1'; }}
        onMouseLeave={(e) => { if (showScrollBtn) e.currentTarget.style.opacity = '0.85'; }}
        title="Scroll to latest candle"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M3 2l5 5-5 5" stroke="var(--color-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          <line x1="11" y1="2" x2="11" y2="12" stroke="var(--color-text)" strokeWidth="2" strokeLinecap="round"/>
        </svg>
      </button>
      <BarReplayOverlay chartRef={chartRef} replay={replay} />
      <DrawingEditToolbar contractId={contract ? String(contract.id) : undefined} analysisId={analysisId} containerRef={containerRef} />
      <ChartSettingsButton chartRef={chartRef} containerRef={containerRef} quickOrderNote={quickOrderNote} tradeContractId={markersContractId} />
      {menuState && (
        <ChartContextMenu
          x={menuState.x}
          y={menuState.y}
          candleSeconds={menuState.candleTime != null ? menuState.candleSeconds : null}
          onSelectTimeframe={(tf) => { if (menuState.candleTime != null) drillIntoCandle(menuState.candleTime, tf); }}
          alert={alertMenuFor(menuState.price)}
          tradeContractId={markersContractId}
          onClose={closeMenu}
        />
      )}
      {timeScaleMenuState && (
        <ChartTimeScaleContextMenu
          x={timeScaleMenuState.x}
          y={timeScaleMenuState.y}
          onGoTo={() => setGoToOpen(true)}
          onClose={closeTimeScaleMenu}
        />
      )}
      {headerMenu && <ChartHeaderMenu x={headerMenu.x} y={headerMenu.y} onClose={closeHeaderMenu} />}
      {goToOpen && (
        <GoToModal
          onClose={() => setGoToOpen(false)}
          onGoTo={goToTime}
        />
      )}
      {alertDraft && alertContract && (
        <AlertCreateModal
          contract={alertContract}
          chartTimeframe={timeframe.label}
          initialPrice={alertDraft.priceText}
          initialCondition={alertDraft.condition}
          onClose={() => setAlertDraft(null)}
        />
      )}
    </div>
  );
}));
