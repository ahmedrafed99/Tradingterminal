export interface TradingSwitchSlice {
  /**
   * Safety lock: blocks new trades on every account; positions and open orders are never
   * touched. Not persisted, so the app always loads with trading disabled.
   */
  newTradesOff: boolean;
  /** Counts refused attempts so the enable button can flash. */
  blockedAttempts: number;
  setNewTradesOff: (off: boolean) => void;
  noteBlockedAttempt: () => void;
}

type Set = (partial: Partial<TradingSwitchSlice> | ((s: TradingSwitchSlice) => Partial<TradingSwitchSlice>)) => void;

export function createTradingSwitchSlice(set: Set): TradingSwitchSlice {
  return {
    newTradesOff: true,
    blockedAttempts: 0,
    setNewTradesOff: (off) => set({ newTradesOff: off }),
    noteBlockedAttempt: () => set((s) => ({ blockedAttempts: s.blockedAttempts + 1 })),
  };
}
