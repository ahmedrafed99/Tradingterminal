/** The price move in percent shown beside a P&L, e.g. "(+0.45%)". Always on, never toggled. */
export function PnlPercent({ value, className = '' }: { value: number | null; className?: string }) {
  if (value == null) return null;
  // Rounded first, so a move too small to show doesn't read as "-0.00%"
  const shown = Number(value.toFixed(2)) || 0;
  const color = shown > 0 ? 'text-(--color-buy)' : shown < 0 ? 'text-(--color-sell)' : 'text-(--color-text-muted)';
  return (
    <span className={`font-normal ${color} ${className}`}>
      ({shown > 0 ? '+' : ''}{shown.toFixed(2)}%)
    </span>
  );
}
