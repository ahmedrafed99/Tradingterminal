export function ChevronUp({ size = 10, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" className={className}>
      <path d="M2.5 6.25L5 3.75L7.5 6.25" />
    </svg>
  );
}
