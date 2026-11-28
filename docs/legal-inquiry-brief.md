# Brief for Legal Counsel

## What the product is

We provide a web-based trading terminal (charting, order entry, automation
tools) that connects to a user's own ProjectX brokerage account using an
API key the user provides themselves. We do not hold, custody, or move any
client funds. We do not execute trades manually on anyone's behalf, and we
do not give trading advice or signals. All order execution happens through
ProjectX's own infrastructure — we only submit order instructions to their
API, exactly as their own front-end (TopstepX) would, but with additional
features (conditional orders, brackets, chart tools) that TopstepX's own
interface does not offer.

Business model: monthly subscription (SaaS), billed via Stripe, with a
7-day free trial (card required, no charge until trial ends).

## Specific questions

1. Does our subscription/software model require any registration or
   disclosure under French/EU financial services law (e.g. AMF), given
   that we never custody funds or execute discretionary trades, but we do
   programmatically submit orders to ProjectX based on user-configured
   automation rules (e.g. "close above X → place order")?

2. Does automatically triggering an order via user-configured rules
   change our legal status compared to purely displaying data/UI, even
   though the user explicitly authorized the rule and holds their own
   brokerage relationship with ProjectX?

3. What should our CGU/CGV (terms of use / terms of sale) cover given
   this model — in particular:
   - Liability limitation for software bugs affecting automated order
     submission
   - Disclaiming responsibility for ProjectX-side execution, fills,
     slippage, or outages
   - Required French-language and consumer-law provisions (e.g. droit de
     rétractation) for a paid digital service with a free trial
   - "Not financial advice" language appropriate to this specific model

4. Any other regulatory or contractual exposure specific to selling
   trading-automation software (not a broker-dealer) to retail users in
   France/EU.