import { getIdentityDb } from './db';
import { hashPassword, verifyPassword, newToken, hashToken } from './crypto';
import { sendEmail, usingDevOutbox } from './mailer';
import { verifyGoogleIdToken } from './google';
import { isAdminAccount } from './admin';

export const SESSION_TTL_MS = 30 * 24 * 3_600_000;
const VERIFY_TTL_MS = 24 * 3_600_000;
const RESET_TTL_MS = 3_600_000;
export const MIN_PASSWORD_LENGTH = 8;

/** Where links in emails point. */
function appUrl(): string {
  return process.env.APP_URL ?? 'http://localhost:5173';
}

export class IdentityError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

interface UserRow {
  id: number;
  email: string;
  password_hash: string | null;
  google_sub: string | null;
  email_verified: number;
}

export interface PublicUser {
  id: number;
  email: string;
  emailVerified: boolean;
  /** Google-only accounts have no password until they set one via "forgot password". */
  hasPassword: boolean;
  /** Listed in ADMIN_EMAILS with a verified email — may use the server-wide tools. */
  isAdmin: boolean;
}

/** Returned alongside responses that sent an email, only while using the dev outbox. */
export interface DevLink {
  devLink?: string;
}

function toPublic(u: UserRow): PublicUser {
  const emailVerified = u.email_verified === 1;
  return {
    id: u.id,
    email: u.email,
    emailVerified,
    hasPassword: u.password_hash !== null,
    isAdmin: isAdminAccount(u.email, emailVerified),
  };
}

function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

function findByEmail(email: string): UserRow | undefined {
  return getIdentityDb().prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
}

function findById(id: number): UserRow | undefined {
  return getIdentityDb().prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
}

// ── Sessions ────────────────────────────────────────────────────────────────

/** Returns the raw token to put in the cookie; only its hash is stored. */
export function createSession(userId: number): string {
  const db = getIdentityDb();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now()); // opportunistic cleanup
  const token = newToken();
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(hashToken(token), userId, Date.now() + SESSION_TTL_MS);
  return token;
}

export function getUserBySession(token: string | undefined): PublicUser | null {
  if (!token) return null;
  const row = getIdentityDb().prepare(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
  ).get(hashToken(token), Date.now()) as UserRow | undefined;
  return row ? toPublic(row) : null;
}

