# Volume Indicator

Histogram of traded volume per candle along the bottom of the chart.

**Status:** Implemented (2026-11-29)

## Behaviour

- Toggle in the chart toolbar → **Indicators** → **Volume**. Per chart (each chart in a layout has its own on/off), saved with the layout.
- One bar per candle, drawn under the candles. Bar colour matches its candle (up / down candle colours), semi-transparent.
- Tallest visible bar reaches 20% of the chart height; heights re-fit to the visible range as you scroll or zoom.
- Bars with zero volume are not drawn.

## Indicator legend (all indicators)

Under the symbol label, each chart lists the indicators turned on for it (Market Depth, Bid/Ask Footprint, Volume, and every technical study — see `../studies/`). Hovering a row outlines it (see-through, TradingView style) and shows a settings icon (when the indicator has settings) and a bin icon. All rows share one width and height, so the icons line up and nothing moves. Clicking a row opens a small Settings / Remove menu. The chevron under the list collapses it to a button showing the count.

The indicator list is defined once in `frontend/src/components/chart/indicators/useChartIndicators.ts` and used by both the Indicators popup and the legend (`indicators/IndicatorLegend.tsx`). Add new built-in indicators there; technical studies go in `indicators/studies/catalog.ts`.

## Data

Reads the chart's own bar array (`Bar.v`) at draw time, so historical loads, history paging and live ticks show up without extra wiring. The live candle's volume grows from trade ticks (same source as range-mode FRVP).

## Files

| File | Role |
|---|---|
| `frontend/src/components/chart/VolumePrimitive.ts` | Series primitive that draws the histogram (constants: height ratio, width ratio, opacity) |
| `frontend/src/store/slices/chartPanesSlice.ts` | `ChartPane.volumeEnabled`, `setChartVolume` |
| `frontend/src/components/chart/hooks/useMarketDepth.ts` | Syncs `volumeEnabled` to the primitive |
| `frontend/src/components/chart/ChartToolbar.tsx` | Entry in the Indicators popup |
