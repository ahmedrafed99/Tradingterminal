# Feature: Multi-Chart Layouts

TradingView-style chart layouts: 1 to 16 charts in rows, columns, grids and mixed splits. Each chart has its own instrument, timeframe, market depth and footprint settings. Dividers are draggable. Instrument, timeframe, crosshair and time can be synced across the charts.

**Status**: Implemented (replaces the old single/dual chart toggle)

---

## UI

- **Layout button**: in the chart toolbar's right icon group (before the camera). Its icon is the current layout.
- **Picker dropdown**: one row per chart count (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16), the same catalog as TradingView (59 layouts). The current layout is highlighted.
- **Sync in layout** (toggles at the bottom of the picker):
  | Toggle | Effect |
  |---|---|
  | Symbol | Picking an instrument on any chart sets it on every chart on screen. Turning it on copies the selected chart's instrument to all. |
  | Interval | Same, for the timeframe. |
  | Crosshair | (default on) The chart under the mouse drives the crosshair (same time and price) on every other chart. If that time is outside another chart's visible range, that chart's crosshair is hidden. |
  | Time | Scrolling or zooming the chart under the mouse moves every other chart to the same time range. |
- **Selected chart**: clicking a chart selects it (blue border, only shown with 2+ charts). The toolbar (instrument, timeframe, indicators, recording), order panel, positions filter, alerts panel and watchlist all act on the selected chart.
- **Dividers**: 4px bars between charts. Drag to resize. A chart can shrink to at most 8% of its split. Sizes are remembered per layout.
- **New charts**: when a layout adds charts, they open with the selected chart's instrument and timeframe. Switching to a smaller layout keeps the hidden charts' settings for when you switch back.
- **Screenshot**: "Copy chart image" and "Custom snapshot" capture every chart on screen, composited at their on-screen positions.

Everything (layout, every chart's settings, divider sizes, sync toggles, selected chart) is saved in the browser and, for signed-in users, in account settings. A refresh restores it.

---

## How it works

### Layout catalog — `frontend/src/constants/chartLayouts.ts`
Each layout is a **split tree**: a leaf is one chart, a split puts its children in a `row` (side by side) or `col` (stacked). Chart indices go to leaves in depth-first order, so chart 0 is always the first leaf.
- `LAYOUT_GROUPS` is the catalog. To add a layout, add a line built with the helpers `row`, `col`, `cols(n)`, `rows(n)`, `grid(c, r)`, `gridCols(c, r)`.
- A layout's `id` is its serialized tree (e.g. `R(L,C(L,L,L))`), which is the value that gets saved.
- `computeLayoutGeometry(layout, sizes)` turns a tree + saved sizes into chart rectangles and dividers (fractions of the area). The chart area, the divider handles and the picker icons (`components/icons/LayoutIcon.tsx`) are all drawn from it.
- Split sizes are keyed by node path (`''` = root, `'0.1'` = second child of the first child).

### Store — `frontend/src/store/slices/chartPanesSlice.ts`
```ts
layoutId: string;
chartPanes: ChartPane[];          // { contract, timeframe, dom: DomSettings, bidAskEnabled }
selectedChart: number;
layoutSizes: Record<layoutId, Record<path, number[]>>;
layoutSync: { symbol, interval, crosshair, time };
setLayout, setSelectedChart, setChartContract(i, c), setChartTimeframe(i, tf),
setChartDom(i, patch), setChartBidAsk(i, on), setLayoutSplitSizes(layoutId, path, sizes), setLayoutSync(patch)
```
`setChartContract` / `setChartTimeframe` apply to every chart on screen when Symbol / Interval sync is on.

Selectors in `frontend/src/store/chartSelectors.ts`: `selectActivePane`, `selectActiveContract`, `selectActiveTimeframe`, `selectPane(s, i)`, `selectVisibleChartCount`, `visibleContracts(s)` and `selectVisibleContractIds` (a stable string key for effects).

**Migrating old settings**: `migrateLegacyChartSettings` converts the old shape (`contract`, `timeframe`, `dualChart`, `secondContract`, `secondTimeframe`, `splitRatio`, `dom*`/`secondDom*`, `bidAskEnabled`/`secondBidAskEnabled`, `orderLinkedToChart: 'left'|'right'`) into `chartPanes` + `layoutId`. It runs in the persist `merge` (browser storage) and in `useSettingsSync` (server-saved settings).

### Chart area — `frontend/src/components/chart/ChartArea.tsx`
- Charts are absolutely positioned from the geometry and keyed by chart index. Switching layouts never recreates a chart that stays on screen; it only resizes.
- Charts beyond the layout's count are unmounted, which stops their data feeds.
- A chart without an instrument shows "Select an instrument to get started" (clicking it selects that chart).
- While a divider is dragged, the charts get `pointer-events: none`. Size updates are throttled to one per animation frame.
- `CandlestickChart` takes `chartId: number | 'backtest'` (`ChartId` in `chart/hooks/types.ts`). Order, position and quick-order overlays render only on the selected chart.

### Shared bar cache — `frontend/src/components/chart/sharedBarsCache.ts`
- Every pane shares one bar cache, keyed by contract + timeframe (used by `useHistoricalBars`).
- A pane opening a contract+TF that another pane already shows copies that pane's live bars. It renders right away, with no network request and without re-sorting or re-deduplicating them. This doesn't apply to tick charts or to reloads after a reconnect.
- New panes render only the recent bar window and set up one per frame (see `docs/shared/candlestick-chart/` → Rendered bar window), so adding panes doesn't freeze the screen.
- Time sync widens each peer's rendered window (`ensureTimeRendered`) before moving it, so a peer can follow a pane scrolled further back.
- When a pane switches TF or contract, or closes, its bars are kept as a snapshot (at most 30). Reopening that contract+TF only fetches the missing bars.

### Sync — `frontend/src/components/chart/hooks/useLayoutChartSync.ts`
- The chart the mouse is physically inside (panel `mouseenter`/`mouseleave`) is the only one allowed to drive the others. This blocks echoes from programmatic crosshair moves.
- A crosshair leaving the plot clears the other charts after 16ms, unless the quick-order (+) button is hovered. Echoes of our own clears are swallowed with a per-chart `clearing` set.
- Quick-order drag mirrors the crosshair directly through each chart's `setPeerSync` callback.
- Time sync uses `subscribeVisibleTimeRangeChange` → `setVisibleRange` on the others.
- It re-subscribes when the layout or the set of mounted charts changes. It also re-subscribes whenever a pane creates or removes its chart instance (`CandlestickChart` `onChartInstanceChange` → `chartEpoch` in `ChartArea`). Without that, a pane recreating its chart after the sync subscribed would leave the sync driving a dead chart. React dev mode does exactly this to newly added panes. It waits up to 30 frames for all charts, then syncs whichever exist.
- Peers whose chart was removed (layout shrank) are skipped. A peer that has no bars yet, or none in view, is cleared instead of moved, because the chart library throws in that case.

### Order panel
The order panel follows the selected chart's tradable instrument. `orderLinkedToChart` is now a chart index (or null).
