# Technical Indicators (Studies)

Library of classic technical indicators that can be added to any chart.

**Status:** Implemented (2026-11-30)

## Behaviour

- Toolbar → **Indicators**. The popup lists the built-in chart indicators (Market Depth, Bid/Ask Footprint, Volume) and then every study, grouped by section. Search matches name and section.
- Ticking a study adds it to the selected chart with default settings; unticking removes every copy of it.
- Hovering a ticked study shows **+** (add another copy, e.g. EMA 20 and EMA 200). Extra copies of single-line studies get a different colour.
- Studies are per chart and saved with the layout (survive refresh).
- Studies on the price chart are drawn over the candles. Oscillators get their own pane under the chart (dividers can be dragged to resize).
- The on-chart legend lists each study with its inputs (e.g. `EMA 20`, `BB 20 2`). Hover outlines the row (see-through, TradingView style) and shows settings / bin icons, lined up in one column on every row (rows never move or resize). Click a row → Settings / Remove menu. Double-click → settings.
- Settings dialog: **Inputs** (lengths, multipliers, source) and **Style** (one colour per line; histograms have an up and a down colour). Cancel reverts, Reset restores defaults.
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
| `frontend/src/components/chart/indicators/StudySettingsPopover.tsx` | Settings dialog |
| `frontend/src/components/chart/indicators/useChartIndicators.ts` | Popup rows and legend items (built-ins + studies) |
| `frontend/src/components/chart/indicators/IndicatorLegend.tsx` | On-chart legend |
| `frontend/src/components/chart/ChartToolbar.tsx` | Indicators popup (sections, add another, settings) |
| `frontend/src/store/slices/chartPanesSlice.ts` | `ChartPane.studies`, `addChartStudy` / `updateChartStudy` / `removeChartStudy` |
