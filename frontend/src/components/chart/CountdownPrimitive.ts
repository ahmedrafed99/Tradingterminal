import type {
  ISeriesPrimitive,
  SeriesAttachedParameter,
  IPrimitivePaneView,
  IPrimitivePaneRenderer,
  ISeriesPrimitiveAxisView,
  PrimitivePaneViewZOrder,
  SeriesType,
  Time,
  ISeriesApi,
} from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import { COLOR_BG } from '../../constants/colors';
import { FONT_FAMILY } from '../../constants/layout';
import { contrastText } from './hooks/labelUtils';

// ---------------------------------------------------------------------------
// Invisible axis view — tells LWC about our label position for overlap avoidance
// ---------------------------------------------------------------------------
class PriceLabelAxisView implements ISeriesPrimitiveAxisView {
  _coordinate = 0;
  _text = '';
  _timerOffset = 0;

  update(coordinate: number, text: string, timerOffset = 0): void {
    this._coordinate = coordinate;
    this._text = text;
    this._timerOffset = timerOffset;
  }

  coordinate(): number { return -10000; }
  // Report the geometric center of the label so LWC's crosshair avoidance
  // accounts for the asymmetric timer row that grows downward from the price.
  fixedCoordinate(): number { return this._coordinate + this._timerOffset; }
  text(): string { return this._text; }
  textColor(): string { return COLOR_BG; }
  backColor(): string { return '#ffffff'; }
  visible(): boolean { return false; }
  tickVisible(): boolean { return false; }
}

// ---------------------------------------------------------------------------
// Canvas renderer — draws the price + optional countdown badge on the price
// axis pane canvas at zOrder 'normal' (crosshair label paints over it at 'top')
// ---------------------------------------------------------------------------
const FONT_NORMAL = `12px ${FONT_FAMILY}`;
const PRICE_ROW_H = 20;
export const TIMER_ROW_H = 16;
/**
 * Half-height of the countdown badge, given its timer offset (getTimerOffset():
 * 0 without the timer row, TIMER_ROW_H / 2 with it). Used by axis stacking so
 * other labels sit right against the badge, whichever size it is.
 */
export const countdownBadgeHalfH = (timerOffset: number) => PRICE_ROW_H / 2 + timerOffset;

class CountdownAxisRenderer implements IPrimitivePaneRenderer {
  private _y: number;
  private _priceText: string;
  private _countdownText: string;
  private _bgColor: string;
  private _textColor: string;

  constructor(y: number, priceText: string, countdownText: string, bgColor: string, textColor: string) {
    this._y = y;
    this._priceText = priceText;
    this._countdownText = countdownText;
    this._bgColor = bgColor;
    this._textColor = textColor;
  }

  draw(target: CanvasRenderingTarget2D): void {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const hasTimer = this._countdownText !== '';
      // Snap to integer pixels so the rectangle and both text rows share the
      // same pixel grid — prevents countdown text from appearing to lag.
      const y = Math.round(this._y);
      const priceTop = y - PRICE_ROW_H / 2;
      const totalH = hasTimer ? PRICE_ROW_H + TIMER_ROW_H : PRICE_ROW_H;

      ctx.fillStyle = this._bgColor;
      ctx.fillRect(0, priceTop, mediaSize.width, totalH);

      ctx.fillStyle = this._textColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const cx = mediaSize.width / 2;

      ctx.font = FONT_NORMAL;
      ctx.fillText(this._priceText, cx, y);

      if (hasTimer) {
        ctx.fillText(this._countdownText, cx, priceTop + PRICE_ROW_H + TIMER_ROW_H / 2);
      }
    });
  }
}

class CountdownAxisPaneView implements IPrimitivePaneView {
  private _y = 0;
  private _priceText = '';
  private _countdownText = '';
  private _bgColor = '#26a69a';
  private _textColor = '#000000';

  update(y: number, priceText: string, countdownText: string, bgColor: string, textColor: string): void {
    this._y = y;
    this._priceText = priceText;
    this._countdownText = countdownText;
    this._bgColor = bgColor;
    this._textColor = textColor;
  }

  renderer(): IPrimitivePaneRenderer {
    return new CountdownAxisRenderer(this._y, this._priceText, this._countdownText, this._bgColor, this._textColor);
  }

  zOrder(): PrimitivePaneViewZOrder { return 'normal'; }
}

// ---------------------------------------------------------------------------
// CountdownPrimitive — attach to the candlestick series
// ---------------------------------------------------------------------------
export class CountdownPrimitive implements ISeriesPrimitive<Time> {
  private _series: ISeriesApi<SeriesType, Time> | null = null;
  private _requestUpdate: (() => void) | null = null;

