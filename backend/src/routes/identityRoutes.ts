import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { validateBody } from '../validate';
import { getGoogleClientId } from '../identity/google';
import {
  IdentityError, SESSION_TTL_MS, MIN_PASSWORD_LENGTH,
  emailStatus, signUp, logIn, googleSignIn, verifyEmail, resendVerification, requestPasswordReset, resetPassword,
  getUserBySession, destroySession,
} from '../identity/identityService';

/**
 * User accounts for the app itself (not broker accounts — those live under /accounts).
 * The session is an httpOnly cookie, so page scripts can never read it.
 */
const router = Router();
const COOKIE = 'tt_session';

function readSessionToken(req: Request): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === COOKIE) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

function setSessionCookie(res: Response, token: string): void {
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
}

/** Turns service errors into clean JSON; anything unexpected is logged and hidden from the client. */
function handle(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response) => {
    fn(req, res).catch((err: unknown) => {
      if (err instanceof IdentityError) {
        res.status(err.status).json({ success: false, errorMessage: err.message });
        return;
      }
      console.error('[identity] unexpected error:', err instanceof Error ? err.message : err);
      res.status(500).json({ success: false, errorMessage: 'Something went wrong. Please try again.' });
    });
  };
}

const Email = z.string().trim().min(3).max(254).pipe(z.email('Enter a valid email address'));
const Password = z.string().min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`).max(200);

// What the login screen needs to know before the user does anything.
router.get('/config', (_req, res) => {
  res.json({ success: true, googleClientId: getGoogleClientId(), minPasswordLength: MIN_PASSWORD_LENGTH });
});

router.get('/me', (req, res) => {
  res.json({ success: true, user: getUserBySession(readSessionToken(req)) });
});

router.post('/check', validateBody(z.object({ email: Email })), (req, res) => {
  res.json({ success: true, ...emailStatus((req.body as { email: string }).email) });
});

router.post('/signup', validateBody(z.object({ email: Email, password: Password })), handle(async (req, res) => {
  const { email, password } = req.body as { email: string; password: string };
  const { user, sessionToken, devLink } = await signUp(email, password);
  setSessionCookie(res, sessionToken);
  res.json({ success: true, user, devLink });
}));

router.post('/login', validateBody(z.object({ email: Email, password: z.string().min(1).max(200) })), handle(async (req, res) => {
  const { email, password } = req.body as { email: string; password: string };
  const { user, sessionToken } = await logIn(email, password);
  setSessionCookie(res, sessionToken);
  res.json({ success: true, user });
}));

router.post('/google', validateBody(z.object({ credential: z.string().min(10).max(5000) })), handle(async (req, res) => {
  const { user, sessionToken } = await googleSignIn((req.body as { credential: string }).credential);
  setSessionCookie(res, sessionToken);
  res.json({ success: true, user });
}));

router.post('/logout', (req, res) => {
  destroySession(readSessionToken(req));
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ success: true });
});

router.post('/verify', validateBody(z.object({ token: z.string().min(10).max(200) })), handle(async (req, res) => {
  const user = verifyEmail((req.body as { token: string }).token);
  res.json({ success: true, user });
}));

router.post('/resend-verification', handle(async (req, res) => {
  const user = getUserBySession(readSessionToken(req));
  if (!user) throw new IdentityError('Not signed in', 401);
  res.json({ success: true, ...(await resendVerification(user.id)) });
}));

router.post('/forgot', validateBody(z.object({ email: Email })), handle(async (req, res) => {
  const dev = await requestPasswordReset((req.body as { email: string }).email);
  res.json({ success: true, ...dev });
}));

router.post('/reset', validateBody(z.object({ token: z.string().min(10).max(200), password: Password })), handle(async (req, res) => {
  const { token, password } = req.body as { token: string; password: string };
  const { user, sessionToken } = await resetPassword(token, password);
  setSessionCookie(res, sessionToken);
  res.json({ success: true, user });
}));

export default router;
