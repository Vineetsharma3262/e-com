import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

/**
 * Nimbus payment gateway client. Server-side only — the secret key must
 * never ship to the browser.
 *
 * Expected env vars (set in .env, documented in .env.example):
 *   NIMBUS_API_BASE_URL   e.g. https://payment-gateway-be-dben.onrender.com/v1
 *   NIMBUS_SECRET_KEY     sk_test_... or sk_live_...  (private key, server-only)
 *   NIMBUS_WEBHOOK_SECRET whsec_...   (per-endpoint signing secret)
 *   NIMBUS_RETURN_URL     absolute URL customer is redirected to after checkout
 */

const DEFAULT_BASE_URL = "https://payment-gateway-be-dben.onrender.com/v1";
const WEBHOOK_TOLERANCE_SECONDS = 300; // 5 minutes

function config() {
  const secretKey = process.env.NIMBUS_SECRET_KEY;
  if (!secretKey) {
    throw new Error("NIMBUS_SECRET_KEY is not set. See .env.example.");
  }
  return {
    baseUrl: (process.env.NIMBUS_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, ""),
    secretKey,
    webhookSecret: process.env.NIMBUS_WEBHOOK_SECRET || "",
    returnUrl: process.env.NIMBUS_RETURN_URL || "",
  };
}

/**
 * Create an order in Nimbus and return the hosted checkout URL to redirect
 * the customer's browser to.
 *
 * `amountPaise` is an integer; `receipt` is your own internal order id.
 * `idempotencyKey` is required by Nimbus; pass a UUID. Re-using it with the
 * same body is safe and returns the previously created order.
 */
export async function createNimbusOrder({ amountPaise, receipt, notes, returnUrl }) {
  const { baseUrl, secretKey } = config();
  const idempotencyKey = randomUUID();
  const response = await fetch(`${baseUrl}/orders`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Idempotency-Key": idempotencyKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: "inr",
      receipt,
      return_url: returnUrl || undefined,
      notes: notes || undefined,
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = body?.error?.code || `HTTP_${response.status}`;
    const message = body?.error?.message || `Nimbus /orders failed with ${response.status}`;
    throw new NimbusApiError(code, message, response.status);
  }
  // Nimbus wraps every success payload in `{ data: ..., meta: { request_id } }`.
  const order = body?.data ?? body;
  return {
    nimbusOrderId: order.id,
    checkoutUrl: order.checkout?.url,
    status: order.status,
    amount: order.amount,
    currency: order.currency,
    returnUrl: order.return_url,
  };
}

/**
 * Read the current state of a Nimbus order. Used for reconciliation when the
 * webhook is delayed and the customer returns from checkout early.
 */
export async function getNimbusOrder(nimbusOrderId) {
  const { baseUrl, secretKey } = config();
  const response = await fetch(`${baseUrl}/orders/${encodeURIComponent(nimbusOrderId)}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${secretKey}` },
  });
  if (response.status === 404) return null;
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new NimbusApiError(
      body?.error?.code || `HTTP_${response.status}`,
      body?.error?.message || "Nimbus order fetch failed",
      response.status,
    );
  }
  // Same envelope as createNimbusOrder.
  return body?.data ?? body;
}

/**
 * Verifies a Nimbus webhook signature. Must be called with the EXACT raw
 * body bytes — not re-serialised JSON. Returns the parsed event or null on
 * failure.
 *
 * Signature header shape:
 *   PayCo-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<rawBody>")>
 *
 * Replay protection: reject if |now - t| > 5 minutes.
 */
export function verifyNimbusWebhook({ rawBody, signatureHeader, nowSeconds }) {
  const { webhookSecret } = config();
  if (!webhookSecret) throw new Error("NIMBUS_WEBHOOK_SECRET is not set.");
  if (!signatureHeader) return null;

  const parts = Object.fromEntries(
    signatureHeader
      .split(",")
      .map((item) => item.trim().split("="))
      .filter((pair) => pair.length === 2),
  );
  const t = Number(parts.t);
  const v1 = parts.v1;
  const now = Number.isFinite(nowSeconds) ? nowSeconds : Math.floor(Date.now() / 1000);
  if (!Number.isInteger(t) || Math.abs(now - t) > WEBHOOK_TOLERANCE_SECONDS) return null;
  if (!v1) return null;

  const expected = createHmac("sha256", webhookSecret)
    .update(`${t}.${rawBody}`)
    .digest("hex");
  const a = Buffer.from(v1);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    return JSON.parse(rawBody);
  } catch {
    return null;
  }
}

export class NimbusApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = "NimbusApiError";
    this.code = code;
    this.status = status;
  }
}

export function nimbusReturnUrl({ fallback }) {
  return config().returnUrl || fallback || "";
}
