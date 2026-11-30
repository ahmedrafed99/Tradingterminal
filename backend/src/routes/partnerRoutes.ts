import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { validateBody } from '../validate';
import { requireAdmin } from '../identity/session';
import { submitPartnerInquiry, listPartnerInquiries } from '../services/partnerInquiryService';

/**
 * Public website → "List your exchange" contact form.
 * POST /partners/inquiry is open to anyone (tightly rate-limited, with a hidden spam trap);
 * GET  /partners/inquiries lists what came in (admins only).
 */
const router = Router();

const inquiryLimiter = rateLimit({
  windowMs: 60 * 60_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, errorMessage: 'Too many requests. Please try again later or email us directly.' },
});

const text = (max: number) => z.string().trim().max(max);

const inquirySchema = z.object({
  company: text(120).min(1, 'Company name is required'),
  name: text(120).min(1, 'Your name is required'),
  email: z.string().trim().max(200).email('Please enter a valid email'),
  website: text(300).default(''),
  venueType: text(80).min(1, 'Please choose what you operate'),
  interest: text(80).min(1, 'Please choose what you want to list'),
  message: text(4000).default(''),
  /** Hidden field humans never see; bots fill it in. */
  trap: z.string().max(500).optional(),
});

router.post('/inquiry', inquiryLimiter, validateBody(inquirySchema), async (req: Request, res: Response) => {
  const { trap, ...inquiry } = req.body as z.infer<typeof inquirySchema>;
  // Pretend success for bots so they don't retry
  if (trap) { res.json({ success: true }); return; }
  try {
    await submitPartnerInquiry(inquiry, req.ip);
    res.json({ success: true });
  } catch (err) {
    console.error('[partners] could not save inquiry:', err instanceof Error ? err.message : err);
    res.status(500).json({ success: false, errorMessage: 'Something went wrong. Please try again.' });
  }
});

router.get('/inquiries', requireAdmin, (_req: Request, res: Response) => {
  res.json({ success: true, inquiries: listPartnerInquiries() });
});

export default router;
