/**
 * What an account is allowed to do comes from OKX itself (key permissions, account mode,
 * instruments offered), so the app keeps no rules about countries.
 */
export interface OkxAccountConfig {
  uid: string;
  /** 1 spot only, 2 futures, 3 multi-currency margin, 4 portfolio margin. */
  acctLv: string;
  posMode: 'net_mode' | 'long_short_mode';
  /** Comma separated: read_only, trade, withdraw. */
  perm: string;
}

/** Why perpetuals can't be traded, or null when they can. */
export function tradingBlock(config: OkxAccountConfig, perpetuals: number): string | null {
  if (!config.perm.split(',').includes('trade')) {
    return 'This API key can only read. Create a key with the Trade permission to place orders.';
  }
  if (config.acctLv === '1') {
    return 'Your OKX account is in Spot mode. Switch the account mode to Futures in OKX to trade perpetuals.';
  }
  if (config.posMode === 'long_short_mode') {
    return 'Your OKX position mode is Long/Short. Switch it to One-way (net) in OKX to trade here.';
  }
  if (perpetuals === 0) {
    return "OKX doesn't offer perpetuals to this account (this depends on your region).";
  }
  return null;
}
