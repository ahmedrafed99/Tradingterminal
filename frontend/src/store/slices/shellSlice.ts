/**
 * What was on screen last time, so a page load can hold each part's place
 * while the sign-in and the broker connection are still being restored.
 * Only the layout is remembered, never balances, orders or positions.
 */

/** Parts of the app shell that only exist once the user / broker is known. */
export type ShellPart = 'topBar' | 'trading' | 'alerts' | 'layouts';

export type ShellParts = Record<ShellPart, boolean>;

export interface ShellSlice {
  shellParts: Partial<ShellParts>;
  setShellParts: (parts: ShellParts) => void;
  /** True from page load until the saved sign-in and connections have answered. */
  restoringSession: boolean;
  endSessionRestore: () => void;
  /** Width of the price scale per instrument, once its candles were drawn. */
  priceScaleWidths: Record<string, number>;
  rememberPriceScaleWidth: (contractId: string, width: number) => void;
}

type Set = (fn: (s: ShellSlice) => Partial<ShellSlice> | ShellSlice) => void;

export const createShellSlice = (set: Set): ShellSlice => ({
  shellParts: {},
  setShellParts: (shellParts) => set(() => ({ shellParts })),
  restoringSession: true,
  endSessionRestore: () => set(() => ({ restoringSession: false })),
  priceScaleWidths: {},
  rememberPriceScaleWidth: (contractId, width) =>
    set((s) => (s.priceScaleWidths[contractId] === width
      ? s
      : { priceScaleWidths: { ...s.priceScaleWidths, [contractId]: width } })),
});

/** The part exists now, or it did last time and the answer is still on its way. */
export const selectShellPart = (s: ShellSlice, part: ShellPart, live: boolean): boolean =>
  live || (s.restoringSession && !!s.shellParts[part]);

/** Space is held for broker data that has not arrived: show it empty, not "none". */
export const selectAwaitingBroker = (s: ShellSlice & { connected: boolean }): boolean =>
  s.restoringSession && !s.connected && !!s.shellParts.trading;
