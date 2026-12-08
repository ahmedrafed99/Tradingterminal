/**
 * Tells a broken connection apart from an ordinary refusal (not enough margin, market closed),
 * using only the failed request's own error.
 */
const MESSAGES = /could not be reached|IP whitelist|not connected|connection closed|socket hang up|ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|status code 40[13]|API Wallet .* does not exist/i;

/** OKX's codes for a key, passphrase, signature or address it won't accept. */
const OKX_SIGN_IN_CODE = /^501[01]\d$/;

export function isConnectionFailure(err: unknown): boolean {
  const e = err as { message?: string; code?: unknown; response?: { status?: number } };
  const status = e?.response?.status;
  if (status === 401 || status === 403) return true;
  if (typeof e?.code === 'string' && OKX_SIGN_IN_CODE.test(e.code)) return true;
  return MESSAGES.test(e?.message ?? '');
}
