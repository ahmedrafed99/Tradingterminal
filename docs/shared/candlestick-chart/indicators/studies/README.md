# Technical Indicators (Studies)

Library of classic technical indicators that can be added to any chart.

**Status:** Implemented (2026-11-30)

## Behaviour

- Toolbar → **Indicators**. The popup lists the built-in chart indicators (Market Depth, Bid/Ask Footprint, Volume) and then every study, grouped by section. Search matches name and section.
- No checkboxes: click a study's row to add it to the selected chart with default settings. Each click adds another copy (e.g. EMA 20 and EMA 200); extra copies of single-line studies get a different colour. Built-in rows (Market Depth, Bid/Ask, Volume) toggle on/off on click.
- Indicators on the chart have an orange name (no row background), with `×2` when there are copies. Hover shows a **+ Add** pill (add another copy; for Market Depth / Bid/Ask / Volume when off, turn it on) and a bin that removes every copy (settings open from the chart legend). The buttons sit at the right edge, with **+ Add** always rightmost. The list has no visible scrollbar (scroll with the wheel). Price-chart indicator labels on the price scale have the axis tick, so they're the same width as the other price labels.
- Studies are per chart and saved with the layout (survive refresh).
- Studies on the price chart are drawn over the candles. Oscillators get their own pane under the chart (dividers can be dragged to resize). Dividers are a faint line, brighter on hover.
- Oscillator panes fit their scale to the visible values, always keeping the reference lines (RSI 70/30, Stochastic 80/20...) in view.
- Legend: price-chart studies are listed under the symbol; each pane study's legend sits at the top-left of its own pane (like TradingView). Each row shows the study's values in its line colours: at the crosshair, or the last bar when the cursor is off the chart.
- Double-click a study line on the price chart (within ~6px), or anywhere in a study's pane → that study's settings. A double-click on a candle away from any study line still opens the chart settings. Hovering a study line (within ~6px, in any pane) shows a hand cursor; the line is not highlighted.
- The on-chart legend lists each study with its inputs (e.g. `EMA 20`, `BB 20 2`). Hover outlines the row (see-through, TradingView style) and shows settings / bin icons, lined up in one column on every row (rows never move or resize). Click a row → Settings / Remove menu. Double-click → settings.
- Settings dialog (laid out like the FRVP settings dialog, the reference): **Input** (lengths, multipliers, source; all fields the same size) and **Style** (one colour per line, the swatch right after the label in the same column as the Input fields; histograms have an up and a down colour. For lines, the colour button also previews the line, and its picker has **Thickness** (1–4px) and **Line style** (solid / dashed / dotted), saved in `StudyInstance.lines` with the same fields and options as drawings. Checkboxes for **Labels on price scale**, **Price line** (dotted line at the last value, default off) and **Values in legend**). Price-scale labels default to on, except multi-line studies on the price chart (bands, Supertrend); legend values default to on. Saved per study (`StudyInstance.display`). Cancel reverts.
- Values update live with each tick (throttled to 4×/s), follow history paging, and respect bar replay.

## Catalog

| Section | Studies | Where |
|---|---|---|
| Moving averages | SMA, EMA, WMA, DEMA, TEMA, Hull MA, VWMA, VWAP (resets 00:00 UTC) | Price chart |
| Bands & channels | Bollinger Bands, Keltner Channels, Donchian Channels, Envelopes | Price chart |
| Trend | Parabolic SAR, Supertrend | Price chart |
| Trend | ADX / DMI, Awesome Oscillator | Own pane |
| Oscillators | RSI, MACD, Stochastic, Stochastic RSI, CCI, Williams %R, Rate of Change, Momentum | Own pane |
| Volume | On Balance Volume, Money Flow Index, Chaikin Money Flow | Own pane |
| Volatility | ATR, Bollinger Bandwidth, Historical Volatility | Own pane |

## Price-scale labels

Labels of studies on the price chart go through the chart's shared label system (the axis coordinator in `DrawingsPrimitive`, same as horizontal lines, orders, alerts, conditions…), so they follow its rules: no overlaps (stacked one label height apart), pushed clear of the current-price / countdown badge, drawn under a dragged order label and a selected line's label, and under the crosshair label. Same number format as the other labels. They update with each recompute (up to 4×/s while ticks stream).

Studies in their own pane (RSI, MACD…) keep the chart library's labels — nothing else shares that scale.

## Adding a study

Add one entry to `STUDIES` in `catalog.ts`: inputs (`params`), plotted lines (`outputs`: line / dots / histogram), optional reference `levels` and fixed `range`, and a `compute` function over the bar arrays. The popup, legend, settings dialog and renderer pick it up automatically. Shared maths (SMA, EMA, RMA, WMA, stdev, highest/lowest, RSI, stochastic, true range) is in `math.ts`.

## How it draws

Each study output is a chart-library series (line, dots or histogram). Values are computed over the whole loaded history (so long averages are warmed up) but only the rendered bar window is drawn — the same window as the candles (see `barWindow.ts`), so studies never stretch the time axis. A small primitive on the candle series checks a fingerprint of the bars on each redraw and recomputes when they change.

## Files

| File | Role |
|---|---|
| `frontend/src/components/chart/indicators/studies/catalog.ts` | Study definitions (inputs, outputs, compute), labels, defaults |
| `frontend/src/components/chart/indicators/studies/math.ts` | Numeric helpers |
| `frontend/src/components/chart/indicators/studies/StudiesController.ts` | Creates series/panes, recomputes on bar changes |
| `frontend/src/components/chart/indicators/studies/useChartStudies.ts` | Syncs the chart's saved studies to the controller |
| `frontend/src/components/chart/indicators/studies/studyLegendStore.ts` | Live legend values + pane positions (controller → legends) |
| `frontend/src/components/chart/indicators/StudySettingsPopover.tsx` | Settings dialog |
| `frontend/src/components/chart/indicators/useChartIndicators.ts` | Popup rows and legend items (built-ins + studies) |
| `frontend/src/components/chart/indicators/IndicatorLegend.tsx` | On-chart legend (`IndicatorLegend` under the symbol, `StudyPaneLegends` inside study panes) |
| `frontend/src/components/chart/hooks/useChartInteraction.ts` | Candle double-click → chart settings (skipped when on a study line) |
| `frontend/src/components/chart/ChartToolbar.tsx` | Indicators popup (sections, add another, settings) |
| `frontend/src/store/slices/chartPanesSlice.ts` | `ChartPane.studies`, `addChartStudy` / `updateChartStudy` / `removeChartStudy` |
