import type { Request, Response, RequestHandler } from 'express';
import { isConnected, getAdapter, getAdapterForAccount, getAdapterByExchange, getAdapterForContract, findConnection } from '../adapters/registry';
import { publicAdapter, publicAdapterForContract } from '../adapters/publicData';
import type { ExchangeAdapter } from '../adapters/types';
import { userIdOf } from '../identity/session';
import { isConnectionFailure } from '../adapters/shared/connectionFailure';

/**
 * Resolve the signed-in user's exchange adapter for a request.
 * Priority: accountId → explicit exchange/connectionId → the contract's broker → the user's default.
 * Only ever looks at the caller's own connections. Must run behind `requireUser`.
 */
export function resolveAdapter(req: Request) {
  const userId = userIdOf(req);
  const accountId =
    (req.body?.accountId as string | undefined) ??
    (req.query['accountId'] as string | undefined);
  if (accountId) return getAdapterForAccount(userId, String(accountId));

  const exchangeId =
    (req.query['exchange'] as string | undefined) ??
    (req.body?.exchange as string | undefined);
  if (exchangeId) return getAdapterByExchange(userId, exchangeId);

  const contractId = (req.body?.contractId as string | undefined) ?? (req.params?.['id'] as string | undefined);
  if (contractId) return getAdapterForContract(userId, String(contractId));
  return getAdapter(userId);
}

function sendFailure(res: Response, err: unknown): void {
  const msg = err instanceof Error ? err.message : 'Unknown error';
  console.error('[withConnection]', msg);
  res.status(502).json({ success: false, errorMessage: msg, ...(isConnectionFailure(err) && { connectionLost: true }) });
}

/**
 * For market data routes: an exchange that publishes its prices answers with or without a login
 * (the user's own connection first). Other brokers need one, as in `withConnection`.
 */
export function withMarketData(
  handler: (adapter: ExchangeAdapter, req: Request, res: Response) => Promise<void>,
): RequestHandler {
  const needsLogin = withConnection((req, res) => handler(resolveAdapter(req), req, res));
  return async (req, res, next) => {
    const exchange = (req.query['exchange'] ?? req.body?.exchange) as string | undefined;
    const contractId = (req.body?.contractId ?? req.params?.['id']) as string | undefined;
    const open = exchange ? publicAdapter(exchange)
      : contractId ? publicAdapterForContract(String(contractId)) : null;
    if (!open) { needsLogin(req, res, next); return; }
    try {
      await handler(findConnection(userIdOf(req), open.name) ?? open, req, res);
    } catch (err) {
      sendFailure(res, err);
    }
  };
}

/**
 * Middleware wrapper that checks the signed-in user has a broker connection and
 * provides consistent error handling for route handlers. Must run behind `requireUser`.
 */
export function withConnection(
  handler: (req: Request, res: Response) => Promise<void>,
): RequestHandler {
  return async (req: Request, res: Response) => {
    if (!isConnected(userIdOf(req))) {
      res.status(401).json({ success: false, errorMessage: 'Not connected', notHeld: true });
      return;
    }
    try {
      await handler(req, res);
    } catch (err: unknown) {
      sendFailure(res, err);
    }
  };
}
