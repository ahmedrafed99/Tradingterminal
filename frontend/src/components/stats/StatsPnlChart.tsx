import { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import type { TradeStats, DayPnl } from '../../utils/tradeStats';
import { COLOR_BUY, COLOR_SELL, COLOR_TEXT_MUTED } from '../../constants/colors';
import { niceStep } from './statsHelpers';
import { EquityCurveChart } from '../backtest/EquityCurveChart';
import { currencySymbol } from '../../utils/money';
import { useStore } from '../../store/useStore';
import { Toggle } from '../shared/Toggle';
import type { ChartFlag } from '../backtest/EquityCurveChart';
import { accountService, type BalanceHistory } from '../../services/accountService';

type Mode = 'equity' | 'daily' | 'balance';

const MODE_LABEL: Record<Mode, string> = { equity: 'Equity', daily: 'Daily', balance: 'Balance' };

/** "+$12.00" / "−$5.00" / "$0.00". */
const money = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${currencySymbol()}${Math.abs(n).toFixed(2)}`;

const CHART_HEIGHT = 320;
const PAD = { top: 44, right: 24, bottom: 44, left: 64 };

interface HoverInfo {
  x: number;
  y: number;
  label: string;
  value: string;
  sub?: string;
  color: string;
}

type HitPoint = HoverInfo;

export function StatsPnlChart({ stats, dailyData, exitTimes = [], entryTimes = [], singleDay = false, onDayClick }: { stats: TradeStats; dailyData: DayPnl[]; exitTimes?: string[]; entryTimes?: string[]; singleDay?: boolean; onDayClick?: (date: string) => void }) {
  const [modeChoice, setModeChoice] = useState<Mode>('equity');
  const activeAccountId = useStore((s) => s.activeAccountId);
  const [history, setHistory] = useState<BalanceHistory | null>(null);

  // Only brokers that report a balance history get the Balance view
  useEffect(() => {
    if (!activeAccountId) { setHistory(null); return; }
    let cancelled = false;
    accountService.balanceHistory(activeAccountId)
      .then((h) => { if (!cancelled) setHistory(h.supported ? h : null); })
      .catch(() => { if (!cancelled) setHistory(null); });
    return () => { cancelled = true; };
  }, [activeAccountId]);

  const modes: Mode[] = history ? ['equity', 'daily', 'balance'] : ['equity', 'daily'];
  const mode: Mode = singleDay ? 'equity' : (modes.includes(modeChoice) ? modeChoice : 'equity');

  const [includeTransfers, setIncludeTransfers] = useState(true);
  const currentBalance = useStore((s) => s.accounts.find((a) => a.id === activeAccountId)?.balance ?? 0);

  // exitTimes and equityCurve are parallel arrays ordered by entry time, but
  // LWC requires strictly ascending x-axis timestamps. Sort by exit time and
  // recompute the running cumulative so values stay correct.
  const equityPoints = useMemo(() => {
    const curve = stats.equityCurve;
    const pairs = exitTimes.map((t, i) => ({
      t,
      entryT: entryTimes[i] ?? t,
      net: curve[i] - (i > 0 ? curve[i - 1] : 0),
    }));
    pairs.sort((a, b) => new Date(a.t).getTime() - new Date(b.t).getTime());
    let running = 0;
    const points = pairs.map(p => { running += p.net; return { t: p.t, equity: running }; });
    if (points.length > 0) {
      points.unshift({ t: pairs[0].entryT, equity: 0 });
    }
    return points;
  }, [exitTimes, entryTimes, stats.equityCurve]);

  // One step per trade close and per deposit/withdrawal of the period, worked back from today's balance
  const { balancePoints, flags, netTransfers, deposited, withdrawn, tradingNet, startBalance } = useMemo(() => {
    const none = { balancePoints: [], flags: [] as ChartFlag[], netTransfers: 0, deposited: 0, withdrawn: 0, tradingNet: 0, startBalance: 0 };
    if (!history || equityPoints.length < 2) return none;
    const start = new Date(equityPoints[0].t).getTime();
    const transfers = history.transfers.filter((x) => new Date(x.t).getTime() >= start);
    const trades = equityPoints.slice(1).map((p, i) => ({ t: p.t, amount: p.equity - equityPoints[i].equity }));
    const transfersNet = transfers.reduce((sum, x) => sum + x.amount, 0);
    const net = trades.reduce((sum, m) => sum + m.amount, 0);
    const first = currentBalance - net - transfersNet;
    const moves = [...trades, ...(includeTransfers ? transfers : [])]
      .sort((a, b) => new Date(a.t).getTime() - new Date(b.t).getTime());
    let running = first;
    const points = [{ t: equityPoints[0].t, equity: running }];
    for (const m of moves) { running += m.amount; points.push({ t: m.t, equity: running }); }
    const sym = currencySymbol();
    const marks: ChartFlag[] = includeTransfers ? transfers.map((x) => ({
      t: x.t,
      badge: x.amount > 0 ? 'D' : 'W',
      text: `${x.amount > 0 ? 'Deposit +' : 'Withdrawal −'}${sym}${Math.abs(x.amount).toFixed(2)}`,
      color: x.amount > 0 ? COLOR_BUY : COLOR_SELL,
    })) : [];
    const deposits = transfers.filter((x) => x.amount > 0).reduce((s, x) => s + x.amount, 0);
    return { balancePoints: points, flags: marks, netTransfers: transfersNet, deposited: deposits, withdrawn: transfersNet - deposits, tradingNet: net, startBalance: first };
  }, [history, equityPoints, currentBalance, includeTransfers]);

  return (
    <div
      style={{
        background: 'var(--color-popover)',
        border: '1px solid var(--color-border)',
        overflow: 'hidden',
      }}
    >
      {!singleDay && (
        <div
          className="flex border-b border-(--color-border)"
          style={{ background: 'var(--color-popover)' }}
        >
          {modes.map((m) => (
            <button
              key={m}
              onClick={() => setModeChoice(m)}
              className="cursor-pointer relative transition-colors"
              style={{
                padding: '8px 16px',
                fontSize: 12,
                fontWeight: 500,
                background: 'none',
                border: 'none',
                color: mode === m ? 'var(--color-text)' : 'var(--color-text-muted)',
                letterSpacing: '0.02em',
              }}
            >
              {MODE_LABEL[m]}
              {mode === m && (
                <span
                  className="absolute bottom-0 left-0 right-0"
                  style={{ height: 1, background: 'var(--color-text)' }}
                />
              )}
            </button>
          ))}
          {mode === 'balance' && (
            <div className="flex items-center ml-auto" style={{ padding: '0 16px' }}>
              <Toggle
                value={includeTransfers}
                onChange={setIncludeTransfers}
                label={<span style={{ fontSize: 12 }}>Deposits &amp; withdrawals</span>}
              />
            </div>
          )}
        </div>
      )}

      {mode === 'equity' ? (
        <EquityCurveChart
          currency={currencySymbol()}
          points={equityPoints}
          initialEquity={0}
          height={CHART_HEIGHT}
          showMarkers
          background='var(--color-popover)'
          emptyMessage="No trades"
          isEmpty={stats.equityCurve.length === 0}
        />
      ) : mode === 'balance' ? (
        <>
          <EquityCurveChart
            currency={currencySymbol()}
            points={balancePoints}
            flags={flags}
            initialEquity={0}
            height={CHART_HEIGHT}
            background='var(--color-popover)'
            emptyMessage="No balance history"
            isEmpty={balancePoints.length === 0}
          />
          <div className="flex" style={{ padding: '8px 16px', gap: 18, fontSize: 12, color: 'var(--color-text-muted)', borderTop: '1px solid var(--color-border)' }}>
            {includeTransfers ? (
              <>
                <span style={{ color: COLOR_BUY }}>▲ Deposited {money(deposited)}</span>
                <span style={{ color: COLOR_SELL }}>▼ Withdrawn {money(withdrawn)}</span>
                <span>Net {money(netTransfers)}</span>
              </>
            ) : (
              <span>
                Trading only · {money(tradingNet)}
                {startBalance > 0 && ` (${tradingNet >= 0 ? '+' : ''}${((tradingNet / startBalance) * 100).toFixed(1)}%)`}
              </span>
            )}
          </div>
        </>
      ) : (
        <DailyBarsCanvas
          dailyData={dailyData}
          onDayClick={onDayClick}
        />
      )}
    </div>
  );
}

// ── Daily bars subcomponent ──────────────────────────────────────────────────

function DailyBarsCanvas({ dailyData, onDayClick }: { dailyData: DayPnl[]; onDayClick?: (date: string) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const pointsRef = useRef<HitPoint[]>([]);
  const hoveredBarRef = useRef<number>(-1);
  const rectRef = useRef<DOMRect | null>(null);
  const animRef = useRef(0);
  const dataKeyRef = useRef('');
  const hoverProgressRef = useRef(0);
  const hoverAnimRef = useRef(0);

  const measure = useCallback(() => {
    if (containerRef.current) setWidth(containerRef.current.clientWidth);
    if (overlayRef.current) rectRef.current = overlayRef.current.getBoundingClientRect();
  }, []);

  useEffect(() => {
    measure();
    const ro = new ResizeObserver(measure);
    if (containerRef.current) ro.observe(containerRef.current);
    const onScroll = () => {
      if (overlayRef.current) rectRef.current = overlayRef.current.getBoundingClientRect();
    };
    window.addEventListener('scroll', onScroll, true);
    return () => { ro.disconnect(); window.removeEventListener('scroll', onScroll, true); };
  }, [measure]);

  const draw = useCallback((progress = 1) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = CHART_HEIGHT * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, CHART_HEIGHT);
    const points: HitPoint[] = [];
    drawDailyBars(ctx, width, dailyData, points, progress, hoveredBarRef.current, hoverProgressRef.current);
    pointsRef.current = points;
    ctx.restore();
  }, [width, dailyData]);

  useEffect(() => {
    const key = `${dailyData.length}:${dailyData.reduce((s, d) => s + d.net, 0).toFixed(2)}`;
    if (dataKeyRef.current === key) { draw(1); return; }
    dataKeyRef.current = key;

    cancelAnimationFrame(animRef.current);
    const startTime = performance.now();
    const duration = 700;
    const frame = (now: number) => {
      const elapsed = now - startTime;
      const animationT = Math.min(elapsed / duration, 1);
      const progress = 1 - Math.pow(1 - animationT, 3);
      draw(progress);
      if (animationT < 1) animRef.current = requestAnimationFrame(frame);
    };
    animRef.current = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(animRef.current);
  }, [draw, dailyData]);

  const redrawBase = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, CHART_HEIGHT);
    const points: HitPoint[] = [];
    drawDailyBars(ctx, width, dailyData, points, 1, hoveredBarRef.current, hoverProgressRef.current);
    pointsRef.current = points;
    ctx.restore();
  }, [width, dailyData]);

  const animateHoverTo = useCallback((target: number) => {
    cancelAnimationFrame(hoverAnimRef.current);
    const startProgress = hoverProgressRef.current;
    const startTime = performance.now();
    const duration = 180;
    const frame = (now: number) => {
      const t = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      hoverProgressRef.current = startProgress + (target - startProgress) * eased;
      redrawBase();
      if (t < 1) hoverAnimRef.current = requestAnimationFrame(frame);
    };
    hoverAnimRef.current = requestAnimationFrame(frame);
  }, [redrawBase]);

  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    const dpr = window.devicePixelRatio || 1;
    overlay.width = width * dpr;
    overlay.height = CHART_HEIGHT * dpr;
  }, [width]);

  useEffect(() => () => cancelAnimationFrame(hoverAnimRef.current), []);

  const clearOverlay = useCallback(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, CHART_HEIGHT);
    ctx.restore();
  }, [width]);

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    if (!rectRef.current) rectRef.current = overlay.getBoundingClientRect();
    const rect = rectRef.current;
    const mx = e.clientX - rect.left;

    let closest: HitPoint | null = null;
    let minDist = Infinity;
    for (const p of pointsRef.current) {
      const dist = Math.abs(p.x - mx);
      if (dist < minDist) { minDist = dist; closest = p; }
    }

    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, CHART_HEIGHT);

    const closestIdx = closest ? pointsRef.current.indexOf(closest) : -1;

    if (closest && minDist < 60) {
      setHover({ ...closest });
      if (hoveredBarRef.current !== closestIdx) {
        const wasInactive = hoveredBarRef.current === -1;
        hoveredBarRef.current = closestIdx;
        if (wasInactive) animateHoverTo(1);
        else redrawBase();
      }
    } else {
      setHover(null);
      if (hoveredBarRef.current !== -1) {
        hoveredBarRef.current = -1;
        animateHoverTo(0);
      }
    }

    ctx.restore();
  }, [width, redrawBase, animateHoverTo]);

  const handleMouseLeave = useCallback(() => {
    setHover(null);
    clearOverlay();
    if (hoveredBarRef.current !== -1) {
      hoveredBarRef.current = -1;
      animateHoverTo(0);
    }
  }, [clearOverlay, animateHoverTo]);

  const handleClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onDayClick) return;
    const overlay = overlayRef.current;
    if (!overlay) return;
    if (!rectRef.current) rectRef.current = overlay.getBoundingClientRect();
    const mx = e.clientX - rectRef.current.left;

    let closest: HitPoint | null = null;
    let minDist = Infinity;
    for (const p of pointsRef.current) {
      const dist = Math.abs(p.x - mx);
      if (dist < minDist) { minDist = dist; closest = p; }
    }

    if (closest && minDist < 60) {
      onDayClick(closest.label);
    }
  }, [onDayClick]);

  return (
    <div ref={containerRef} style={{ borderRadius: 6, overflow: 'hidden', position: 'relative' }}>
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: CHART_HEIGHT, display: 'block' }}
      />
      <canvas
        ref={overlayRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: CHART_HEIGHT, display: 'block', cursor: onDayClick ? 'pointer' : 'crosshair' }}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onClick={handleClick}
      />
      {hover && (
        <div
          className="flex items-center justify-center"
          style={{ position: 'absolute', top: 22, left: 0, right: 0, pointerEvents: 'none', fontSize: 13 }}
        >
          <span style={{ flex: '0 0 110px', textAlign: 'center', fontWeight: 600, color: hover.color, fontFeatureSettings: '"tnum"' }}>{hover.value}</span>
          {hover.sub && (
            <span style={{ flex: '0 0 90px', textAlign: 'left', color: 'var(--color-text-muted)', fontFeatureSettings: '"tnum"' }}>{hover.sub}</span>
          )}
        </div>
      )}
    </div>
  );
}

// ── Canvas renderers ─────────────────────────────────────────────────────────

const TEXT_COLOR = COLOR_TEXT_MUTED;
const FONT = '13px -apple-system, BlinkMacSystemFont, sans-serif';

function drawDailyBars(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  data: DayPnl[],
  hitPoints: HitPoint[],
  progress = 1,
  hoveredIdx = -1,
  hoverProgress = 0,
) {
  if (data.length === 0) {
    drawEmpty(ctx, canvasWidth, 'No daily data');
    return;
  }

  const plotW = canvasWidth - PAD.left - PAD.right;
  const plotH = CHART_HEIGHT - PAD.top - PAD.bottom;

  const vals = data.map((dayPnl) => dayPnl.net);
  const minY = Math.min(0, ...vals);
  const maxY = Math.max(0, ...vals);
  const rangeY = maxY - minY || 1;

  const barW = Math.min(48, Math.max(8, (plotW / data.length) * 0.65));
  const totalBarSpace = barW * data.length;
  const totalGapSpace = plotW - totalBarSpace;
  const gap = totalGapSpace / (data.length + 1);

  const toY = (yValue: number) => PAD.top + plotH - ((yValue - minY) / rangeY) * plotH;
  const zeroY = toY(0);

  drawHorizontalGrid(ctx, canvasWidth, minY, maxY, toY);

  // Zero line
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(PAD.left, zeroY);
  ctx.lineTo(canvasWidth - PAD.right, zeroY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Bars + hit targets (scale height by progress for animation)
  for (let i = 0; i < data.length; i++) {
    const x = PAD.left + gap + i * (barW + gap);
    const animNet = data[i].net * progress;
    const y = toY(animNet);
    const barHeight = Math.abs(y - zeroY);
    const top = animNet >= 0 ? y : zeroY;
    const barColor = data[i].net >= 0 ? COLOR_BUY : COLOR_SELL;
    const isHovered = hoveredIdx === i;
    const dimmed = hoveredIdx >= 0 && !isHovered;

    if (isHovered) {
      ctx.fillStyle = `rgba(255,255,255,${0.04 * hoverProgress})`;
      ctx.fillRect(x - gap / 2, PAD.top, barW + gap, plotH);
    }

    ctx.globalAlpha = dimmed ? 1.0 - 0.65 * hoverProgress : 1.0;
    ctx.fillStyle = barColor;
    ctx.beginPath();
    ctx.roundRect(x, top, barW, Math.max(1, barHeight), 3);
    ctx.fill();
    ctx.globalAlpha = 1.0;

    const sign = data[i].net > 0 ? '+' : data[i].net < 0 ? '-' : '';
    hitPoints.push({
      x: x + barW / 2,
      y: toY(data[i].net),
      label: data[i].date,
      value: `${sign}${currencySymbol()}${Math.abs(data[i].net).toFixed(2)}`,
      sub: `${data[i].tradeCount} ${data[i].tradeCount === 1 ? 'trade' : 'trades'}`,
      color: barColor,
    });
  }

  ctx.fillStyle = TEXT_COLOR;
  ctx.font = FONT;
  ctx.textAlign = 'center';
  for (let i = 0; i < data.length; i++) {
    const x = PAD.left + gap + i * (barW + gap) + barW / 2;
    ctx.fillText(data[i].date.slice(5), x, CHART_HEIGHT - 10);
  }
}

function drawHorizontalGrid(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  minY: number,
  maxY: number,
  toY: (v: number) => number,
) {
  const range = maxY - minY || 1;
  const step = niceStep(range, 4);

  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  ctx.fillStyle = TEXT_COLOR;
  ctx.font = FONT;
  ctx.textAlign = 'right';

  const start = Math.ceil(minY / step) * step;
  for (let gridValue = start; gridValue <= maxY; gridValue += step) {
    const y = toY(gridValue);
    ctx.beginPath();
    ctx.moveTo(PAD.left, y);
    ctx.lineTo(canvasWidth - PAD.right, y);
    ctx.stroke();
    ctx.fillText(`${gridValue.toFixed(0)}${currencySymbol()}`, PAD.left - 8, y + 3);
  }
}

function drawEmpty(ctx: CanvasRenderingContext2D, canvasWidth: number, text: string) {
  ctx.fillStyle = TEXT_COLOR;
  ctx.font = '12px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(text, canvasWidth / 2, CHART_HEIGHT / 2);
}