export function destroySession(token: string | undefined): void {
  if (!token) return;
  getIdentityDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

// ── Email tokens ────────────────────────────────────────────────────────────

async function issueEmailToken(user: UserRow, kind: 'verify' | 'reset'): Promise<DevLink> {
  const db = getIdentityDb();
  db.prepare('DELETE FROM email_tokens WHERE user_id = ? AND kind = ?').run(user.id, kind); // only the newest link works
  const token = newToken();
  const ttl = kind === 'verify' ? VERIFY_TTL_MS : RESET_TTL_MS;
  db.prepare('INSERT INTO email_tokens (token_hash, user_id, kind, expires_at) VALUES (?, ?, ?, ?)')
    .run(hashToken(token), user.id, kind, Date.now() + ttl);

  const link = `${appUrl()}/?${kind}=${token}`;
  await sendEmail(
    kind === 'verify'
      ? { to: user.email, subject: 'Confirm your email', link, text: `Confirm your email address to finish setting up your account:\n\n${link}\n\nThis link works for 24 hours.` }
      : { to: user.email, subject: 'Reset your password', link, text: `Use this link to choose a new password:\n\n${link}\n\nIt works for 1 hour. If you didn't ask for this, ignore this email.` },
  );
  return usingDevOutbox() ? { devLink: link } : {};
}

/** Consumes a token if it's valid for `kind`; returns the owning user id. */
function consumeEmailToken(token: string, kind: 'verify' | 'reset'): number {
  const db = getIdentityDb();
  const row = db.prepare('SELECT user_id, expires_at FROM email_tokens WHERE token_hash = ? AND kind = ?')
    .get(hashToken(token), kind) as { user_id: number; expires_at: number } | undefined;
  if (!row || row.expires_at < Date.now()) throw new IdentityError('This link is invalid or has expired');
  db.prepare('DELETE FROM email_tokens WHERE token_hash = ?').run(hashToken(token));
  return row.user_id;
}

// ── Accounts ────────────────────────────────────────────────────────────────

function assertPassword(password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new IdentityError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
}

/**
 * Lets the sign-in window choose between "log in" and "create account" after the email step.
 * Reveals whether an email is registered — the same thing sign-up already reveals ("already exists"),
 * and the endpoint is rate limited.
 */
export function emailStatus(emailRaw: string): { exists: boolean; hasPassword: boolean } {
  const row = findByEmail(normaliseEmail(emailRaw));
  return { exists: !!row, hasPassword: !!row?.password_hash };
}

export async function signUp(emailRaw: string, password: string): Promise<{ user: PublicUser; sessionToken: string } & DevLink> {
  const email = normaliseEmail(emailRaw);
  assertPassword(password);
  if (findByEmail(email)) throw new IdentityError('An account with this email already exists', 409);

  const hash = await hashPassword(password);
  const info = getIdentityDb()
    .prepare('INSERT INTO users (email, password_hash, email_verified, created_at) VALUES (?, ?, 0, ?)')
    .run(email, hash, Date.now());
  const row = findById(Number(info.lastInsertRowid))!;

  const dev = await issueEmailToken(row, 'verify');
  return { user: toPublic(row), sessionToken: createSession(row.id), ...dev };
}

// Compared against when the email is unknown, so "no such user" and "wrong password" take equally long.
let dummyHash: Promise<string> | null = null;

export async function logIn(emailRaw: string, password: string): Promise<{ user: PublicUser; sessionToken: string }> {
  const row = findByEmail(normaliseEmail(emailRaw));
  const hash = row?.password_hash ?? (await (dummyHash ??= hashPassword('not-a-real-password')));
  const ok = await verifyPassword(password, hash);
  if (!row || !row.password_hash || !ok) {
    // Google-only accounts land here too — say so, rather than a misleading "wrong password".
    if (row && !row.password_hash && row.google_sub) {
      throw new IdentityError('This account uses Google sign-in', 401);
    }
    throw new IdentityError('Wrong email or password', 401);
  }
  return { user: toPublic(row), sessionToken: createSession(row.id) };
}

export async function googleSignIn(credential: string): Promise<{ user: PublicUser; sessionToken: string }> {
  let profile;
  try {
    profile = await verifyGoogleIdToken(credential);
  } catch (err) {
    throw new IdentityError(err instanceof Error ? err.message : 'Google sign-in failed', 401);
  }
  if (!profile.emailVerified) throw new IdentityError('Your Google email is not verified', 401);

  const db = getIdentityDb();
  let row = db.prepare('SELECT * FROM users WHERE google_sub = ?').get(profile.sub) as UserRow | undefined;

  if (!row) {
    const existing = findByEmail(profile.email);
    if (existing) {
      // Same verified email → same person: link Google to the existing account.
      db.prepare('UPDATE users SET google_sub = ?, email_verified = 1 WHERE id = ?').run(profile.sub, existing.id);
    } else {
      db.prepare('INSERT INTO users (email, google_sub, email_verified, created_at) VALUES (?, ?, 1, ?)')
        .run(profile.email, profile.sub, Date.now());
    }
    row = db.prepare('SELECT * FROM users WHERE google_sub = ?').get(profile.sub) as UserRow;
  }
  return { user: toPublic(row), sessionToken: createSession(row.id) };
}

export function verifyEmail(token: string): PublicUser {
  const userId = consumeEmailToken(token, 'verify');
  getIdentityDb().prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(userId);
  return toPublic(findById(userId)!);
}

export async function resendVerification(userId: number): Promise<DevLink> {
  const row = findById(userId);
  if (!row) throw new IdentityError('Not signed in', 401);
  if (row.email_verified === 1) throw new IdentityError('Email is already verified');
  return issueEmailToken(row, 'verify');
}

/** Always succeeds from the caller's view — never reveals whether an email has an account. */
export async function requestPasswordReset(emailRaw: string): Promise<DevLink> {
  const row = findByEmail(normaliseEmail(emailRaw));
  return row ? issueEmailToken(row, 'reset') : {};
}

export async function resetPassword(token: string, password: string): Promise<{ user: PublicUser; sessionToken: string }> {
  assertPassword(password);
  const userId = consumeEmailToken(token, 'reset');
  const db = getIdentityDb();
  // Receiving the reset email also proves the address, and every older session is signed out.
  db.prepare('UPDATE users SET password_hash = ?, email_verified = 1 WHERE id = ?').run(await hashPassword(password), userId);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  return { user: toPublic(findById(userId)!), sessionToken: createSession(userId) };
}
