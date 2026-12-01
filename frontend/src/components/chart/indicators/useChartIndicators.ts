import { useStore } from '../../../store/useStore';
import type { StudyInstance } from '../../../store/slices/chartPanesSlice';
import { STUDIES, defaultColors, defaultParams, getStudyDef, studyLabel, type StudyDef, studyDisplay } from './studies/catalog';

/** One row of the Indicators popup: on/off state for a given chart, plus an optional settings dialog. */
export interface ChartIndicator {
  id: string;
  label: string;
  /** Popup section the row is listed under. */
  category: string;
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
  /** Swatch shown next to the name in the Indicators popup. */
  color: string | null;
  /** Opens this indicator's settings for the chart; null = no settings. */
  openSettings: (() => void) | null;
  /** Studies: how many copies are on the chart, and adding one more (e.g. a second EMA). */
  count?: number;
  addAnother?: () => void;
}

/** One row of the on-chart indicator legend. */
export interface LegendItem {
  key: string;
  label: string;
  openSettings: (() => void) | null;
  remove: () => void;
  /** Drawn in its own pane under the chart (its legend sits inside that pane). */
  pane: boolean;
  /** Show the study's values after its name. */
  showValues: boolean;
}

/** Event the Indicators popup listens to for opening Market Depth settings (edits the selected chart). */
export const OPEN_DOM_SETTINGS_EVENT = 'open-dom-settings';
/** Event the Indicators popup listens to for opening a study's settings. Detail: StudySettingsTarget. */
export const OPEN_STUDY_SETTINGS_EVENT = 'open-study-settings';
export interface StudySettingsTarget { chartIndex: number; uid: string }

export const BUILT_IN_CATEGORY = 'Chart';

const NO_STUDIES: StudyInstance[] = [];
const store = () => useStore.getState();

export function openStudySettings(target: StudySettingsTarget): void {
  window.dispatchEvent(new CustomEvent<StudySettingsTarget>(OPEN_STUDY_SETTINGS_EVENT, { detail: target }));
}

/** Colours given to extra copies of a study (2nd EMA, 3rd EMA...) so they can be told apart. */
const COPY_COLORS = ['#2962ff', '#e91e63', '#26a69a', '#ffeb3b', '#9c6ade', '#ff9800', '#00bcd4'];

/** `copyIndex` = how many copies of this study are already on the chart. */
function newStudy(def: StudyDef, copyIndex: number): StudyInstance {
  const colors = defaultColors(def);
  const firstKey = def.outputs[0]?.key;
  if (copyIndex > 0 && firstKey && def.outputs.length === 1) {
    const start = Math.max(0, COPY_COLORS.indexOf(colors[firstKey]));
    colors[firstKey] = COPY_COLORS[(start + copyIndex) % COPY_COLORS.length];
  }
  return {
    uid: `${def.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    type: def.id,
    params: defaultParams(def),
    colors,
  };
}

function firstColor(inst: StudyInstance, def: StudyDef): string | null {
  const key = def.outputs[0]?.key;
  return (key && inst.colors?.[key]) || def.outputs[0]?.color || null;
}

/**
 * Every chart indicator, with its state on chart `chartIndex`: the built-in
 * ones (Market Depth, Bid/Ask, Volume) then every study in the catalog.
 * Single list shared by the Indicators popup — add built-ins here, studies in studies/catalog.ts.
 */
export function useChartIndicators(chartIndex: number): ChartIndicator[] {
  const pane = useStore((s) => s.chartPanes[chartIndex]);
  if (!pane) return [];

  const studies = pane.studies ?? NO_STUDIES;
  const openDomSettings = () => {
    store().setSelectedChart(chartIndex);
    window.dispatchEvent(new Event(OPEN_DOM_SETTINGS_EVENT));
  };

  const builtIns: ChartIndicator[] = [
    {
      id: 'market-depth',
      label: 'Market Depth',
      category: BUILT_IN_CATEGORY,
      enabled: pane.dom.enabled,
      setEnabled: (enabled) => store().setChartDom(chartIndex, { enabled }),
      color: pane.dom.color,
      openSettings: openDomSettings,
    },
    {
      id: 'bid-ask',
      label: 'Bid/Ask Footprint',
      category: BUILT_IN_CATEGORY,
      enabled: pane.bidAskEnabled,
      setEnabled: (enabled) => store().setChartBidAsk(chartIndex, enabled),
      color: null,
      openSettings: null,
    },
    {
      id: 'volume',
      label: 'Volume',
      category: BUILT_IN_CATEGORY,
      enabled: pane.volumeEnabled,
      setEnabled: (enabled) => store().setChartVolume(chartIndex, enabled),
      color: null,
      openSettings: null,
    },
  ];

  const studyRows: ChartIndicator[] = STUDIES.map((def) => {
    const mine = studies.filter((s) => s.type === def.id);
    const add = () => store().addChartStudy(chartIndex, newStudy(def, mine.length));
    return {
      id: `study-${def.id}`,
      label: def.name,
      category: def.category,
      enabled: mine.length > 0,
      setEnabled: (enabled) => (enabled ? add() : store().removeChartStudy(chartIndex, { type: def.id })),
      color: mine[0] ? firstColor(mine[0], def) : null,
      openSettings: mine[0] ? () => openStudySettings({ chartIndex, uid: mine[0].uid }) : null,
      count: mine.length,
      addAnother: add,
    };
  });

  return [...builtIns, ...studyRows];
}

/** What the on-chart legend lists: enabled built-ins, then each study on the chart. */
export function useChartLegendItems(chartIndex: number): LegendItem[] {
  const indicators = useChartIndicators(chartIndex);
  const studies = useStore((s) => s.chartPanes[chartIndex]?.studies ?? NO_STUDIES);

  const builtIns: LegendItem[] = indicators
    .filter((ind) => ind.category === BUILT_IN_CATEGORY && ind.enabled)
    .map((ind) => ({
      key: ind.id,
      label: ind.label,
      openSettings: ind.openSettings,
      remove: () => ind.setEnabled(false),
      pane: false,
      showValues: false,
    }));

  const studyItems: LegendItem[] = [];
  for (const inst of studies) {
    const def = getStudyDef(inst.type);
    if (!def) continue;
    studyItems.push({
      key: inst.uid,
      label: studyLabel(def, inst.params),
      openSettings: () => openStudySettings({ chartIndex, uid: inst.uid }),
      remove: () => store().removeChartStudy(chartIndex, { uid: inst.uid }),
      pane: def.pane,
      showValues: studyDisplay(def, inst.display).legendValues,
    });
  }

  return [...builtIns, ...studyItems];
}
