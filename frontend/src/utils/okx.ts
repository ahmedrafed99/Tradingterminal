/** OKX contract ids are `OKX.<instId>` (live) or `OKX.DEMO.<instId>` (demo), e.g. BTC-USDT-SWAP. */
const PREFIXES = ['OKX.DEMO.', 'OKX.'];

export function isOkxId(id: string | null | undefined): boolean {
  return !!id && id.startsWith('OKX.');
}

/** `OKX.BTC-USDT-SWAP` → `BTCUSDT`. */
export function symbolOfOkxId(id: string): string {
  const prefix = PREFIXES.find((p) => id.startsWith(p));
  return id.slice(prefix?.length ?? 0).split('-').slice(0, 2).join('');
}
