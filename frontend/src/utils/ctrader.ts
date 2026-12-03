/** cTrader contract ids are `CT.<accountId>.<symbolId>` — symbol ids differ per broker. */
export const CTRADER_ID_PREFIX = 'CT.';

export function isCTraderId(id: string | null | undefined): boolean {
  return !!id && id.startsWith(CTRADER_ID_PREFIX);
}
