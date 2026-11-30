import { getIdentityDb } from '../identity/db';
import { sendEmail } from '../identity/mailer';

/**
 * "List your exchange" requests sent from the public website's contact form.
 * Each one is saved (so nothing is lost if email fails) and emailed to the team.
 *
 * Recipient: PARTNER_INQUIRY_EMAIL, or the first ADMIN_EMAILS entry when unset.
 */

export interface PartnerInquiry {
  company: string;
  name: string;
  email: string;
  website: string;
  venueType: string;
  interest: string;
  message: string;
}

export interface StoredPartnerInquiry extends PartnerInquiry {
  id: number;
  createdAt: number;
  emailed: boolean;
}

let tableReady = false;

function db() {
  const d = getIdentityDb();
  if (!tableReady) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS partner_inquiries (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        company    TEXT    NOT NULL,
        name       TEXT    NOT NULL,
        email      TEXT    NOT NULL,
        website    TEXT    NOT NULL,
        venue_type TEXT    NOT NULL,
        interest   TEXT    NOT NULL,
        message    TEXT    NOT NULL,
        ip         TEXT,
        emailed    INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_partner_inquiries_created ON partner_inquiries (created_at);
    `);
    tableReady = true;
  }
  return d;
}

function recipient(): string | null {
  const explicit = process.env.PARTNER_INQUIRY_EMAIL?.trim();
  if (explicit) return explicit;
  const firstAdmin = (process.env.ADMIN_EMAILS ?? '').split(',').map((e) => e.trim()).find(Boolean);
  return firstAdmin ?? null;
}

/** Same email + company within this window is treated as a double-submit and not stored again. */
const DUPLICATE_WINDOW_MS = 10 * 60_000;

export async function submitPartnerInquiry(inquiry: PartnerInquiry, ip: string | undefined): Promise<void> {
  const d = db();
  const now = Date.now();

  const duplicate = d
    .prepare('SELECT id FROM partner_inquiries WHERE email = ? AND company = ? AND created_at > ?')
    .get(inquiry.email, inquiry.company, now - DUPLICATE_WINDOW_MS);
  if (duplicate) return;

  const { lastInsertRowid } = d
    .prepare(`INSERT INTO partner_inquiries
      (company, name, email, website, venue_type, interest, message, ip, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(inquiry.company, inquiry.name, inquiry.email, inquiry.website, inquiry.venueType,
      inquiry.interest, inquiry.message, ip ?? null, now);

  const to = recipient();
  if (!to) {
    console.warn('[partners] inquiry saved but not emailed: set PARTNER_INQUIRY_EMAIL or ADMIN_EMAILS');
    return;
  }

  try {
    await sendEmail({
      to,
      replyTo: inquiry.email,
      subject: `New exchange listing request: ${inquiry.company}`,
      text: [
        `Company:   ${inquiry.company}`,
        `Contact:   ${inquiry.name} <${inquiry.email}>`,
        `Website:   ${inquiry.website || '(not given)'}`,
        `Type:      ${inquiry.venueType}`,
        `Wants:     ${inquiry.interest}`,
        '',
        inquiry.message || '(no message)',
        '',
        `Reply to this email to answer ${inquiry.name} directly.`,
      ].join('\n'),
    });
    d.prepare('UPDATE partner_inquiries SET emailed = 1 WHERE id = ?').run(lastInsertRowid);
  } catch (err) {
    // Saved already — the team can still see it in the admin list
    console.error('[partners] email failed:', err instanceof Error ? err.message : err);
  }
}

export function listPartnerInquiries(limit = 200): StoredPartnerInquiry[] {
  const rows = db()
    .prepare('SELECT * FROM partner_inquiries ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: r.id as number,
    company: r.company as string,
    name: r.name as string,
    email: r.email as string,
    website: r.website as string,
    venueType: r.venue_type as string,
    interest: r.interest as string,
    message: r.message as string,
    emailed: r.emailed === 1,
    createdAt: r.created_at as number,
  }));
}
