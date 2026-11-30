import { create } from 'zustand';

/**
 * Bar replay session state — which chart is in replay and what it's doing.
 * Kept out of the main (persisted) store on purpose: a replay is a temporary
 * mode and must not survive a reload. Only the chosen speed is remembered.
 *
 * Phases:
 * - picking: the curtain line is shown; the user drags it to the start bar
 * - paused / playing: bars after the replay point are hidden and revealed one by one
 */
export type ReplayPhase = 'picking' | 'paused' | 'playing';

/** Playback speeds offered in the speed menu (bars per second at 1x = 1). */
export const REPLAY_SPEEDS = [0.5, 1, 2, 3, 5, 10] as const;
/** Time between two bars at 1x speed. */
export const REPLAY_BASE_INTERVAL_MS = 1000;

/** The next speed in REPLAY_SPEEDS, `steps` places up (+) or down (−), clamped to the ends. */
export function shiftSpeed(speed: number, steps: number): number {
  const list = REPLAY_SPEEDS as readonly number[];
  const i = list.indexOf(speed);
  const from = i < 0 ? list.indexOf(1) : i;
  return list[Math.max(0, Math.min(list.length - 1, from + steps))];
}

const SPEED_KEY = 'replay.speed';
const DEFAULT_SPEED = 1;

function loadSpeed(): number {
  try {
    const v = Number(localStorage.getItem(SPEED_KEY));
    return (REPLAY_SPEEDS as readonly number[]).includes(v) ? v : DEFAULT_SPEED;
  } catch { return DEFAULT_SPEED; }
}

interface ReplayState {
  /** Layout index of the chart in replay, or null when no replay runs. */
  chartId: number | null;
  phase: ReplayPhase | null;
  speed: number;
  /** Start (or restart) choosing the replay start bar on this chart. */
  pick: (chartId: number) => void;
  setPhase: (phase: ReplayPhase) => void;
  setSpeed: (speed: number) => void;
  exit: () => void;
}

export const useReplayStore = create<ReplayState>((set) => ({
  chartId: null,
  phase: null,
  speed: loadSpeed(),
  pick: (chartId) => set({ chartId, phase: 'picking' }),
  setPhase: (phase) => set((s) => (s.chartId === null ? {} : { phase })),
  setSpeed: (speed) => {
    try { localStorage.setItem(SPEED_KEY, String(speed)); } catch { /* storage blocked */ }
    set({ speed });
  },
  exit: () => set({ chartId: null, phase: null }),
}));
