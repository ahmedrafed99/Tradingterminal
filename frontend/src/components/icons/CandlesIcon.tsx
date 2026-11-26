/** Two candlesticks — bar / timeframe actions (chart menu). */
export function CandlesIcon({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M8 3v3M8 18v3M16 6v4M16 16v2" />
      <rect x="5" y="6" width="6" height="12" rx="1" />
      <rect x="13" y="10" width="6" height="6" rx="1" />
    </svg>
  );
}
