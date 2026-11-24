# Deployment Checklist

Companion to `DEPLOYMENT_PLAN.md` (what to build) — this is the "is it safe to go live" list.
Rule of thumb: do section 2 first; everything else depends on it.

## Target setup (long-term, low maintenance)

| Piece | Choice | Why |
|-------|--------|-----|
| App server | One always-on backend container (Fly.io or Railway) | Holds live market connections and, later, the alert watcher — can't be serverless |
| Database | **Managed Postgres** (Neon or the host's own) from day one | Backups/upgrades aren't our job; avoids migrating real accounts later |
| Edge | Cloudflare (DNS, free HTTPS, flood protection) | |
| Email / payments / errors | Resend / Stripe / Sentry | Already in the plan |
| Candles DB | Persistent disk for now | Move to Postgres only if it becomes a problem |

Why Postgres now: accounts are the only thing stored today and there are no users yet, so moving costs about a day. After launch it means migrating live accounts.

## 1. Decisions
- [ ] Final product name; buy the domain (.com / .app)
- [ ] Hosting provider and region (close to users)
- [ ] Will Topstep API keys live on the server? If yes: encrypted at rest, and the legal review must cover it

## 2. App changes before launch
- [ ] Move accounts from the local SQLite file to Postgres
- [ ] All settings in environment variables (address, database, email key, Google client id, session secret)
- [ ] Startup check that refuses to boot when a required setting is missing
- [ ] Backend + frontend run as one container
- [ ] Health-check URL for the host to ping
- [ ] Remove dev-only helpers: the email link shown in the sign-in window, the local email folder
- [ ] Backend CORS / allowed origin set to the real domain (currently `localhost:5173`)

## 3. Email deliverability
- [ ] Verify the domain in Resend
- [ ] Add SPF, DKIM and DMARC DNS records
- [ ] Send yourself a sign-up, a reset and an alert and confirm they reach the inbox (not spam)

## 4. Google sign-in
- [ ] Add the real address to the Google client's authorised origins
- [ ] Complete and **publish** the consent screen (name, logo, privacy link) — otherwise only listed test users can sign in

## 5. Security
- [ ] HTTPS only; session cookie secure (automatic when `NODE_ENV=production`)
- [ ] Rate limits on sign-in endpoints kept on
- [ ] Topstep keys encrypted; the encryption key stored outside the database
- [ ] No secrets in git; rotate anything ever exposed
- [ ] Automatic dependency updates

## 6. Data safety
- [ ] Automatic daily database backups, kept 14+ days
- [ ] **Test a restore before launch** — an untested backup doesn't count
- [ ] Persistent disk for any files kept on the server (candles, uploads)

## 7. Monitoring
- [ ] Sentry error alerts to email/phone
- [ ] Uptime monitor on the health URL
- [ ] Logs kept somewhere searchable, not only on the server

## 8. Legal and money
- [ ] Privacy policy, terms of service, "not a broker, we don't hold funds" notice
- [ ] Legal review (see `docs/legal-inquiry-brief.md`) completed
- [ ] Stripe in test mode first, then live; test a failed payment (the plan says what happens then)

## 9. Launch day
- [ ] Full real run: sign up → confirm email → sign in with Google → reset password → create alert → receive it
- [ ] Same on a phone
- [ ] Guest chart works without logging in
- [ ] A restart/redeploy doesn't lose accounts

## 10. After launch
- [ ] Watch errors and sign-up drop-off for the first week
- [ ] Deploy is one command; rolling back to the previous version has been tested
