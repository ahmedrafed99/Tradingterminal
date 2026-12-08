/** Marks a connection or account that lives on an exchange's test network (`name`: what it calls it). */
export function TestnetTag({ className = '', name = 'Testnet' }: { className?: string; name?: string }) {
  return (
    <span className={`text-[11px] text-(--color-text-medium) border border-(--color-border) rounded ${className}`} style={{ padding: '1px 6px' }}>
      {name}
    </span>
  );
}
