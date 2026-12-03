/**
 * cTrader Open API — message ids and enums (JSON-over-WebSocket flavour).
 * Source of truth: Spotware OpenApiModelMessages.proto. Keep every number here so a
 * wrong id is a one-line fix.
 */
export const PT = {
  ERROR_RES: 50,
  HEARTBEAT: 51,
  APP_AUTH_REQ: 2100,
  APP_AUTH_RES: 2101,
  ACCOUNT_AUTH_REQ: 2102,
  ACCOUNT_AUTH_RES: 2103,
  NEW_ORDER_REQ: 2106,
  TRAILING_SL_CHANGED_EVENT: 2107,
  CANCEL_ORDER_REQ: 2108,
  AMEND_ORDER_REQ: 2109,
  AMEND_POSITION_SLTP_REQ: 2110,
  CLOSE_POSITION_REQ: 2111,
  ASSET_LIST_REQ: 2112,
  ASSET_LIST_RES: 2113,
  SYMBOLS_LIST_REQ: 2114,
  SYMBOLS_LIST_RES: 2115,
  SYMBOL_BY_ID_REQ: 2116,
  SYMBOL_BY_ID_RES: 2117,
  TRADER_REQ: 2121,
  TRADER_RES: 2122,
  TRADER_UPDATE_EVENT: 2123,
  RECONCILE_REQ: 2124,
  RECONCILE_RES: 2125,
  EXECUTION_EVENT: 2126,
  SUBSCRIBE_SPOTS_REQ: 2127,
  UNSUBSCRIBE_SPOTS_REQ: 2129,
  SPOT_EVENT: 2131,
  ORDER_ERROR_EVENT: 2132,
  DEAL_LIST_REQ: 2133,
  DEAL_LIST_RES: 2134,
  GET_TRENDBARS_REQ: 2137,
  GET_TRENDBARS_RES: 2138,
  OA_ERROR_RES: 2142,
  ACCOUNTS_TOKEN_INVALIDATED_EVENT: 2147,
  GET_ACCOUNTS_BY_TOKEN_REQ: 2149,
  GET_ACCOUNTS_BY_TOKEN_RES: 2150,
  REFRESH_TOKEN_REQ: 2173,
  REFRESH_TOKEN_RES: 2174,
} as const;

/** ProtoOAExecutionType */
export const EXECUTION = { ACCEPTED: 2, FILLED: 3, REPLACED: 4, CANCELLED: 5, EXPIRED: 6, REJECTED: 7, PARTIAL_FILL: 11 } as const;
/** ProtoOAPositionStatus */
export const POSITION_STATUS = { OPEN: 1, CLOSED: 2, CREATED: 3 } as const;

export const ORDER_TYPE = { MARKET: 1, LIMIT: 2, STOP: 3, STOP_LOSS_TAKE_PROFIT: 4, MARKET_RANGE: 5, STOP_LIMIT: 6 } as const;
export const TRADE_SIDE = { BUY: 1, SELL: 2 } as const;

/** ProtoOATrendbarPeriod */
export const TRENDBAR_PERIOD = {
  M1: 1, M2: 2, M3: 3, M4: 4, M5: 5, M10: 6, M15: 7, M30: 8,
  H1: 9, H4: 10, H12: 11, D1: 12, W1: 13, MN1: 14,
} as const;

/** Prices on the wire are integers scaled by 1e5, whatever the symbol's digits. */
export const PRICE_SCALE = 100000;

export const HOSTS = {
  live: 'wss://live.ctraderapi.com:5036',
  demo: 'wss://demo.ctraderapi.com:5036',
} as const;
export type Env = keyof typeof HOSTS;
