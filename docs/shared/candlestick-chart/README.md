# Feature: Candlestick Chart

The main chart surface. Renders OHLCV candles from the ProjectX history API and streams real-time quote updates via SignalR.

> **See also**: [chart-trading/](../chart-trading/) (order lines, preview overlay, + button, drag-to-modify), [drawing-tools/](../drawing-tools/) (hline, oval, renderers, persistence), [chart-screenshot/](../chart-screenshot/) (capture + clipboard)

**Status**: Implemented

---

## Sub-Components

### `ChartContainer`
Wrapper that:
- Initialises Lightweight Charts `createChart()` with dark theme
- Passes `ref` to child components via context
- Handles resize observer to call `chart.resize()`

### `CandleSeries`
- Adds an `ISeriesApi<'Candlestick'>` to the chart
- Fetches historical bars via `/api/History/retrieveBars` on mount and
  whenever instrument or timeframe changes
- Subscribes to SignalR quotes to update the last (partial) bar in real time
- Unit mapping: `1m → unit=2, unitNumber=1`, `5m → unit=2, unitNumber=5`, etc.

### `ChartToolbar`
- Uses shared `ChevronDown` icon from `components/icons/ChevronDown.tsx` for dropdown indicators
- Uses `SECTION_LABEL` from `constants/styles.ts` for section headers
- **Background**: `bg-black`, border bottom `border-[#2a2e39]`, padded `px-4` with `7px` vertical padding
- **Left section**: Instrument selector | divider | pinned timeframe buttons | timeframe dropdown
  - Active timeframe: `text-[#f0a830]` (amber-gold), inactive: `text-[#787b86]`
  - Text-only style (no background boxes), `text-xs font-medium`
  - Dropdown lists all timeframes grouped by section (Seconds: 5s, 15s — Minutes: 1m, 3m, 15m — Hours: 1h, 4h — Days: D) with a star toggle to pin/unpin; custom timeframes fall into their matching section; duplicate detection blocks adding an existing timeframe
  - Pinned list is auto-sorted by duration (unit × 100 000 + unitNumber) on every pin action
- **Right section** (after flex spacer): layouts | camera (screenshot) | record | clock
  - Dual chart toggle: stroke-only SVG icon in `#787b86` — single rectangle (single mode), rectangle with vertical divider line (dual mode)
  - Camera icon: opens dropdown with "Copy chart image" and "Custom snapshot" options
  - Clock (`toolbar/ClockMenu.tsx`): shows `HH:MM:SS <Zone> (UTC±N)` (or just `UTC`), ticking every second, `tabular-nums`. Click it to open a dropdown of timezones (cities west → east, plus UTC, plus the browser's own zone as "Local" when it isn't listed), each with its current UTC offset (DST-aware). The choice is saved in `chartSettings.clockTimezone` (default New York). Zone list and offset formatting live in `utils/timezones.ts`. The copied-screenshot time banner uses the same timezone.

---

## Price Scale Labels

### Rendering Layers

The chart has two independent rendering layers for price scale labels:

1. **Canvas layer** (LWC primitives) — DrawingsPrimitive (drawing price labels). These render via `priceAxisPaneViews()` / `priceAxisViews()` on the LWC canvas.
2. **HTML layer** (overlay div) — `CountdownPrimitive` (current price + countdown), `PriceLevelLine` axis labels (order/position/preview prices), and `CrosshairLabelPrimitive` (crosshair price). These are `<div>` elements positioned absolutely in the chart overlay div that sits above the canvas.

HTML elements always render above canvas content. Within the HTML layer, z-index controls stacking:

| Element | z-index | Description |
|---------|---------|-------------|
| `PriceLevelLine._axisEl` | 20 | Order, position, preview price labels |
| `CountdownPrimitive._htmlEl` | 25 | Current price + countdown (overlays order labels when price moves) |
| `CrosshairLabelPrimitive._el` | 30 | Crosshair price label (always on top) |

