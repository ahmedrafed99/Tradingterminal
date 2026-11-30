# Public website

The marketing site for the platform (brand: **ChartingScope**). It's a standalone static site in `website/`, separate from the trading app.

## What's on it

Style follows TradingView's features page and TradeLocker: dark, bold sans-serif headlines, real app screenshots.

- **Hero**: headline, two buttons (open the terminal / list your exchange), and a real screenshot of the terminal.
- **Venue strip**: every connected venue by name (*Trade* marks venues you can trade on).
- **Up to 16 charts**: four-chart layout screenshot with the layout picker, plus four short highlights.
- **Every exchange, one search**: the symbol search screenshot.
- **Built for active traders**: four feature tiles (chart trading, alerts, Strategy Lab, shared analyses).
- **For exchanges & brokers**: two offers (market data listing / full trading), how it works, and the **List your exchange** form.
- **Closing call to action** and footer.

Screenshots live in `website/assets/` and are captures of the running app (guest view, Binance BTC perpetual). Retake them when the app's look changes.

## Changing content

`website/config.js` is the one place for the brand name, tagline, the app link, the backend address, the venue list, the scope's symbols and the form's choices. Feature copy lives in `website/index.html`.

## The "List your exchange" form

1. The visitor fills in company, website, name, work email, what they operate, what they want to list, and an optional message.
2. The site sends it to the backend: `POST /partners/inquiry`.
3. The backend **saves** it in the `partner_inquiries` table (identity database) and **emails** it to the team. The email's Reply-To is the sender, so replying answers them directly.
4. Admins can list everything received with `GET /partners/inquiries`.

Protection: 5 requests per hour per visitor, a hidden spam-trap field (bots get a fake success), and repeat submissions of the same email + company within 10 minutes are ignored.

An unsent draft survives a page refresh, and so does the scroll position.

### Settings (backend `.env`)

| Setting | Purpose |
|---|---|
| `PARTNER_INQUIRY_EMAIL` | Who receives the requests. Defaults to the first `ADMIN_EMAILS` entry. |
| `WEBSITE_URL` | The site's public address, so the backend accepts the form from it. (`http://localhost:8080` is allowed automatically in development.) |
| `RESEND_API_KEY` + `MAIL_FROM` | Real email sending. Without them, in development the email is written to `backend/log/emails/`. |

If no recipient is set, the request is still saved, just not emailed.

## Running locally

From the repo root: `python -m http.server 8080 --directory website`, then open http://localhost:8080. The backend must be running for the form to send.

## Hosting

Any static host works (it's three files plus a favicon). Before going live, set `appUrl` and `apiBase` in `config.js` to the real addresses, and `WEBSITE_URL` in the backend.
