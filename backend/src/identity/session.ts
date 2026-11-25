import type { Request, Response, NextFunction } from 'express';
import { getUserBySession, type PublicUser } from './identityService';

export const SESSION_COOKIE = 'tt_session';

export function readSessionToken(req: Request): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

export type AuthedRequest = Request & { user: PublicUser };

/** Rejects guests with 401; otherwise puts the signed-in user on `req.user`. */
export function requireUser(req: Request, res: Response, next: NextFunction): void {
  const user = getUserBySession(readSessionToken(req));
  if (!user) {
    res.status(401).json({ success: false, errorMessage: 'Sign in to continue' });
    return;
  }
  (req as AuthedRequest).user = user;
  next();
}