  private _price = 0;
  private _open = 0;
  private _upColor = '#26a69a';
  private _downColor = '#ef5350';
  private _priceText = '';
  private _countdownText = '';
  private _isLive = false;
  private _periodSec = 60;
  // When non-null, overrides the time-based countdown with a tick counter (e.g. "42t")
  private _ticksRemaining: number | null = null;
  private _formatter = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  private _intervalId: ReturnType<typeof setInterval> | null = null;

  private _axisView = new PriceLabelAxisView();
  private _axisViewsArr: readonly ISeriesPrimitiveAxisView[] = [this._axisView];
  private _emptyAxisViews: readonly ISeriesPrimitiveAxisView[] = [];
  private _axisPaneView = new CountdownAxisPaneView();
  private _axisPaneViewArr: readonly IPrimitivePaneView[] = [this._axisPaneView];
  private _emptyPaneViews: readonly IPrimitivePaneView[] = [];

  // -- Lifecycle --

  attached(param: SeriesAttachedParameter<Time, SeriesType>): void {
    this._series = param.series;
    this._requestUpdate = param.requestUpdate;
    this._startTimer();
  }

  detached(): void {
    this._stopTimer();
    this._series = null;
    this._requestUpdate = null;
  }

  // -- Public API --

  updatePrice(price: number, live: boolean): void {
    const priceChanged = this._price !== price;
    this._price = price;
    this._isLive = live;
    if (live) this._updateCountdown();
    else this._countdownText = '';
    if (priceChanged) {
      this._priceText = this._formatPrice(price);
      this._requestUpdate?.();
    }
  }

  setPeriod(periodSec: number): void {
    this._periodSec = periodSec;
  }

  /** Switch to tick-remaining mode. Pass null to revert to time-based countdown. */
  setTicksRemaining(n: number | null): void {
    this._ticksRemaining = n;
    this._countdownText = n !== null ? `${n}t` : '';
    this._requestUpdate?.();
  }

  setColors(upColor: string, downColor: string): void {
    this._upColor = upColor;
    this._downColor = downColor;
    this._requestUpdate?.();
  }

  setOpen(open: number): void {
    this._open = open;
    this._requestUpdate?.();
  }

  setDecimals(decimals: number): void {
    this._formatter = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  setLive(live: boolean): void {
    this._isLive = live;
    if (!live) this._countdownText = '';
    this._requestUpdate?.();
  }

  /** Offset from price coordinate to geometric label center. 0 when timer is hidden. */
  getTimerOffset(): number {
    return this._countdownText !== '' ? TIMER_ROW_H / 2 : 0;
  }

  // -- ISeriesPrimitive rendering --

  priceAxisPaneViews(): readonly IPrimitivePaneView[] {
    if (!this._series || this._price === 0) return this._emptyPaneViews;
    const yCoord = this._series.priceToCoordinate(this._price);
    if (yCoord === null) return this._emptyPaneViews;

    const candleColor = (this._open === 0 || this._price >= this._open) ? this._upColor : this._downColor;
    const textColor = contrastText(candleColor, COLOR_BG);
    this._axisPaneView.update(yCoord as number, this._priceText, this._countdownText, candleColor, textColor);
    return this._axisPaneViewArr;
  }

  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    if (!this._series || this._price === 0) return this._emptyAxisViews;
    const yCoord = this._series.priceToCoordinate(this._price);
    if (yCoord === null) return this._emptyAxisViews;

    this._axisView.update(yCoord as number, this._priceText, this.getTimerOffset());
    return this._axisViewsArr;
  }

  updateAllViews(): void {}

  // -- Internals --

  private _formatPrice(price: number): string {
    return this._formatter.format(price);
  }

  private _updateCountdown(): void {
    // Tick mode: countdown text is managed by setTicksRemaining, not the timer
    if (this._ticksRemaining !== null) return;
    if (!this._isLive || this._periodSec >= 86400) {
      this._countdownText = '';
      return;
    }

    const nowSec = Date.now() / 1000;
    const nextCandle = Math.ceil(nowSec / this._periodSec) * this._periodSec;
    const remaining = Math.max(0, Math.ceil(nextCandle - nowSec));

    if (remaining <= 0) {
      this._countdownText = '';
      return;
    }

    const hours = Math.floor(remaining / 3600);
    const minutes = Math.floor((remaining % 3600) / 60);
    const seconds = remaining % 60;

    this._countdownText = hours > 0
      ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
      : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  private _startTimer(): void {
    this._intervalId = setInterval(() => {
      if (!this._isLive) return;
      this._updateCountdown();
      this._requestUpdate?.();
    }, 1000);
  }

  private _stopTimer(): void {
    if (this._intervalId !== null) {
      clearInterval(this._intervalId);
      this._intervalId = null;
    }
  }
}
