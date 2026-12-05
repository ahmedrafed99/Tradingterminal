/** Marks a connection or account that lives on an exchange's test network. */
export function TestnetTag({ className = '' }: { className?: string }) {
  return (
    <span className={`text-[11px] text-(--color-text-medium) border border-(--color-border) rounded ${className}`} style={{ padding: '1px 6px' }}>
      Testnet
    </span>
  );
}
