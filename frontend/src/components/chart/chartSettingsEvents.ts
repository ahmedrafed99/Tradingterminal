/** Settings dialog sections, in sidebar order. */
export type ChartSettingsCategory = 'bars' | 'canvas' | 'trading' | 'market' | 'events';

export const OPEN_CHART_SETTINGS_EVENT = 'open-chart-settings';

/** Ask the chart settings button to open the Settings dialog, optionally on a given section. */
export function openChartSettings(category?: ChartSettingsCategory): void {
  window.dispatchEvent(new CustomEvent(OPEN_CHART_SETTINGS_EVENT, { detail: { category } }));
}
