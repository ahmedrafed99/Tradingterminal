/** What an account has open, and how the account list words it. */
export interface OpenExposure {
  positions: number;
  orders: number;
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** Positions come first; orders are named alone only without one. The tooltip has both. */
export function exposureText({ positions, orders }: OpenExposure): { label: string; title: string } {
  const parts = [
    positions > 0 ? count(positions, 'position') : null,
    orders > 0 ? count(orders, 'order') : null,
  ].filter((p): p is string => p != null);
  return { label: parts[0] ?? '', title: parts.join(', ') };
}
