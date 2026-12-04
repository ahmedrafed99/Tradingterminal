import { useStore } from '../store/useStore';

/**
 * Currency sign for money shown in the app. It follows the active account: brokers
 * report `Account.currency` when it can differ from US dollars (e.g. cTrader).
 */
const DEFAULT_CURRENCY = 'USD';

const cache = new Map<string, string>();

/** "EUR" → "€". A code the browser doesn't know is shown as itself. */
export function symbolForCurrency(code: string): string {
  let symbol = cache.get(code);
  if (symbol === undefined) {
    try {
      symbol = new Intl.NumberFormat('en-US', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' })
        .formatToParts(0)
        .find((p) => p.type === 'currency')?.value ?? code;
    } catch {
      symbol = code;
    }
    cache.set(code, symbol);
  }
  return symbol;
}

type AccountsState = Pick<ReturnType<typeof useStore.getState>, 'accounts' | 'activeAccountId'>;

const selectSymbol = (s: AccountsState) =>
  symbolForCurrency(s.accounts?.find((a) => a.id === s.activeAccountId)?.currency || DEFAULT_CURRENCY);

const selectCode = (s: AccountsState) =>
  s.accounts?.find((a) => a.id === s.activeAccountId)?.currency || DEFAULT_CURRENCY;

/** ISO code of the active account's money, e.g. USD. */
export const useCurrencyCode = () => useStore(selectCode);

/** For components: re-renders when the active account changes. */
export const useCurrencySymbol = () => useStore(selectSymbol);

/** For code outside React (chart labels, notifications). */
export const currencySymbol = () => selectSymbol(useStore.getState());
