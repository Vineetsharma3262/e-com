"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Lock, ShieldCheck, Smartphone } from "lucide-react";
import { Logo } from "@/components/Logo";
import { useShop } from "@/components/ShopProvider";
import { useRequireUser } from "@/components/useRequireUser";
import { clearCheckout, clearPendingPayment, readPendingPayment } from "@/lib/checkout";
import { getProduct } from "@/lib/catalog";
import { formatINR, site } from "@/lib/site";

/**
 * Hosted-checkout handoff: the customer sees a summary + one button. On click
 * we POST to /api/checkout/pay which creates the local order, calls Nimbus's
 * /v1/orders and returns the hosted checkout URL to redirect to. The actual
 * UPI QR + status polling happens on Nimbus's page; the customer returns to
 * /checkout/return which polls our status endpoint and lands on the order
 * page once the signed webhook confirms the payment.
 */
export function PaymentView() {
  const router = useRouter();
  const { t, clearCart } = useShop();
  const signedIn = useRequireUser("/checkout/pay");
  const [pending, setPending] = useState(undefined);
  const [error, setError] = useState("");
  const [phase, setPhase] = useState("form"); // form | submitting

  useEffect(() => {
    setPending(readPendingPayment());
  }, []);

  const summary = useMemo(() => {
    if (!pending) return null;
    const lines = (pending.lines || [])
      .map((line) => {
        const product = getProduct(line.slug);
        if (!product) return null;
        return { ...line, product };
      })
      .filter(Boolean);
    const subtotal = lines.reduce((sum, line) => sum + line.product.price * line.qty, 0);
    const shipping = lines.length === 0 ? 0 : subtotal >= site.freeShippingOver ? 0 : site.shippingFee;
    return { lines, subtotal, shipping, total: subtotal + shipping };
  }, [pending]);

  async function pay() {
    if (!pending || !summary || phase === "submitting") return;
    setError("");
    setPhase("submitting");
    try {
      const response = await fetch("/api/checkout/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          addressId: pending.address?.id,
          lines: summary.lines.map((line) => ({
            slug: line.product.slug,
            size: line.size,
            qty: line.qty,
          })),
        }),
      });
      const data = await response.json().catch(() => ({ ok: false, error: "PAYMENT_START_FAILED" }));
      if (!data?.ok || !data?.checkoutUrl) {
        setPhase("form");
        // Surface the actual server-side reason to the customer instead of
        // the generic "Could not start" so real causes (missing key, wrong
        // currency, upstream downtime) are visible without digging into logs.
        const generic = t?.("paymentStartFailed") || "Could not start the payment. Please try again.";
        const reason = data?.message || data?.error;
        setError(reason ? `${generic} (${reason})` : generic);
        console.error("[checkout/pay] non-ok response", data);
        return;
      }
      // Clear local draft BEFORE redirect so a browser back-button lands on an
      // empty cart rather than silently double-charging.
      if (pending.source === "cart") clearCart();
      clearCheckout();
      clearPendingPayment();
      window.location.href = data.checkoutUrl;
    } catch {
      setPhase("form");
      setError(t?.("paymentStartFailed") || "Could not start the payment. Please try again.");
    }
  }

  if (!signedIn || pending === undefined) {
    return <p className="mx-auto max-w-5xl px-4 py-16 text-muted">{t("lookingUp")}</p>;
  }

  if (!pending || !summary || summary.lines.length === 0) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <p className="text-muted">{t("emptyCheckout")}</p>
        <Link href="/checkout" className="mt-4 inline-block font-semibold text-accent underline underline-offset-2">
          {t("checkout")}
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-[70vh] bg-bg-alt py-8">
      <div className="mx-auto max-w-4xl px-4">
        <div className="overflow-hidden rounded-3xl border border-line bg-card shadow-xl">
          <div className="grid lg:grid-cols-[0.85fr_1.15fr]">
            <div className="bg-night px-6 py-8 text-[#f3ece3]">
              <Logo tone="light" />
              <p className="mt-8 text-xs font-bold uppercase tracking-[0.18em] text-[#f2b544]">
                {t?.("orderTotal") || "Order total"}
              </p>
              <p className="mt-3 font-serif text-4xl font-semibold">{formatINR(summary.total)}</p>
              <ul className="mt-6 space-y-3 text-sm text-[#f3ece3]/80">
                {summary.lines.map((line) => (
                  <li key={`${line.slug}-${line.size}`} className="flex justify-between gap-3">
                    <span>
                      {line.product.name}
                      <span className="block text-xs text-[#f3ece3]/55">
                        {line.size} · × {line.qty}
                      </span>
                    </span>
                    <span>{formatINR(line.product.price * line.qty)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-6 flex items-center gap-2 text-xs text-[#f3ece3]/60">
                <Lock className="h-3.5 w-3.5" />
                {t("paySecure")}
              </p>
            </div>
            <div className="flex flex-col gap-6 p-6 sm:p-8">
              <div>
                <h2 className="font-serif text-2xl font-semibold text-ink">
                  {t?.("payWithUpi") || "Pay with UPI"}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {t?.("payWithUpiHint") ||
                    "You'll be taken to a secure checkout to scan a QR code or open your UPI app. The payment reflects here as soon as your bank confirms."}
                </p>
              </div>

              <ul className="grid gap-3 text-sm text-ink">
                <li className="flex items-start gap-3 rounded-2xl border border-line bg-bg px-4 py-3">
                  <Smartphone className="mt-0.5 h-4 w-4 text-accent" />
                  <div>
                    <p className="font-semibold">
                      {t?.("instantUpi") || "Any UPI app — GPay, PhonePe, Paytm, BHIM"}
                    </p>
                    <p className="text-xs text-muted">
                      {t?.("scanOrTap") || "Scan the QR or tap “Open UPI app”."}
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3 rounded-2xl border border-line bg-bg px-4 py-3">
                  <ShieldCheck className="mt-0.5 h-4 w-4 text-accent" />
                  <div>
                    <p className="font-semibold">
                      {t?.("bankConfirmed") || "Bank-confirmed before we ship"}
                    </p>
                    <p className="text-xs text-muted">
                      {t?.("bankConfirmedHint") ||
                        "Your order starts moving only when the UTR arrives from the bank."}
                    </p>
                  </div>
                </li>
              </ul>

              {error ? (
                <p className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-600">
                  {error}
                </p>
              ) : null}

              <button
                type="button"
                onClick={pay}
                disabled={phase === "submitting"}
                className="w-full rounded-full bg-accent py-3.5 font-semibold text-white transition hover:bg-accent-hover disabled:opacity-60"
              >
                {phase === "submitting"
                  ? t?.("redirecting") || "Opening secure checkout…"
                  : `${t("pay")} ${formatINR(summary.total)}`}
              </button>
              <Link
                href="/checkout"
                className="block text-center text-sm font-semibold text-muted hover:text-ink"
              >
                {t("backToCheckout")}
              </Link>
              <button
                type="button"
                onClick={() => {
                  clearPendingPayment();
                  router.push("/checkout");
                }}
                className="text-center text-xs font-medium text-muted underline underline-offset-2 hover:text-ink"
              >
                {t?.("cancelPayment") || "Cancel this payment"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
