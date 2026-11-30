import { useEffect, useState } from 'react';
import type { IChartApi, Time } from 'lightweight-charts';
import { FONT_FAMILY, RADIUS, SHADOW, Z } from '../../../constants/layout';
import { SELECTED_COLOR } from '../../../constants/styles';
import { Button } from '../../shared/Button';
import { CustomSelect } from '../../shared/CustomSelect';
import { XIcon } from '../../icons/XIcon';
import { nyTimeFormatterRaw } from '../chartTheme';
import { REPLAY_SPEEDS } from './replayStore';
import type { BarReplayApi } from './useBarReplay';

/** Accent of the curtain line, its handle and date label (same orange as selected items). */
const LINE_COLOR = 'var(--color-warning)';
/** Darkening over the bars right of the curtain line. */
const CURTAIN_BG = 'rgba(10,10,15,0.72)';
/** Gap between the control bar and the time axis. */
const BAR_GAP = 12;

/** Shared look of the control bar's inline icons (local to this bar). */
const ICON_SVG = {
  width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
} as const;

const SPEED_OPTIONS =REPLAY_SPEEDS.map((v) => ({ value: String(v), label: `${v}x` }));

/** Chart sizes the overlay is laid out from (plot width, time axis height, line x). */
interface Geometry { plotW: number; axisH: number; lineX: number | null }

interface Props {
  chartRef: React.MutableRefObject<IChartApi | null>;
  replay: BarReplayApi;
}

/**
 * Bar replay UI on top of a chart: the curtain line (while choosing the start
 * bar — it follows the mouse, see useBarReplay) and the playback control bar.
 */
