# Your Brand

A Next.js storefront cloned from the Your Brand fashion shop: men's and women's clothing, footwear, and bags, with WhatsApp checkout.

## Run it

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Accounts, addresses, and orders are stored in PostgreSQL. With no `DATABASE_URL`, the app uses a local Postgres database in `.data/pg`. To use your own server, copy `.env.example` to `.env.local` and set `DATABASE_URL`.

Registration emails a 6-digit code through [Resend](https://resend.com). Add `RESEND_API_KEY` in `.env.local`. Until that key is set, development shows the code on the verify screen. The free `onboarding@resend.dev` sender only delivers to the email on your Resend account until you verify a domain.

## Libraries

- Next.js 16 (App Router)
- React 19
- Tailwind CSS 4
- lucide-react
- DM Sans and Fraunces via `next/font`

Orders are confirmed on WhatsApp. COD stays the fallback; the online payment path now runs through the Nimbus payment gateway (see below).

## Nimbus payment gateway (online UPI payments)

Online checkout hands off to the Nimbus hosted checkout. The customer redirects to Nimbus, pays via any UPI app, and lands on `/checkout/return` — polling flips to a success screen as soon as the signed webhook confirms the payment.

### Set these env vars in `.env`

```
NIMBUS_API_BASE_URL=https://payment-gateway-be-dben.onrender.com/v1
NIMBUS_SECRET_KEY=sk_test_...          # from Nimbus dashboard → Developers → API keys
NIMBUS_WEBHOOK_SECRET=whsec_...        # from Nimbus dashboard → Developers → Webhooks
NIMBUS_RETURN_URL=https://your-domain.example/checkout/return
```

Never put these in `NEXT_PUBLIC_*` vars — the secret key is a server-side credential.

### Register your webhook with Nimbus

1. Sign in to the Nimbus dashboard
2. Developers → Webhooks → **Add endpoint**
3. URL: `https://<your-domain>/api/webhooks/nimbus`
4. Events: at minimum `order.paid`
5. Copy the shown `whsec_...` secret into `NIMBUS_WEBHOOK_SECRET` and redeploy

### Flow (what each file does)

- `lib/nimbus.js` — API client + signature verifier
- `app/api/checkout/pay/route.js` — creates a local order, calls Nimbus `/v1/orders`, returns the hosted checkout URL
- `app/api/webhooks/nimbus/route.js` — receives signed `order.paid`, marks the local order paid
- `app/api/orders/[id]/status/route.js` — polling endpoint used by the return page
- `app/checkout/return/page.js` + `components/PaymentReturnView.js` — the post-payment landing page
- `components/PaymentView.js` — single "Pay with UPI" button that starts the flow

### Database

A schema migration adds `payment_status`, `nimbus_order_id`, `payment_id`, `utr`, and `paid_at` columns to `orders`. The DDL is idempotent (`ALTER TABLE … ADD COLUMN IF NOT EXISTS`), so starting the app on an existing database runs the migration automatically.
