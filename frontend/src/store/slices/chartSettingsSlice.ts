// ---------------------------------------------------------------------------
// Chart Settings — bar colours, background
// ---------------------------------------------------------------------------
import { DEFAULT_CLOCK_TIMEZONE } from '../../utils/timezones';

export interface ChartSettingsState {
  chartSettings: {
    // Bars
    upColor: string;
    downColor: string;
    bodyVisible: boolean;
    borderVisible: boolean;
    borderUpColor: string;
    borderDownColor: string;
    wickUpColor: string;
    wickDownColor: string;
    wickVisible: boolean;

    // Canvas
    bgType: 'solid' | 'gradient';
    bgColor: string;
    gradientTopColor: string;
    gradientBottomColor: string;
    // Chart header (top-left)
    showSymbol: boolean;
    showTimeframe: boolean;
    showOhlc: boolean;
    showChangePct: boolean;
    showChangePoints: boolean;

    // Trading
    extendTradeZoneRight: boolean;
    showQuickOrder: boolean;

    // Market
    showPriceLimits: boolean;

    // Performance
    showFpsCounter: boolean;
    fpsCounterColor: string;

    // Toolbar clock — IANA zone id ('UTC' for plain UTC)
    clockTimezone: string;
  };
  setChartSettings: (patch: Partial<ChartSettingsState['chartSettings']>) => void;

  // Runtime — not a user setting; updated by usePriceLimitLines when price enters the 2% buffer.
  priceLimitBlocked: boolean;
  setPriceLimitBlocked: (blocked: boolean) => void;
}

export type ChartSettingsSlice = ChartSettingsState;

type Set = {
  (partial: Partial<ChartSettingsSlice>): void;
  (fn: (s: ChartSettingsSlice) => Partial<ChartSettingsSlice>): void;
};

export const CHART_SETTINGS_DEFAULTS: ChartSettingsState['chartSettings'] = {
  upColor: '#9598a1',
  downColor: '#0097a6',
  bodyVisible: true,
  borderVisible: false,
  borderUpColor: '#9598a1',
  borderDownColor: '#0097a6',
  wickUpColor: '#9598a1',
  wickDownColor: '#0097a6',
  wickVisible: true,

  bgType: 'solid',
  bgColor: '#000000',
  gradientTopColor: '#1e222d',
  gradientBottomColor: '#000000',
  showSymbol: true,
  showTimeframe: true,
  showOhlc: true,
  showChangePct: true,
  showChangePoints: true,

  extendTradeZoneRight: false,
  showQuickOrder: true,

  showPriceLimits: false,

  showFpsCounter: false,
  fpsCounterColor: '#808080',

  clockTimezone: DEFAULT_CLOCK_TIMEZONE,
};

export const createChartSettingsSlice = (set: Set): ChartSettingsSlice => ({
  chartSettings: { ...CHART_SETTINGS_DEFAULTS },
  setChartSettings: (patch) =>
    set((s) => ({ chartSettings: { ...s.chartSettings, ...patch } })),
  priceLimitBlocked: false,
  setPriceLimitBlocked: (blocked) => set({ priceLimitBlocked: blocked }),
});
