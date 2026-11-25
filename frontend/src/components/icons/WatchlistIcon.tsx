/** Bookmark ribbon with a star — the watchlist panel's rail icon. */
export function WatchlistIcon({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M6.5 3.5h15v21l-7.5-6-7.5 6z" />
      <path d="M14 7.4l1.5 3.1 3.4.5-2.45 2.4.58 3.4L14 15.2l-3.03 1.6.58-3.4-2.45-2.4 3.4-.5z" />
    </svg>
  );
}