### PriceLevelLine Axis Labels
- Each `PriceLevelLine` instance (order, position, preview line) creates an HTML `<div>` positioned at `right:0` over the price scale area.
- Styled to match LWC's native axis labels: bold 12px, same font family, colored background with auto-contrast text.
- Positioned via `series.priceToCoordinate(price)` in the `syncPosition()` hot path.
- `z-index:20` — visible above canvas primitives but below the price and crosshair labels.

### Drawing Price Scale Labels
- `DrawingsPrimitive` implements `priceAxisViews()` to show price labels on
  the right Y-axis for all horizontal lines (background = drawing color,
  text = auto-contrast black/white)
- `setDecimals()` is called when the contract changes to match tick precision
- **Selected drawing priority**: When a drawing is selected, its label switches
  to a custom-rendered `priceAxisPaneViews()` label that paints on top of other
  canvas content. Achieved by attaching DrawingsPrimitive after
  CountdownPrimitive (painter's algorithm).
- **Countdown avoidance**: `setCountdownPrice(price)` is fed from `useChartBars` on every quote tick. In `priceAxisViews()`, all axis labels (hlines + order lines registered via `setCoordinator()`) are passed through `stackAxisLabels()`. Labels within `countdownZone = COUNTDOWN_BADGE_HALF_H + PRICE_AXIS_LABEL_H / 2` px of the countdown's Y are pushed outward (above if the label was above, below otherwise), giving a zero-pixel edge-to-edge gap between any pushed label and the countdown badge. After the push, labels are stacked with a minimum separation of `PRICE_AXIS_LABEL_H`. A second re-clamp pass runs after stacking to fix a forward-stacking edge case: the stacking loop pushes items downward, which can drag an above-zone label back into the badge zone — the re-clamp corrects only above-zone items. Because `countdownZone` (28 px) exceeds `labelHeight` (20 px), the re-clamp can collapse multiple above-zone labels to the same Y; a final reverse stacking pass then spreads them upward from the zone edge.
- **Selected hline canvas label**: When a drawing is selected, its axis label is painted via `SelectedDrawingAxisRenderer` on the canvas layer. Its height is derived from `PRICE_AXIS_LABEL_H` (same constant used in the zone calculation) so the edge-to-edge gap is exactly zero when pushed to the zone boundary.
- **Note**: Drawing labels are canvas-rendered and will appear behind all HTML axis labels (PriceLevelLine, CountdownPrimitive, CrosshairLabelPrimitive) when they overlap. The countdown avoidance logic above prevents this for hline labels.

### Crosshair Price Label
- `CrosshairLabelPrimitive` is an HTML `<div>` in the chart overlay (not an LWC canvas primitive).
- Created in the chart init effect with `new CrosshairLabelPrimitive(overlay, series, chart)`. Destroyed in the cleanup.
- `z-index:30` ensures it always renders above all other axis labels.
- Subscribes to `chart.subscribeCrosshairMove()` — converts Y coordinate to
  price via `series.coordinateToPrice()` and calls `updateCrosshairPrice()`.
- Matches the native crosshair label style: `#2a2e39` background, `#d1d4dc` text, bold 12px.
- **LWC native label permanently hidden**: `horzLine.labelVisible: false` is set in `CHART_OPTIONS` (`chartTheme.ts`). LWC's built-in canvas crosshair label on the price scale is disabled at chart creation — the HTML `CrosshairLabelPrimitive` is the sole crosshair price label. This prevents two overlapping labels appearing simultaneously on the price axis.
- **Suppressed during hline drag**: `suppress(true)` hides the label and blocks `updateCrosshairPrice()` calls. The HTML overlay updates instantly while the canvas drawing label lags one frame — suppressing the crosshair label eliminates the flicker and prevents any label from peeking through when de-overlap pushes the drawing label away from another drawing. Restored on mouseup.
- **Dual-chart sync**: `subscribeCrosshairMove` does not reliably fire for programmatic `setCrosshairPosition()` calls. The `CandlestickChartHandle` exposes `setCrosshairPrice(price)` which directly calls `updateCrosshairPrice()`. `ChartArea` calls this alongside `setCrosshairPosition` during crosshair sync. The handle also exposes `setPeerSync(fn)` so `ChartArea` can inject a direct peer-sync callback; `useQuickOrder` calls `refs.peerSync.current?.()` during drag to bypass the async callback chain.
- **Overlay label transparency**: All overlay labels (order, position, preview)
  use `pointer-events: none` so mouse events pass through to the LWC canvas.
  The crosshair never disappears when hovering over any label element within
  the chart area. Interactions (click, drag) are detected via coordinate-based
  hit testing at the container level. See [chart-trading/](../chart-trading/)
  → Overlay Label System for details.
- **Quick-order hover persistence**: The quick-order (+) button is the one
  exception that keeps `pointer-events: auto` (z-30). When the mouse transitions
  from the canvas to the button, LWC fires a crosshair-leave event
  (`!param.point`). A 16ms delay + `qoHoveredRef` guard prevents the
  crosshair label from clearing.
- **Crosshair tracking over HTML overlays**: A container-level `mousemove`
  listener in `useChartWidgets` attaches to the outer chart wrapper (parent of
  the LWC container). It receives bubbled events from all HTML children,
  including the quick-order button. When `e.target` is inside the LWC canvas
  container, it returns immediately (native tracking + MagnetOHLC unaffected).
  When the mouse is over any HTML overlay, it converts raw mouse coordinates
  to price (`series.coordinateToPrice`) and time
  (`chart.timeScale().coordinateToTime`) and calls `setCrosshairPosition`,
  keeping the crosshair at the actual mouse position. If magnet mode is active
  (`magnetEnabled || magnetHeld`), `snapPriceToOHLC` is applied before the
  call so snap behavior is preserved over overlays too.

### Canvas Primitive Attachment Order (z-order, bottom to top)
1. CountdownPrimitive (current price + bar countdown)
2. VolumeProfilePrimitive (volume profile bars)
3. NewsEventsPrimitive (economic calendar markers at bottom of chart)
4. TradeZonePrimitive (entry/exit trade rectangles)
5. DrawingsPrimitive (drawing price labels, selected overrides current)

### Cursor Management
- Custom white crosshair SVG cursor (stroke-width 2, `#ffffff`)
- `grab` cursor on drawing/handle hover, `grabbing` on drag/resize
- LWC `PrimitiveHoveredItem.cursorStyle` set to `undefined` to prevent internal cursor override
- Escape key cancels in-progress drag/resize, restoring original position

---

## State (Zustand)

```ts
interface ChartState {
  activeTF: '1m' | '5m' | '15m' | '1h' | '4h' | '1D'
  setActiveTF: (tf: Timeframe) => void
}
```

---

## API Calls

| Action | Proxy Route | ProjectX Endpoint |
|--------|------------|-------------------|
| Load bars | POST /market/bars | POST /api/History/retrieveBars |
| Real-time quote | SignalR market feed | /hubs/market → GotQuote |

### Contract Rollover Backfill

When loading historical bars, the backend fetches from the **current active
contract** first. If the returned bars don't reach back to the requested
`startTime` (common after a quarterly futures rollover), it automatically
fetches the gap from **previous contracts** by decrementing the quarterly
expiry code (e.g. `M26` → `H26` → `Z25`). Up to 2 previous contracts are
queried. The merged result is returned as a single `bars` array so the chart
always has a full lookback window regardless of when the last rollover occurred.

Quarterly month codes: **H** (Mar), **M** (Jun), **U** (Sep), **Z** (Dec).
Contract ID format: `CON.F.US.<PRODUCT>.<MONTH><YY>` (e.g. `CON.F.US.ENQ.M26`).

---

## Sub-Features

| Feature | Description |
|---------|-------------|
| [bar-countdown/](bar-countdown/) | Countdown timer in the current price label until candle close |
| [go-to-now/](go-to-now/) | Floating button to scroll back to the latest candle with smooth animation |
| [indicators/](indicators/) | Chart indicators |
| [ohlc-tooltip/](ohlc-tooltip/) | OHLC values tooltip on crosshair hover |
| [symbol-display/](symbol-display/) | Instrument name and timeframe label |

---

## Implementation Notes

- **Initial view**: On load, the chart shows the last ~100 bars (zoomed in
  near current price) with 10 bars of right padding, instead of fitting all
  historical data. After the visible range is set, `autoScale` is disabled on
  the right price scale so users can drag vertically immediately without first
  stretching the price axis.
- **Rendered bar window** (`chart/barWindow.ts`): the full history (up to 20k
  bars) stays in `refs.bars` for drawings, FRVP, ruler and crosshair lookups.
  Only bars from `refs.windowStartSec` onward go to the chart library: the
  last 1,500, widened back to the oldest drawing on the instrument and to a
  pending drill-down target. Scrolling near the left edge adds 2,000 more from
  memory. Once every loaded bar is shown, it fetches older history from the
  network. "Go to date" and layout time sync widen the window first
  (`ensureWindowCovers` / handle `ensureTimeRendered`). The gap backfill in
  `useRealtimeQuotes` also renders only the window.
- **Chart teardown**: `chart.remove()` doesn't detach series primitives. The
  init effect's cleanup detaches the countdown primitive first so its 1-second
  timer stops. Otherwise every removed chart keeps redrawing and throws
  "Object is disposed" once a second, forever.
- **Staggered setup**: each chart load waits for its own animation frame
  (`nextChartFrame`), so a new layout paints first and its charts set up one
  per frame instead of in one long freeze. The crosshair-sync price map and
  the anchor-mode FRVP volume map are built in a later frame, after the chart
  is drawn.
- **Market-hours guard**: `handleQuote()` in `useChartBars` calls
  `getSchedule(contract?.marketType).isOpen()` (from `utils/marketHours.ts`)
  and silently drops incoming quotes when the market is closed. The schedule
  is determined by the contract's `marketType` — futures use CME hours
  (maintenance 17:00–18:00 ET Mon–Thu, weekend Fri 17:00 → Sun 18:00 ET),
  crypto markets are always open. **Holiday awareness**: holidays are fetched
  from FXStreet via a dedicated `GET /holidays` endpoint; early-close times
  (e.g. Good Friday 08:00 CT, most holidays 11:45 CT) are mapped from a
  hardcoded lookup by holiday name. `isFuturesMarketOpen()` returns false
  after the early-close cutoff or all day for full closures (New Year's,
  Christmas). The check converts the current time to `America/New_York` via
  `toLocaleString()` so it automatically handles EST ↔ EDT transitions —
  **do not use hardcoded UTC offsets** for this check. The same utility is
  used for client-side order validation across all placement paths
  (BuySellButtons, quick order, preview execute button). **Important**: the
  `/holidays` route must be present in `frontend/vite.config.ts`'s proxy
  table — if missing, the fetch silently fails and holiday info never
  populates, causing the badge to show normal hours even on early-close days.
- Maximum bars per request: 20,000 (API limit); paginate if needed for longer
  history
- **Loading timeline**: While a chart has no candles yet, the time axis is drawn
  from the clock and timeframe (`chart/loadingTimeline.ts`), so the crosshair
  follows the mouse. The price scale stays empty and shows no price readout until
  bars arrive; the horizontal crosshair line is drawn by
  `chart/LoadingCrosshairPrimitive.ts` meanwhile. Tick timeframes get no timeline (no fixed period).
- **Whitespace padding + right offset**: After loading historical bars, future
  whitespace data points (`{ time }` only, no OHLC) are added to a separate
  invisible `LineSeries`. This extends the time scale so the crosshair time
  label remains visible when hovering past the latest candle. Count is
  `min(2000, max(50, ceil(90days / periodSec)))` — capped at 2000 to avoid
  generating millions of objects for short timeframes (5s TF would otherwise
  produce ~1.55M points). The whitespace lives on its own series so real-time
  `series.update()` calls are unaffected. Additionally, `timeScale.rightOffset: 15`
  reserves a small buffer of scrollable empty space beyond the last whitespace
  point, and `shiftVisibleRangeOnNewBar` keeps the view auto-scrolling as new
  candles arrive. **Market-hours filtering**: for futures contracts,
  `generateWhitespace` is called with `isTimestampInCMETradingSession` as a
  filter predicate. Candidate whitespace slots that fall inside closed periods
  (daily maintenance 17:00–18:00 ET, weekend Fri 17:00 → Sun 18:00 ET,
  holidays) are skipped. This prevents LWC from stretching the time axis into
  dead zones, which is what caused the visible chart gaps. Crypto charts pass
  no filter (always open). The filter is deterministic pure math — no state,
  no current-time dependency — so it works correctly for all future timestamps.
  **Known timing caveat**: holidays are fetched asynchronously by `useNewsEvents`
  on mount. If bars finish loading before the holiday fetch resolves, `_holidayInfo`
  is empty and the whitespace filter won't skip any holiday-closed slots for that
  load. The whitespace is never regenerated after holidays arrive. Practical
  impact is negligible — the only symptom is the time axis extending slightly into
  a holiday window when hovering far right, and only when the holiday falls within
  the whitespace coverage window.

  **If you ever want to remove the whitespace series** (e.g. to adopt a custom
  HTML time label approach instead), here is what is required and what breaks:

  *What needs to be built first:*
  - A `CrosshairTimeLabelPrimitive` HTML overlay div (similar to
    `CrosshairLabelPrimitive.ts`) that subscribes to `chart.subscribeCrosshairMove`
    and positions itself at the bottom of the chart. For on-bar positions use
    `param.time` directly. For positions past the last bar, extrapolate:
    `chart.timeScale().coordinateToLogical(x)` gives the logical bar index;
    `lastBarTime + (logical - lastBarLogical) * periodSec` gives the timestamp.
    Use `chart.timeScale().height()` (available in LWC v5) to vertically center
    the label within the time scale strip. The native label must be hidden with
    `crosshair.vertLine.labelVisible: false` in `CHART_OPTIONS`.
  - The crosshair handler needs `periodSec` from the current timeframe — put it in
    a separate `useEffect` that re-subscribes when `timeframe` changes.

  *What breaks / degrades without a replacement:*
  - **Time axis tick marks disappear past the last candle.** LWC only renders tick
    marks where series data exists. There is no LWC API to inject tick marks into
    blank space — `IHorzScaleBehavior` (via `createChartEx`) could theoretically
    do this but requires reimplementing the entire horizontal scale from scratch.
  - **Right-scroll range shrinks to ~15 bars.** Currently users can scroll ~90 days
    to the right (whitespace coverage). Without it, only `rightOffset: 15` applies.
  - **Dual-chart crosshair sync loses its range.** The sync in `ChartArea.tsx` notes
    it works across whitespace regions — without whitespace, syncing past the last
    bar on one chart may not move the peer chart's crosshair.
- **Dual-chart crosshair sync** uses a `master` variable (`'left' | 'right' | null`)
  in `ChartArea.tsx`. The chart the mouse is on becomes master; crosshair-move
  events from the other chart are ignored entirely, preventing async bounce-back
  loops. When the source time exceeds the target chart's visible range
  (`timeScale().getVisibleRange()`), the time is clamped to the nearest boundary
  so the horizontal price crosshair stays visible on both charts. Master resets
  to `null` when the mouse leaves a chart (16 ms clear timer). Does not gate on
  `dataMap` membership — syncs at any timestamp on the shared time scale,
  including whitespace regions beyond the last candle.
- **VP hover RAF-batched**: The volume profile crosshair-move handler in
  `useChartBars` RAF-batches `coordinateToPrice` calls so at most one runs per
  frame. The RAF ID is tracked and cancelled in the effect cleanup to prevent
  fire-after-dispose on unmount.
- **VP hover same-bar skip**: `VolumeProfilePrimitive.setHoverPrice()` skips
  `_requestUpdate()` when the new price maps to the same bar as the previous
  hover (within half a tick). This avoids rebuilding the entire bar array and
  repainting all VP rows on every crosshair move.
- **Overlay label selector consolidation**: `useOverlayLabels` uses a single
  `useShallow()` selector (from `zustand/react/shallow`) instead of 16
  individual `useStore()` calls. This reduces store subscriptions from 16 to 1
  and batches the shallow-equality check into a single comparison per update.
- **Drawing mousemove RAF-throttled**: The main `onMouseMove` handler in
  `useChartDrawings` is wrapped in `requestAnimationFrame` so it fires at most
  once per frame (~60 Hz), preventing 100+ Hz mousemove storms from triggering
  redundant store updates and canvas repaints during drawing previews.
- **News events mousemove RAF-throttled**: The `useNewsEvents` mousemove handler
  defers `getBoundingClientRect` + hit testing to a RAF callback.
- **OHLC tooltip pre-created DOM**: The crosshair OHLC widget in `useChartWidgets`
  pre-creates span elements once and updates `.textContent` per frame, instead of
  rebuilding the DOM via `innerHTML` on every crosshair move. Uses a cached
  `Intl.NumberFormat` instance instead of per-call `toLocaleString`. Skips
  `render()` entirely when O/H/L/C values are unchanged (same candle), and only
  writes `.style.color` when bullish/bearish direction changes.
- **Quick-order cached psWidth**: `useQuickOrder`'s crosshair move handler caches
  `priceScale('right').width()` via `ResizeObserver` instead of reading it on
  every move (eliminates a layout reflow per crosshair event).
- **Hover hit-testing optimized**: `onHandleHover` in `drawingInputHandlers`
  moves `getBoundingClientRect` inside the RAF callback (not before the guard),
  skips drawing hit-tests when not in select mode, and uses
  `document.elementFromPoint` instead of looping `getBoundingClientRect` on
  every overlay target.
- **FRVP profile cached**: `drawings/frvpProfile.ts` keeps a dense array
  snapshot of each volume map (live trades go through `addVolumeAtPrice`, which
  updates map + snapshot) and caches the drawn rows per map version / settings /
  pixel height. Draw and hover no longer walk the map (~1M levels on BTC); tick
  rows thinner than a pixel are merged to one row per pixel (max volume, so the
  shape is unchanged).
- **Overlay sync coalescing**: `useOverlayLabels` and `useConditionLinesSync`
  funnel all sync triggers (scroll, drag mousemove, lastPrice tick, resize,
  wheel) through a single `scheduleSync()` per hook with one RAF flag. This
  prevents multiple `syncPosition()` passes per frame when chart drag and
  SignalR price ticks coincide.
- **Condition lines: no idle RAF loop**: `useConditionLinesSync` no longer runs
  a continuous `requestAnimationFrame` loop during pointer drag. Instead, it
  attaches a mousemove listener that routes through `scheduleSync()`.
- **ChartRefs bag memoized**: The `refs` object passed to all chart hooks is
  wrapped in `useMemo(() => ({...}), [])`. Every value in the bag is a
  `useRef` result (stable across renders). Without memoization, `refs` was a
  new object reference on every render, causing effects that list it as a
  dependency (e.g. `useConditionPreview`, `useConditionLinesSync`) to re-run
  and destroy/recreate state — most visibly, condition preview lines snapping
  back to their default positions during drag.
- **Go to date/time** (time scale right-click → "Go to…"): `ChartTimeScaleContextMenu` opens `GoToModal` (date picker + time input in NY timezone). On confirm, `goToTime()` in `CandlestickChart` re-enables `autoScale` on the right price scale, then calls `ts.setVisibleRange()` centered on the target timestamp (±half the current visible window). Re-enabling `autoScale` first is required — after initial bar load `autoScale` is disabled so users can drag vertically immediately, but without re-enabling it `setVisibleRange` only moves horizontally and the candles are off-screen. A `GoToMarkerPrimitive` renders a marker at the target time and is dismissed on the next chart click.
- **Timeframe-switch position preservation**: When switching timeframes on the same instrument, the chart preserves both the vertical (price scale) and horizontal (scroll) position set by the user. Before loading new bars, `useChartBars` snapshots `timeScale().scrollPosition()` (bars from the last bar to the right edge) and skips the `autoScale: true` reset that is only needed for new instruments. After `series.setData()`, `scrollToPosition(savedScrollPos, false)` restores horizontal position; vertical stays fixed automatically because `autoScale` remained `false`. New-instrument loads retain the existing reset behavior (autoScale → default 100-bar range → autoScale off). Drill-down (right-click → zoom into candle) overrides both cases and always sets the target logical range.
- **Saved chart history (across days)**: `persistentBarsCache.ts` keeps closed
  bars per contract+timeframe in IndexedDB (`ChartHistory` db; `bars` store holds
  the arrays, `meta` holds LRU records). Saved after each load, after each
  older-history fetch, and when a chart switches away. On load, `useHistoricalBars`
  uses the in-memory snapshot, else the saved bars, and fetches only from 2 periods
  before the last saved bar to now, then merges. If the gap is wider than one
  request (20000 bars) it falls back to the fetched bars alone. The last (possibly
  forming) bar is never saved; tick charts are never saved. Limits: 60 series
  (least recently used dropped first), 200k bars each. Nothing is saved when
  IndexedDB is unavailable (private mode); the chart then loads as before.
- **Server history cache (shared by all users)**: `backend/src/services/barCache.ts`
  serves `POST /public/bars` and `POST /market/bars`. Closed bars are kept in
  SQLite (`backend/data/bar-cache.db`) per series (source + instrument +
  timeframe; broker series also keyed by adapter name and live/sim). Each series
  has one contiguous coverage range; a request only fetches upstream what is
  missing: the tail since the newest stored bar (with 2 periods of overlap, which
  also corrects daily bars stored before their session really closed) and, only
  if the stored bars can't fill `limit`, older bars. Requests for one series run
  one at a time, and a just-fetched tail (with the forming bar) is reused for 5 s,
  so many users opening the same chart share one exchange request. An upstream
  error is never stored as "no bars". A gap wider than one request (20000 bars)
  restarts the coverage. Months and tick bars are not cached. Limits: 10M bars
  total, 500k per series, series unused for 30 days dropped (hourly sweep).
  Responses are oldest-first. Includes TopstepX/broker history: check the broker's
  market-data terms before sharing one user's fetched data with others.
- **Background-tab candle backfill**: When the browser tab is backgrounded,
  `requestAnimationFrame` is throttled (≤1 fps) or paused entirely.
  `handleQuote()` now synchronously flushes the previous `pendingBar` to the
  series whenever a new candle period is detected, preventing the old candle's
  final state from being silently overwritten. Additionally, a
  `visibilitychange` listener fires when the tab regains focus: it flushes any
  pending bar, then fetches bars from `lastBar.time → now` via
  `retrieveBars()` and patches them in with `series.update()` — no full reload,
  no loading spinner, no chart reset.
- **CountdownPrimitive per-frame psWidth cache**: `_syncHtml()` caches
  `priceScale('right').width()` for ~1ms (same approach as `PriceLevelLine`).
  `updatePrice()` skips reformat + repaint when the price value hasn't changed.
  `_formatPrice()` uses a cached `Intl.NumberFormat` instance.
