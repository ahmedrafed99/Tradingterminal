import type {
  ISeriesPrimitive,
  SeriesAttachedParameter,
  IPrimitivePaneView,
  IPrimitivePaneRenderer,
  SeriesType,
  Time,
  IChartApi,
} from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Bar } from '../../services/marketDataService';
import { CANDLESTICK_OPTIONS } from './chartTheme';
import { firstIndexAtOrAfter } from './barWindow';

/**
 * Volume indicator: one histogram bar per candle along the bottom of the pane,
 * coloured like its candle (up / down). Heights scale to the tallest visible bar,
 * so the histogram re-fits as the user scrolls or zooms.
 *
 * Reads the chart's live bar array at draw time (via `getBars`), so historical
 * loads, window expansion and realtime ticks all show up without extra wiring.
 */

/** Share of the pane height the tallest bar reaches. */
const HEIGHT_RATIO = 0.2;
/** Bar width as a share of the candle spacing. */
const WIDTH_RATIO = 0.7;
const OPACITY = 0.45;

const UP_COLOR = CANDLESTICK_OPTIONS.upColor as string;
const DOWN_COLOR = CANDLESTICK_OPTIONS.downColor as string;

interface VolumeBar {
  x: number;
  volume: number;
  up: boolean;
}

class VolumeRenderer implements IPrimitivePaneRenderer {
  private _bars: VolumeBar[];
  private _maxVolume: number;
  private _barWidth: number;

  constructor(bars: VolumeBar[], maxVolume: number, barWidth: number) {
    this._bars = bars;
    this._maxVolume = maxVolume;
    this._barWidth = barWidth;
  }

  draw(target: CanvasRenderingTarget2D): void {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      if (this._bars.length === 0 || this._maxVolume <= 0) return;
      const maxH = mediaSize.height * HEIGHT_RATIO;
      const bottom = mediaSize.height;
      const half = this._barWidth / 2;

      ctx.globalAlpha = OPACITY;
      for (const b of this._bars) {
        const h = Math.max(1, (b.volume / this._maxVolume) * maxH);
        ctx.fillStyle = b.up ? UP_COLOR : DOWN_COLOR;
        ctx.fillRect(b.x - half, bottom - h, this._barWidth, h);
      }
      ctx.globalAlpha = 1;
    });
  }
}

class VolumePaneView implements IPrimitivePaneView {
  private _bars: VolumeBar[] = [];
  private _maxVolume = 0;
  private _barWidth = 1;

  update(bars: VolumeBar[], maxVolume: number, barWidth: number): void {
    this._bars = bars;
    this._maxVolume = maxVolume;
    this._barWidth = barWidth;
  }

  renderer(): IPrimitivePaneRenderer {
    return new VolumeRenderer(this._bars, this._maxVolume, this._barWidth);
  }

  zOrder(): 'bottom' {
    return 'bottom';
  }
}

export class VolumePrimitive implements ISeriesPrimitive<Time> {
  private _chart: IChartApi | null = null;
  private _requestUpdate: (() => void) | null = null;
  private _enabled = false;
  private _getBars: () => Bar[];
  private _getEndSec: () => number;

  private _paneView = new VolumePaneView();
  private _paneViewsArr: readonly IPrimitivePaneView[] = [this._paneView];
  private _emptyViews: readonly IPrimitivePaneView[] = [];

  /** `getEndSec`: bars after this time are not drawn (bar replay); Infinity = all. */
  constructor(getBars: () => Bar[], getEndSec: () => number = () => Infinity) {
    this._getBars = getBars;
    this._getEndSec = getEndSec;
  }

  attached(param: SeriesAttachedParameter<Time, SeriesType>): void {
    this._chart = param.chart;
    this._requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this._chart = null;
    this._requestUpdate = null;
  }

  setEnabled(enabled: boolean): void {
    this._enabled = enabled;
    this._requestUpdate?.();
  }

  paneViews(): readonly IPrimitivePaneView[] {
    if (!this._enabled || !this._chart) return this._emptyViews;
    this._build();
    return this._paneViewsArr;
  }

  updateAllViews(): void {
    // Recalculated in paneViews
  }

  private _build(): void {
    const timeScale = this._chart!.timeScale();
    const range = timeScale.getVisibleRange();
    const bars = this._getBars();
    const out: VolumeBar[] = [];
    let maxVolume = 0;

    if (range && bars.length > 0) {
      const from = range.from as number;
      const to = Math.min(range.to as number, this._getEndSec());
      for (let i = firstIndexAtOrAfter(bars, from); i < bars.length; i++) {
        const bar = bars[i];
        const sec = Math.floor(new Date(bar.t).getTime() / 1000);
        if (sec > to) break;
        if (!(bar.v > 0)) continue;
        const x = timeScale.timeToCoordinate(sec as Time);
        if (x === null) continue;
        out.push({ x, volume: bar.v, up: bar.c >= bar.o });
        if (bar.v > maxVolume) maxVolume = bar.v;
      }
    }

    const barWidth = Math.max(1, timeScale.options().barSpacing * WIDTH_RATIO);
    this._paneView.update(out, maxVolume, barWidth);
  }
}
