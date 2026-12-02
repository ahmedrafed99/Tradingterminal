# User Accounts (sign-in)

App accounts — who is using the terminal. **Not** broker accounts (Topstep accounts live under `/accounts`).
Today this covers sign-up, sign-in (email + password, Google), email confirmation and password reset.
Saved layouts/drawings, alerts and guest limits are built on top of this later.

## Running locally (no hosting needed)

| Piece | Local behaviour | Hosted later |
|-------|-----------------|--------------|
| Storage | SQLite file `backend/data/identity.db` (gitignored) | Postgres — table shapes are plain SQL |
| Email | **Dev outbox**: nothing is sent. Each email is saved in `backend/log/emails/` (gitignored), printed in the backend console, and the link is shown in the app ("Local mode — use this link instead") | Set `RESEND_API_KEY` + `MAIL_FROM` → real email. The dev outbox refuses to run when `NODE_ENV=production`. |
| Links in emails | `APP_URL` (default `http://localhost:5173`) | Set `APP_URL` to the real address |
| Google sign-in | Hidden until `GOOGLE_CLIENT_ID` is set | Same client id, add the real address as an authorised origin |

### Turning on Google sign-in (free, ~5 minutes)

1. Google Cloud Console → create a project → APIs & Services → Credentials → **Create OAuth client ID** → type **Web application**.
2. Under **Authorised JavaScript origins** add `http://localhost:5173` (add your real address when hosting).
3. Put the client id in `backend/.env`: `GOOGLE_CLIENT_ID=xxxx.apps.googleusercontent.com`, restart the backend.
4. The "Sign in with Google" button appears in the sign-in / sign-up window. (Consent-screen "testing" mode only allows listed test users — add yourself.)

## Behaviour

- Sign-up signs the user in immediately and sends a confirmation email. Unconfirmed users can use the app; **confirmation is what alerts will require**.
- Google accounts are confirmed automatically. A Google sign-in with the same verified email as an existing password account links to it.
- Forgot password: always answers "if an account exists…" (never reveals which emails are registered). The reset link works once, for 1 hour; using it signs out every older session and signs the user in.
- Confirmation link: 24 hours, newest link only.
- Sessions: 30 days, httpOnly cookie `tt_session` (page scripts can't read it). Only a hash of each token is stored.
- Passwords: min 8 characters, salted scrypt. Login takes the same time whether or not the email exists.
- `/identity/*` is rate limited to 20 requests/minute per IP.

## Backend — `backend/src/identity/`

| File | Role |
|------|------|
| `db.ts` | SQLite connection + tables (`users`, `sessions`, `email_tokens`) |
| `crypto.ts` | Password hashing, random tokens, token hashing |
| `mailer.ts` | Resend or dev outbox |
| `google.ts` | Verifies a Google ID token and checks it was issued for our client id |
| `identityService.ts` | All account logic (sign-up, login, Google, verify, reset, sessions) |
| `routes/identityRoutes.ts` | `/identity/*` endpoints, cookie handling |

Endpoints: `GET /identity/config`, `GET /identity/me`, `POST /identity/check | signup | login | google | logout | verify | resend-verification | forgot | reset`.
`/identity/check` tells the sign-in window whether an email has an account (it reveals registration, like sign-up's "already exists", and is rate limited).
The Vite dev proxy needs `/identity` (already in `frontend/vite.config.ts`).

## Frontend

| File | Role |
|------|------|
| `services/identityService.ts` | API calls |
| `store/slices/identitySlice.ts` | `user`, `googleClientId`, auth modal state (not persisted) |
| `hooks/useIdentitySession.ts` | Restores the user on load; handles `?verify=` and `?reset=` links |
| `components/auth/AuthModal.tsx` | "Benefits + email first" window. Left: brand, headline, what an account gives, over a photo slideshow. Right: Google button → "or" → email → **Continue**; the server says whether the email has an account, then the user gets a password step ("Welcome back" → Log in, or "Create your account" → Create account). Also forgot / reset / notice views |
| `constants/brand.ts` | `APP_NAME`, the benefits panel text (`AUTH_HEADLINE`, `AUTH_BENEFITS` — keep it honest: only list what exists or ships before launch), slideshow timing (`AUTH_SLIDE_MS`, `AUTH_SLIDE_FADE_MS`), plus the unused-for-now artwork settings |
| `components/auth/AuthSlideshow.tsx`, `authImages.ts`, `assets/auth/*.webp` | The 5 AI photos behind the left panel: starts on a random one, cross-fades to the next, dark shade keeps text readable |
| `components/auth/AuthArtwork.tsx` | Tagline artwork from the earlier split-screen design (photo or 3 drawn variants). Not used by the current window; kept for a landing page or a later redesign |
| `components/auth/GoogleSignInButton.tsx` | Google's button (loads their script) |
| `components/auth/AccountMenu.tsx` | The user icon: opens sign-in, or shows initial + menu (confirm email, sign out) |

The account icon sits in the chart toolbar while the top bar is hidden (not connected) and in the top bar when connected.

## Saved settings

Signed-in users' settings, drawings and watchlist are stored in the `user_settings` table (one JSON row per account) — see `docs/shared/settings-persistence/`. Guests keep theirs in the browser; a guest's work is copied into their first account on sign-in. `identity/session.ts` has `requireUser` for any route that needs a signed-in user.

## Not built yet

- Per-chart/symbol split of saved drawings (everything is one JSON document per account for now).
- Alerts + email notifications (needs a confirmed email and a server job watching prices).
- Guest limits and sign-up prompts; paid plans (Stripe).
- Changing email/password from a settings page, deleting an account.
