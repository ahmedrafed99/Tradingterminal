# Deployment Plan — Trading Terminal SaaS

## Overview

Host the trading terminal fully on Fly.io. Users access it via browser (no download). Each user provides their own ProjectX API key, which the server uses to connect to ProjectX on their behalf. A monthly subscription gates access.

---

## Architecture

```
Browser (any device)
└── yourapp.com

Fly.io
├── Trading Terminal (full app)
├── Auth/API server (login, session, subscription check)
├── Postgres DB (users, subscriptions, encrypted API keys)
└── Connects to ProjectX using each user's API key

Stripe
└── Payments, billing, retries, receipts

yourapp.com (Namecheap / Porkbun)
├── Landing page + pricing
└── Points to Fly.io (SSL handled automatically)
```

---

## Stack

| Layer | Tool | Cost |
|-------|------|------|
| App hosting | Fly.io | Free tier / ~$2–5/mo |
| Database | Fly.io Postgres | Free tier |
| Payments | Stripe | ~2.9% + $0.30 per transaction |
| Transactional email | Resend | Free tier (3k emails/mo) |
| Domain | Namecheap / Porkbun | ~$12/yr |
| SSL | Fly.io (Let's Encrypt) | Free |

**Estimated fixed cost: ~$5–7/mo beyond free tier**

---

## Pricing & Trial

- Single standard plan, monthly billing.
- Every new signup gets a 7-day free trial.
- Card required at signup (Stripe Checkout with `payment_method_collection: always`, `trial_period_days: 7`) — prevents throwaway signups, no charge until trial ends.
- Reminder email 1 day before first charge (and each renewal), triggered off Stripe's `invoice.upcoming` webhook.
- Cancel anytime via Stripe Customer Portal — access continues until end of current period.
- Trial clock only starts once the user connects their ProjectX API key (not at signup) — avoids charging someone who signed up but never activated.

## User Flow

1. User visits `yourapp.com`
2. Subscribes via Stripe Checkout (card required)
3. Account is created automatically (Stripe webhook → Fly.io)
4. User receives welcome email with login link
5. User logs in, enters their ProjectX API key → 7-day trial starts now
6. App connects to ProjectX on their behalf
7. Day 6 (of trial): reminder email sent ("trial ends tomorrow, you'll be charged $X")
8. Day 7: trial ends, Stripe auto-charges
9. Every month after: Stripe auto-charges on renewal

### On payment failure / subscription lapse (not "revoke access" — see below)
- If the user has an **open position**, access is never cut and the server-side condition/bracket engine keeps managing their armed stops/brackets untouched, regardless of subscription state.
- Once they **close their position** (flat), show a "renew your subscription to continue" popup and gate further access/new orders from there.
- New logins, new API key setup, and new order placement are always gated on active subscription — only in-flight protective-order management for an already-open position is exempt.

---

## What Needs to Be Built

### 1. Auth system
- Sign up / login (email + password)
- Session tokens (JWT or cookie-based)
- Password reset flow

### 2. Stripe integration
- Hosted checkout page (Stripe handles card input)
- Webhook handler to activate/revoke accounts on payment events
- Customer portal (users can cancel or update card themselves)

### 3. Subscription gate
- Middleware that checks subscription status on new logins, API key setup, and new order placement
- Does NOT interrupt an already-open position's server-side condition/bracket engine — that keeps running until the position is flat, regardless of subscription state
- Once flat with a lapsed subscription → show renew-subscription popup, block further access
- Follow Stripe dunning (retries over several days, `past_due` → `canceled`) before treating a subscription as lapsed — don't gate on the first failed charge

### 4. API key management
- Users enter their ProjectX API key in settings
- Stored encrypted in Postgres (never plain text)

### 5. Landing page
- Pricing, features, subscribe button
- Served from Fly.io or a static host

---

## What Stays Unchanged

- Local JSON file for user settings/preferences (stays on server per user session)
- Existing trading terminal UI and logic
- ProjectX API integration (just moves server-side)

---

## Deployment Steps (High Level)

1. Buy domain
2. Create Fly.io account, set up app + Postgres
3. Add Stripe account, configure products + webhooks
4. Set up Resend for transactional emails
5. Build auth + subscription layer
6. Deploy app to Fly.io
7. Point domain to Fly.io, SSL auto-provisioned
8. Test end-to-end flow (subscribe → login → trade)

---

## Security Considerations

- ProjectX API keys encrypted at rest in Postgres
- HTTPS enforced (Fly.io handles this)
- Passwords hashed (bcrypt)
- Sessions expire and rotate
- Stripe handles all card data (PCI compliant — you never touch card numbers)

## Legal (before launch)
- ToS with liability disclaimer / "not financial advice" / bug-during-live-trade indemnity — needed before charging any card. Get a lawyer familiar with trading software; don't draft this in-house.
- Sales tax/VAT handling via Stripe Tax.