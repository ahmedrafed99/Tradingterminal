/**
 * Website settings — the one place to change the brand, links and lists.
 * Everything on the page that names the product, its exchanges or the form choices reads from here.
 */
window.SITE_CONFIG = {
  brand: 'ChartingScope',
  tagline: 'Every market, one terminal.',

  /** Where "Open the terminal" goes. */
  appUrl: 'http://localhost:5173',
  /** Backend that receives the "List your exchange" form. */
  apiBase: 'http://localhost:3001',
  /** Shown as a fallback if the form can't be sent. Leave empty to hide. */
  contactEmail: '',

  /** Venues shown on the page. mode: 'view' = live charts without an account, 'trade' = connect and trade. */
  exchanges: [
    { name: 'Binance', market: 'Crypto spot & perps', mode: 'view' },
    { name: 'Bybit', market: 'Crypto spot & perps', mode: 'view' },
    { name: 'OKX', market: 'Crypto spot & perps', mode: 'view' },
    { name: 'Coinbase', market: 'Crypto spot', mode: 'view' },
    { name: 'Kraken', market: 'Crypto spot', mode: 'view' },
    { name: 'Hyperliquid', market: 'Perps, spot & TradFi', mode: 'trade' },
    { name: 'TopstepX', market: 'CME futures', mode: 'trade' },
  ],

  /** Form choices. */
  venueTypes: [
    'Crypto exchange',
    'Forex / CFD broker',
    'Futures broker or prop firm',
    'Stock broker',
    'Market data provider',
    'Other',
  ],
  interests: [
    'Market data only (view-only charts)',
    'Market data + trading',
    'Not sure yet',
  ],
};
