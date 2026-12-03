/**
 * What broker (CFD) symbols are made of, so each can get a logo.
 * Add a currency or symbol here and every logo in the app picks it up.
 */

/** Currencies shown as a flag. The flag is the code's first two letters (ISO 4217), unless overridden. */
export const FIAT_CURRENCIES: ReadonlySet<string> = new Set([
  'USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'NZD', 'CAD', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF',
  'RON', 'BGN', 'HRK', 'ISK', 'TRY', 'RUB', 'ZAR', 'MXN', 'BRL', 'ARS', 'CLP', 'COP', 'PEN', 'SGD',
  'HKD', 'CNH', 'CNY', 'TWD', 'KRW', 'INR', 'PKR', 'THB', 'IDR', 'MYR', 'PHP', 'VND', 'ILS', 'AED',
  'SAR', 'QAR', 'KWD', 'EGP', 'NGN', 'KES',
]);

export const FLAG_OVERRIDES: Record<string, string> = { CNH: 'cn' };

export interface BadgeStyle {
  text: string;
  /** Gradient, top to bottom. */
  from: string;
  to: string;
  ink: string;
}

export const METALS: Record<string, BadgeStyle> = {
  XAU: { text: 'Au', from: '#f9dc7a', to: '#c8901a', ink: '#3d2a00' },
  XAG: { text: 'Ag', from: '#eef1f5', to: '#9aa3ae', ink: '#22272e' },
  XPT: { text: 'Pt', from: '#d9e6ee', to: '#7f98a8', ink: '#142630' },
  XPD: { text: 'Pd', from: '#e6dfd6', to: '#a2927f', ink: '#2b2218' },
  XCU: { text: 'Cu', from: '#f0ac7e', to: '#a8552a', ink: '#331303' },
};

export type EnergyKind = 'oil' | 'gas';

export const ENERGY: Array<{ names: RegExp; kind: EnergyKind; from: string; to: string }> = [
  { names: /^(XTIUSD|USOIL|WTI|USWTI|SPOTCRUDE|CL-?OIL)/, kind: 'oil', from: '#4a5160', to: '#1b1f27' },
  { names: /^(XBRUSD|UKOIL|BRENT|UKBRENT|SPOTBRENT)/, kind: 'oil', from: '#2f6f6a', to: '#0f2f2d' },
  { names: /^(XNGUSD|NATGAS|NGAS|USNATGAS)/, kind: 'gas', from: '#4b8df0', to: '#1c3f8f' },
];

/** Stock indices: a number badge in the index's colour, with the market's flag in the corner. */
export const INDICES: Array<{ names: RegExp; flag: string; badge: BadgeStyle }> = [
  index(/^(US30|DJ30|DJI30|WS30)/, 'us', '30', '#3d8bd9', '#17528f'),
  index(/^(US500|SPX500|SP500)/, 'us', '500', '#e0525c', '#9c1f2b'),
  index(/^(NAS100|USTEC|US100|NDX100)/, 'us', '100', '#2fb3c9', '#0f6d80'),
  index(/^(US2000|RUSSELL)/, 'us', '2K', '#8b6fd6', '#4d348f'),
  index(/^(GER40|DE40|GER30|DE30|DAX)/, 'de', '40', '#3b4a6b', '#141b2e'),
  index(/^(UK100|FTSE)/, 'gb', '100', '#4f6fd0', '#1f347d'),
  index(/^(JPN225|JP225|NIKKEI)/, 'jp', '225', '#d9566f', '#8f1f3a'),
  index(/^(AUS200|AU200)/, 'au', '200', '#2e9e78', '#12583f'),
  index(/^(FRA40|F40|FR40|CAC)/, 'fr', '40', '#5a7be0', '#2a3f95'),
  index(/^(EU50|EUSTX50|STOXX50)/, 'eu', '50', '#4a63c4', '#1d2d73'),
  index(/^(ESP35|ES35|SPA35)/, 'es', '35', '#e08a3c', '#99500f'),
  index(/^(IT40|ITA40)/, 'it', '40', '#3aa862', '#176234'),
  index(/^(NETH25|NL25)/, 'nl', '25', '#ee8d45', '#a64e11'),
  index(/^(SWI20|CH20)/, 'ch', '20', '#d64a4a', '#8c1c1c'),
  index(/^(HK50|HSI)/, 'hk', '50', '#c9475e', '#821a30'),
  index(/^(CHINA50|CN50)/, 'cn', '50', '#d6553d', '#8f2513'),
];

function index(names: RegExp, flag: string, text: string, from: string, to: string) {
  return { names, flag, badge: { text, from, to, ink: '#ffffff' } };
}
