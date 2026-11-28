/** Which watchlist dialog is open (one at a time). */
export type WatchlistDialog =
  | { kind: 'new' }
  | { kind: 'import' }
  | { kind: 'open' }
  | { kind: 'copy' | 'rename' | 'clear' | 'delete' | 'share'; id: string }
  /** A list someone shares with me: copy it to my lists / stop following it. */
  | { kind: 'copyFollowed' | 'unfollow'; id: string };
