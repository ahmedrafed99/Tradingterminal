import { getIdentityDb } from './db';

/**
 * Admins are the app owners: the accounts whose email is listed in ADMIN_EMAILS
 * (comma-separated). They can use the server-wide tools (candle database, backtests,
 * live strategies) and own the server's background jobs (auto-connect, Telegram bot).
 */
function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Admin rights need a verified email — otherwise anyone could sign up with the
 * owner's address before the owner does and take over the server-wide tools.
 */
export function isAdminAccount(email: string, emailVerified: boolean): boolean {
  return emailVerified && adminEmails().includes(email.trim().toLowerCase());
}

/**
 * The user that owns server-level work (env auto-connect, Telegram commands, data
 * created before accounts existed): the first ADMIN_EMAILS entry that has signed up.
 * Null when no admin account exists yet.
 */
export function getOwnerUserId(): number | null {
  for (const email of adminEmails()) {
    const row = getIdentityDb()
      .prepare('SELECT id FROM users WHERE email = ? AND email_verified = 1')
      .get(email) as { id: number } | undefined;
    if (row) return row.id;
  }
  return null;
}
