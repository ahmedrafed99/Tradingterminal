/** Hyperliquid contract ids are `HL.<coin>` (live) or `HL.TEST.<coin>` (testnet). */
const PREFIXES = ['HL.TEST.', 'HL.'];

export function isHyperliquidId(id: string | null | undefined): boolean {
  return !!id && id.startsWith('HL.');
}

export function coinOfHyperliquidId(id: string): string {
  const prefix = PREFIXES.find((p) => id.startsWith(p));
  return prefix ? id.slice(prefix.length) : id;
}
