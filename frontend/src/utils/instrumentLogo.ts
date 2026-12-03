import {
  ENERGY, FIAT_CURRENCIES, FLAG_OVERRIDES, INDICES, METALS,
  type BadgeStyle, type EnergyKind,
} from '../constants/instrumentLogos';

export type InstrumentLogoSpec =
  | { kind: 'forex'; base: string; quote: string }
  | { kind: 'metal'; badge: BadgeStyle; quoteFlag: string }
  | { kind: 'index'; badge: BadgeStyle; flag: string }
  | { kind: 'energy'; energy: EnergyKind; from: string; to: string }
  | { kind: 'crypto'; base: string }
  | { kind: 'monogram'; text: string; hue: number };

export function currencyFlag(code: string): string {
  return FLAG_OVERRIDES[code] ?? code.slice(0, 2).toLowerCase();
}

/** Brokers decorate names ("EUR/USD", "#US30", "XAUUSD.m", "EURUSDpro") — keep the symbol itself. */
export function normalizeSymbol(name: string): string {
  return name
    .replace(/[#/]/g, '')
    .split(/[._\s]/)[0]
    .replace(/(?<=^[A-Z0-9]{6})[a-z-]+$/, '')
    .toUpperCase();
}

export function monogram(name: string): Extract<InstrumentLogoSpec, { kind: 'monogram' }> {
  const symbol = normalizeSymbol(name) || name;
  let hash = 0;
  for (const ch of symbol) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  return { kind: 'monogram', text: symbol.slice(0, 2), hue: hash };
}

/** Which logo a broker (CFD) symbol gets. Anything unrecognised gets its own coloured monogram. */
export function instrumentLogoSpec(name: string): InstrumentLogoSpec {
  const symbol = normalizeSymbol(name);

  const energy = ENERGY.find((e) => e.names.test(symbol));
  if (energy) return { kind: 'energy', energy: energy.kind, from: energy.from, to: energy.to };

  const stockIndex = INDICES.find((i) => i.names.test(symbol));
  if (stockIndex) return { kind: 'index', badge: stockIndex.badge, flag: stockIndex.flag };

  const metal = METALS[symbol.slice(0, 3)];
  const metalQuote = symbol.slice(3, 6);
  if (metal && FIAT_CURRENCIES.has(metalQuote)) return { kind: 'metal', badge: metal, quoteFlag: currencyFlag(metalQuote) };

  const base = symbol.slice(0, 3);
  const quote = symbol.slice(3);
  if (FIAT_CURRENCIES.has(base) && FIAT_CURRENCIES.has(quote)) {
    return { kind: 'forex', base: currencyFlag(base), quote: currencyFlag(quote) };
  }

  const coin = /^([A-Z0-9]{2,10}?)(?:USDT|USD|EUR|GBP|JPY|AUD|BTC)$/.exec(symbol)?.[1];
  if (coin && !FIAT_CURRENCIES.has(coin)) return { kind: 'crypto', base: coin };

  return monogram(name);
}
