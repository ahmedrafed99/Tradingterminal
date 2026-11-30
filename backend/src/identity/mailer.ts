import axios from 'axios';
import fs from 'fs';
import path from 'path';

/**
 * Outgoing email.
 *  - Resend (real sending): set RESEND_API_KEY and MAIL_FROM.
 *  - Dev outbox (default): nothing is sent; each email is written to backend/log/emails/
 *    and printed to the console, so sign-up flows work locally with no mail account.
 * The dev outbox refuses to run in production — a missing key must never silently drop emails.
 */
const OUTBOX_DIR = path.join(__dirname, '..', '..', 'log', 'emails');

export interface Email {
  to: string;
  subject: string;
  text: string;
  /** The one link the email is about (verification / reset) — surfaced in dev so it can be clicked without opening the outbox. */
  link?: string;
  /** Where replies go (e.g. the sender of a website contact form). */
  replyTo?: string;
}

export function usingDevOutbox(): boolean {
  return !process.env.RESEND_API_KEY;
}

export async function sendEmail(email: Email): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;

  if (apiKey) {
    const from = process.env.MAIL_FROM;
    if (!from) throw new Error('MAIL_FROM must be set when RESEND_API_KEY is set');
    await axios.post(
      'https://api.resend.com/emails',
      {
        from, to: [email.to], subject: email.subject, text: email.text,
        ...(email.replyTo ? { reply_to: email.replyTo } : {}),
      },
      { headers: { Authorization: `Bearer ${apiKey}` }, timeout: 15_000 },
    );
    return;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('RESEND_API_KEY is not set — refusing to use the dev outbox in production');
  }

  fs.mkdirSync(OUTBOX_DIR, { recursive: true });
  const safeTo = email.to.replace(/[^a-z0-9@._-]/gi, '_');
  const file = path.join(OUTBOX_DIR, `${Date.now()}-${safeTo}.txt`);
  const replyTo = email.replyTo ? `Reply-To: ${email.replyTo}\n` : '';
  fs.writeFileSync(file, `To: ${email.to}\n${replyTo}Subject: ${email.subject}\n\n${email.text}\n`);
  console.log(`[identity] (dev outbox) email to ${email.to}: ${email.subject}\n  ${email.link ?? ''}\n  saved: ${file}`);
}
