/** Hexagon gear: the chart's settings icon (bottom-right chart button, indicator settings). */
export function ChartSettingsIcon({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" className={className} style={{ flexShrink: 0 }}>
      <polygon points="8,1 13.66,4.25 13.66,11.75 8,15 2.34,11.75 2.34,4.25" strokeLinejoin="round" />
      <circle cx="8" cy="8" r="2.5" />
    </svg>
  );
}
