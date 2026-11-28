import { getIdentityDb } from '../identity/db';
import { sendEmail } from '../identity/mailer';

/** Where links in share emails point. */
export const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';

/** Whether this user wants share emails (Settings → "Email me when someone shares with me"). */
export function wantsInviteEmails(userId: number): boolean {
  const row = getIdentityDb().prepare('SELECT data FROM user_settings WHERE user_id = ?').get(userId) as { data: string } | undefined;
  if (!row) return true;
  try {
    return JSON.parse(row.data).analysisInviteEmails !== false;
  } catch {
    return true;
  }
}

/** Fire-and-forget share email; a failure is only logged. */
export function sendShareEmail(to: string, subject: string, text: string, link = APP_URL): void {
  sendEmail({ to, subject, text, link })
    .catch((err) => console.warn('[sharing] email failed:', err instanceof Error ? err.message : err));
}