export function BarReplayOverlay({ chartRef, replay }: Props) {
  const { phase, pickSec, pickLocked } = replay;
  const [geo, setGeo] = useState<Geometry | null>(null);

  // Measure again when the chart scrolls, zooms or resizes, so the line follows its bar.
  useEffect(() => {
    const ts = chartRef.current?.timeScale();
    if (!ts || phase === null) return;
    const measure = () => {
      const plotW = ts.width();
      // Line sits on the right edge of the picked bar, kept inside the plot when it scrolls away.
      let lineX: number | null = null;
      if (phase === 'picking' && pickSec !== null) {
        const x = ts.timeToCoordinate(pickSec as Time);
        lineX = x === null ? null : Math.max(0, Math.min(plotW, x + ts.options().barSpacing / 2));
      }
      setGeo({ plotW, axisH: ts.height(), lineX });
    };
    const raf = requestAnimationFrame(measure);
    ts.subscribeVisibleLogicalRangeChange(measure);
    ts.subscribeSizeChange(measure);
    return () => {
      cancelAnimationFrame(raf);
      ts.unsubscribeVisibleLogicalRangeChange(measure);
      ts.unsubscribeSizeChange(measure);
    };
  }, [chartRef, phase, pickSec]);

  if (phase === null || !geo) return null;
  const { plotW, axisH } = geo;
  const lineX = phase === 'picking' ? geo.lineX : null;

  const shownSec = phase === 'picking' ? pickSec : replay.cursorSec;
  const playing = phase === 'playing';
  const iconBtn = 'flex items-center justify-center';
  const iconBtnStyle: React.CSSProperties = { border: 'none', width: 30, height: 28, padding: 0 };
  // − / + inside the speed box: square corners so they sit flush with its outline
  const speedBtnStyle: React.CSSProperties = { border: 'none', width: 24, height: '100%', padding: 0, borderRadius: 0 };

  return (
    <>
      {lineX !== null && (
        <>
          {/* Curtain over the bars that the replay will reveal */}
          <div
            className="absolute pointer-events-none"
            style={{ left: lineX, top: 0, width: Math.max(0, plotW - lineX), height: `calc(100% - ${axisH}px)`, background: CURTAIN_BG, zIndex: Z.OVERLAY }}
          />
          {/* The line (display only — the chart's own mouse events move and place it) */}
          <div
            className="absolute pointer-events-none"
            style={{ left: lineX - 1, top: 0, width: 2, height: `calc(100% - ${axisH}px)`, background: LINE_COLOR, zIndex: Z.TOOLBAR }}
            data-testid="replay-line"
          />
          {/* Date of the picked bar on the time axis */}
          {pickSec !== null && (
            <div
              className="absolute pointer-events-none whitespace-nowrap"
              style={{
                left: lineX, bottom: 0, height: axisH, transform: 'translateX(-50%)', zIndex: Z.TOOLBAR,
                display: 'flex', alignItems: 'center', padding: '0 6px', background: LINE_COLOR,
                color: 'var(--color-label-text)', fontSize: 11, fontFamily: FONT_FAMILY, borderRadius: RADIUS.SM,
              }}
            >
              {nyTimeFormatterRaw(pickSec)}
            </div>
          )}
          {/* Hint */}
          <div
            className="absolute pointer-events-none whitespace-nowrap text-xs text-(--color-text) bg-(--color-popover) border border-(--color-border)"
            style={{ top: 10, left: plotW / 2, transform: 'translateX(-50%)', padding: '5px 12px', borderRadius: RADIUS.XL, zIndex: Z.TOOLBAR }}
          >
            {pickLocked
              ? 'Press play to start here, or click the chart to choose another bar'
              : 'Click the bar the replay should start from'}
          </div>
        </>
      )}

      {/* Playback controls */}
      <div
        className="absolute flex items-center gap-0.5 bg-(--color-popover) border border-(--color-border)"
        style={{
          left: plotW / 2, bottom: axisH + BAR_GAP, transform: 'translateX(-50%)',
          padding: 4, borderRadius: RADIUS.XL, boxShadow: SHADOW.LG, zIndex: Z.TOOLBAR,
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <Button
          variant="ghost"
          className={`${iconBtn}${phase === 'picking' ? ' bg-(--color-hover-row) hover:bg-(--color-hover-row) cursor-default' : ''}`}
          style={phase === 'picking' ? { ...iconBtnStyle, color: SELECTED_COLOR } : iconBtnStyle}
          title={phase === 'picking' ? undefined : 'Choose a new start bar'}
          onClick={phase === 'picking' ? undefined : replay.repick}
          disabled={playing}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3v18M7 8l-4 4 4 4M17 8l4 4-4 4" />
          </svg>
        </Button>
        <span className="self-stretch" style={{ width: 1, margin: '4px 3px', background: 'var(--color-border)' }} />
        <Button variant="ghost" className={iconBtn} style={iconBtnStyle} title="Previous bar" onClick={replay.stepBack} disabled={playing}>
          <svg {...ICON_SVG} width={14} height={14}><path d="M15 6l-6 6 6 6" /></svg>
        </Button>
        <Button variant="ghost" className={iconBtn} style={iconBtnStyle} title={playing ? 'Pause' : phase === 'picking' ? 'Start replay' : 'Play'} onClick={replay.togglePlay}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            {playing ? <path d="M8 5v14M16 5v14" /> : <path d="M7 5l12 7-12 7z" />}
          </svg>
        </Button>
        <Button variant="ghost" className={iconBtn} style={iconBtnStyle} title="Next bar" onClick={replay.stepForward} disabled={playing}>
          <svg {...ICON_SVG} width={14} height={14}><path d="M9 6l6 6-6 6" /></svg>
        </Button>
        <span className="self-stretch" style={{ width: 1, margin: '4px 3px', background: 'var(--color-border)' }} />
        {/* Speed: outlined box  [ − | 1x | + ]  — the middle opens the speed menu */}
        <span className="flex items-stretch overflow-hidden border border-(--color-border)" style={{ height: 28, borderRadius: RADIUS.XL }}>
          <Button variant="ghost" className={iconBtn} style={speedBtnStyle} title="Slower" onClick={replay.slower} disabled={replay.speed === REPLAY_SPEEDS[0]}>
            <svg {...ICON_SVG} width={12} height={12}><path d="M6 12h12" /></svg>
          </Button>
          <CustomSelect
            value={String(replay.speed)}
            options={SPEED_OPTIONS}
            onChange={(v) => replay.setSpeed(Number(v))}
            dropUp
            bg="transparent"
            bordered={false}
            showCaret={false}
            padding="4px 10px"
            title="Speed"
          />
          <Button variant="ghost" className={iconBtn} style={speedBtnStyle} title="Faster" onClick={replay.faster} disabled={replay.speed === REPLAY_SPEEDS[REPLAY_SPEEDS.length - 1]}>
            <svg {...ICON_SVG} width={12} height={12}><path d="M6 12h12M12 6v12" /></svg>
          </Button>
        </span>
        <span className="self-stretch" style={{ width: 1, margin: '4px 3px', background: 'var(--color-border)' }} />
        <span className="text-xs text-(--color-text-muted) whitespace-nowrap tabular-nums" style={{ padding: '0 8px' }}>
          {shownSec !== null ? nyTimeFormatterRaw(shownSec) : ''}
        </span>
        <span className="self-stretch" style={{ width: 1, margin: '4px 3px', background: 'var(--color-border)' }} />
        <Button variant="ghost" className={iconBtn} style={iconBtnStyle} title="Exit replay (back to live)" onClick={replay.exit}>
          <XIcon size={10} />
        </Button>
      </div>
    </>
  );
}
