"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BadgeCheck, Loader2, XCircle } from "lucide-react";
import { useShop } from "@/components/ShopProvider";

const POLL_INTERVAL_MS = 2000;
const MAX_POLLS = 30; // ~60 seconds before we tell the customer to check /account

/**
 * Landing page after Nimbus hosted checkout. Reads `?order=<local id>` from
 * the URL, polls `/api/orders/:id/status`, and either (a) redirects to the
 * order detail page once the server confirms the payment, or (b) shows a
 * "still processing" message with a manual check link.
 */
export function PaymentReturnView() {
  const router = useRouter();
  const params = useSearchParams();
  const { t, refreshOrders } = useShop();
  // Nimbus appends `?order_id=…&status=…`; we also seed `?order=…` on the
  // return URL we hand them. Accept either so a URL copy-paste still works.
  const orderId = params.get("order") || params.get("order_id");
  const [state, setState] = useState("polling"); // polling | paid | timeout | error
  const [utr, setUtr] = useState("");
  const polls = useRef(0);

  useEffect(() => {
    if (!orderId) {
      setState("error");
      return;
    }
    let active = true;
    const tick = async () => {
      if (!active) return;
      polls.current += 1;
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/status`, {
          credentials: "include",
          cache: "no-store",
        });
        if (!res.ok) throw new Error("status fetch failed");
        const body = await res.json();
        if (body?.paymentStatus === "paid") {
          setUtr(body.utr || "");
          setState("paid");
          await refreshOrders?.();
          window.setTimeout(() => router.push(`/orders/${orderId}`), 1200);
          return;
        }
      } catch {
        // network blip — keep polling
      }
      if (polls.current >= MAX_POLLS) {
        setState("timeout");
        return;
      }
      window.setTimeout(tick, POLL_INTERVAL_MS);
    };
    tick();
    return () => {
      active = false;
    };
  }, [orderId, refreshOrders, router]);

  return (
    <div className="mx-auto grid min-h-[70vh] max-w-xl place-items-center px-4 py-10">
      <div className="w-full rounded-3xl border border-line bg-card p-8 text-center shadow-sm">
        {state === "polling" && (
          <>
            <Loader2 className="mx-auto h-12 w-12 animate-spin text-accent" />
            <h1 className="mt-4 font-serif text-2xl font-semibold text-ink">
              {t?.("confirmingPayment") || "Confirming your payment…"}
            </h1>
            <p className="mt-2 text-sm text-muted">
              {t?.("confirmingPaymentHint") ||
                "Your bank has sent the UPI confirmation. We're matching it with your order — this takes a few seconds."}
            </p>
          </>
        )}
        {state === "paid" && (
          <>
            <BadgeCheck className="mx-auto h-12 w-12 text-accent" />
            <h1 className="mt-4 font-serif text-2xl font-semibold text-ink">
              {t?.("paymentSuccess") || "Payment successful"}
            </h1>
            {utr ? (
              <p className="mt-2 text-sm text-muted">
                UTR <span className="font-mono text-ink">{utr}</span>
              </p>
            ) : null}
            <p className="mt-2 text-sm text-muted">
              {t?.("redirectingToOrder") || "Taking you to your order…"}
            </p>
          </>
        )}
        {state === "timeout" && (
          <>
            <Loader2 className="mx-auto h-12 w-12 text-muted" />
            <h1 className="mt-4 font-serif text-2xl font-semibold text-ink">
              {t?.("stillProcessing") || "Still processing"}
            </h1>
            <p className="mt-2 text-sm text-muted">
              {t?.("stillProcessingHint") ||
                "Your bank is taking longer than usual. We'll email you as soon as the payment confirms. You can also refresh this page or check your orders."}
            </p>
            <div className="mt-6 flex flex-col items-center gap-2 text-sm">
              <Link
                href={orderId ? `/orders/${orderId}` : "/account"}
                className="font-semibold text-accent underline underline-offset-2"
              >
                {t?.("checkOrder") || "Check order status"}
              </Link>
            </div>
          </>
        )}
        {state === "error" && (
          <>
            <XCircle className="mx-auto h-12 w-12 text-red-500" />
            <h1 className="mt-4 font-serif text-2xl font-semibold text-ink">
              {t?.("missingOrder") || "Missing order reference"}
            </h1>
            <p className="mt-2 text-sm text-muted">
              {t?.("missingOrderHint") ||
                "This confirmation page needs an order id. Please check the latest orders in your account."}
            </p>
            <Link href="/account" className="mt-4 inline-block font-semibold text-accent underline underline-offset-2">
              {t?.("backAccount") || "Back to account"}
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
