import { MismatchDirection } from 'lightweight-charts';
import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  MouseEventParams,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import { COLOR_TEXT_DIM } from '../../constants/colors';

/** The chart library's default crosshair dash (large dashed, 1px). */
const DASH = [6, 6];

/**
 * The horizontal crosshair line of a chart with no candles yet. The chart library
 * only draws its own once the price scale has a range, so until then this draws
 * the line at the mouse position (no price label: there are no prices).
 * Attach to a series that has points on the loading timeline (loadingTimeline.ts).
 */
export class LoadingCrosshairPrimitive implements ISeriesPrimitive<Time> {
  private _candles: ISeriesApi<SeriesType, Time>;
  private _chart: IChartApi | null = null;
  private _y: number | null = null;

  private _renderer: IPrimitivePaneRenderer = {
    draw: (target: CanvasRenderingTarget2D) => {
      const y = this._y;
      // Once candles are on screen the library's own line takes over.
      if (y === null || this._candles.dataByIndex(0, MismatchDirection.NearestRight) !== null) return;
      target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
        ctx.save();
        ctx.strokeStyle = COLOR_TEXT_DIM;
        ctx.lineWidth = 1;
        ctx.setLineDash(DASH);
        ctx.beginPath();
        ctx.moveTo(0, Math.round(y) + 0.5);
        ctx.lineTo(mediaSize.width, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.restore();
      });
    },
  };

  private _paneViews: readonly IPrimitivePaneView[] = [{
    renderer: () => this._renderer,
    // The top layer is the one redrawn on every mouse move.
    zOrder: (): PrimitivePaneViewZOrder => 'top',
  }];

  private _onMove = (param: MouseEventParams) => {
    this._y = param.point && !param.paneIndex ? param.point.y : null;
  };

  constructor(candles: ISeriesApi<SeriesType, Time>) {
    this._candles = candles;
  }

  attached(param: SeriesAttachedParameter<Time, SeriesType>): void {
    this._chart = param.chart as IChartApi;
    this._chart.subscribeCrosshairMove(this._onMove);
  }

  detached(): void {
    this._chart?.unsubscribeCrosshairMove(this._onMove);
    this._chart = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this._paneViews;
  }
}
