# Mosaic Wholesale

Online ordering and back office for a food distributor. Customers order from their phone, orders sent by text or email are read for you, sales reps see who to call, and invoices and payments are tracked in one place.

It is a website you put online once. Your customers, sales reps and office staff then sign in from any browser. There is nothing to install on their side, and on a phone it can be added to the home screen like an app.

## What it does

**For your customers**
- An order guide with their usual items first, showing what they last ordered and how much.
- The full catalog with search, categories, their own prices and out-of-stock flags.
- Delivery date (it knows your delivery days and cutoff time), PO number and notes.
- Order history, "order again", and changes or cancellation until the office confirms.
- Their invoices and balance, with card payment if you turn on Stripe.

**Order inbox (texts, emails and photos)**
- Texts to your order number and emails to your order address arrive in the inbox. You can also paste a message or add a photo of a handwritten order.
- Each message is matched to the customer by phone number, email or the business name in it, and read into order lines matched to your catalog. Shorthand, misspellings and the customer's own words are handled ("2cs romain", "hvy cream", "chix breast x 2").
- You check the lines (anything unsure is flagged), fix what's needed and click **Create order**. With "Remember these names" ticked, the customer's words are added to the product, so next time they're matched.
- With a Claude API key the AI reads messages and photos. Without one, a simple built-in reader handles typed orders; photos need the AI.

**For sales reps**
- **Who to call:**
  - Customers who haven't ordered when they normally would ("no order in 13 days, usually every 4").
  - Customers who stopped buying a product they used to buy regularly.
  - Customers who are past due.
- **Suggested order:** the items a customer is due for, at their usual quantities. One tap starts an order with them.
- 12-week sales trends per customer and in total, last 30 days against the 30 before.
- Reps place orders for their customers, save drafts, and see only their own accounts.

**For the office**
- **Orders and packing:**
  - Today's numbers.
  - Orders by status and delivery date, with "confirm all new".
  - Order editing: change quantities and prices, add items or fees.
  - CSV export.
- **Pick list** for a delivery day, with packing slips.
- **Customer records:**
  - Customers with payment terms, delivery address and sales rep.
  - Special prices, and an order guide per customer.
  - Logins for each customer's staff.
- **Products:** add and edit them, import or export a CSV, "other names" for the inbox, and in-stock and for-sale switches.
- **Invoices and payments:**
  - "Mark delivered" creates the invoice, with the due date taken from the customer's terms.
  - Record checks, ACH and cash. Payments go to the oldest invoices first; anything over the amount owed stays as a credit.
  - Aging (not due / 1–30 / 31–60 / 61–90 / 90+ days late) and printable invoices.
- **Settings:** company details for invoices, delivery days, cutoff, minimum order, and the text and email connections.
- **Backup:** download a copy of the whole database.

## Try it on your computer

You need [Node.js](https://nodejs.org) 22.13 or newer.

```bash
cd wholesale
npm install
npm run demo      # optional: a demo catalog, 5 customers and 4 months of orders
npm start
```

Open http://localhost:3000. With the demo data, sign in with any of these logins; the password is `demo1234`:

| Login | Role |
|---|---|
| admin@example.com | admin |
| office@example.com | office staff |
| rep@example.com | sales rep |
| orders@harborstreetgrill.example | customer |

Without the demo data, the first visit asks you to create the admin login.

## Put it online

The app is one Node.js program that keeps everything in one database file. The host needs a **persistent disk**, so the database survives restarts and updates.

### Render (easiest)
1. In Render, choose **New → Blueprint** and pick this repository. It reads `render.yaml`, which sets up the web service and a 1 GB disk. That needs a paid instance type; the free type has no disk.
2. When asked, enter `ANTHROPIC_API_KEY` (see "AI order reading" below), or leave it empty for now.
3. Open the address Render gives you and create the admin login straight away.

### Anywhere else
Use the `Dockerfile` in this folder, or run `npm ci && npm start` on any server with Node 22.13+. Set these:

| Setting | What it's for |
|---|---|
| `DATABASE_FILE` | Where the database lives, on a disk that persists. Default `./data/wholesale.db`. |
| `PORT` | Port to listen on. Default 3000. |
| `COOKIE_SECURE=1` | Set this when the site is served over https (it should be). |
| `PUBLIC_URL` | Your site's address, e.g. `https://orders.example.com`. Used for card-payment return links. |
| `TZ` | Your time zone, e.g. `America/Chicago`, so cutoff times and delivery dates are right. |
| `ANTHROPIC_API_KEY` | Turns on AI order reading. |
| `AI_MODEL` | Optional: which Claude model reads orders. Leave it unset to use the newest Opus model your key can use. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Optional: card payments for invoices. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Optional: lets the inbox fetch photos sent by text through Twilio. |
| `CURRENCY` | Optional: currency for card payments. Default `usd`. |

Download a backup now and then from **Settings → Backup**. Most hosts can also snapshot the disk.

## AI order reading

The inbox uses Claude to read texts, emails and photos.
- **On a server:** create an API key in the Claude Console (console.anthropic.com) and set it as `ANTHROPIC_API_KEY`.
- **On your own computer:** run `ant auth login` once, then start the app with `AI_ENABLED=1 npm start`. Setting `ANTHROPIC_API_KEY` works too.

Each message costs a fraction of a cent to a few cents, depending on the size of your catalog and whether there's a photo. The catalog part of each request is cached, which makes back-to-back messages cheaper.

If the AI declines a request, Anthropic's API retries it on a fallback model automatically. If the AI is unavailable, the simple reader takes over and the inbox says so.

## Connect texts and emails

The addresses below are shown, with your secret key filled in, under **Settings → Order inbox**.

- **Texts (Twilio or similar):**
  1. Get a phone number with SMS.
  2. Set its "A message comes in" webhook to `https://your-site/api/hooks/sms?key=…` (HTTP POST).
  3. Optionally, set an automatic reply in Settings.
- **Email (Mailgun, SendGrid Inbound Parse, Postmark, or anything that can POST an email):**
  - Forward your order address to `https://your-site/api/hooks/email?key=…`.
  - The sender, subject, text and the first attached photo are used.
- **Matching customers:**
  - On each customer's page, put their phone numbers and emails in **Texts/emails from**, so their messages match them automatically.
  - A message that mentions the customer's business name also matches.

## Card payments (optional)

- Set `STRIPE_SECRET_KEY`. Customers then see **Pay by card** on their open invoices, which opens a Stripe checkout page.
- In Stripe, add a webhook to `https://your-site/api/hooks/stripe` for the `checkout.session.completed` event.
- Set its signing secret as `STRIPE_WEBHOOK_SECRET`. Paid invoices are then marked paid automatically.

## Security notes
- **Passwords** are stored hashed (scrypt). Sign-in attempts are rate limited, and sessions last 30 days.
- **Access by role:**
  - Customers see only their own business.
  - Reps see only their own accounts and the inbox messages from them.
  - Only admins change settings, add staff logins or download backups.
- **Webhooks:** the text and email addresses need the secret key. Make a new key in Settings if one leaks. Stripe events are checked against their signature.

## Development
- `npm test` runs the tests. They cover the server, permissions, money math, the order reader, the webhooks and Stripe.
- **Files:**
  - `app.js`: all server routes.
  - `parse.js`: order reading, both AI and the simple reader.
  - `db.js`: the database schema.
  - `seed.js`: the demo data.
  - `public/`: the web app (plain JavaScript, no build step).
