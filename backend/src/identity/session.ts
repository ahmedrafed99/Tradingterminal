import type { IncomingMessage } from 'http';
import type { Request, Response, NextFunction } from 'express';
import { getUserBySession, type PublicUser } from './identityService';

export const SESSION_COOKIE = 'tt_session';

/** Reads the session token from a request's cookies (Express request or raw WebSocket upgrade). */
export function readSessionToken(req: Request | IncomingMessage): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) {
      try { return decodeURIComponent(rest.join('=')); } catch { return undefined; }
    }
  }
  return undefined;
}

/** The signed-in user behind a request, or null. Works on WebSocket upgrade requests too. */
export function userFromRequest(req: Request | IncomingMessage): PublicUser | null {
  return getUserBySession(readSessionToken(req));
}

export type AuthedRequest = Request & { user: PublicUser };

/** The signed-in user's id. Only call behind `requireUser`. */
export function userIdOf(req: Request): number {
  return (req as AuthedRequest).user.id;
}

/** Rejects guests with 401; otherwise puts the signed-in user on `req.user`. */
export function requireUser(req: Request, res: Response, next: NextFunction): void {
  const user = userFromRequest(req);
  if (!user) {
    res.status(401).json({ success: false, errorMessage: 'Sign in to continue' });
    return;
  }
  (req as AuthedRequest).user = user;
  next();
}

/** Server-wide tools (candle database, backtests, live strategies): admins only. */
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const user = userFromRequest(req);
  if (!user) {
    res.status(401).json({ success: false, errorMessage: 'Sign in to continue' });
    return;
  }
  if (!user.isAdmin) {
    res.status(403).json({ success: false, errorMessage: 'Only the app administrator can use this' });
    return;
  }
  (req as AuthedRequest).user = user;
  next();
}
