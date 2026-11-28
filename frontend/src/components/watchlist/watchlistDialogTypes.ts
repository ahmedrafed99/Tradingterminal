/** Which watchlist dialog is open (one at a time). */
export type WatchlistDialog =
  | { kind: 'new' }
  | { kind: 'import' }
  | { kind: 'open' }
  | { kind: 'copy' | 'rename' | 'clear' | 'delete'; id: string };
