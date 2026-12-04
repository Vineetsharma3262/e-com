import { getOrderByNimbusId, markOrderPaid } from "@/lib/auth";
import { verifyNimbusWebhook } from "@/lib/nimbus";

/**
 * Nimbus webhook receiver. Only `order.paid` is actioned today; other event
 * types are acknowledged but ignored.
 *
 * Replies 2xx on signature mismatch so the aggregator does not retry a
 * tampered payload forever — the real failure mode is a bad secret, not a
 * transient error. Downstream processing errors return 5xx so the retry
 * schedule (1/2/5/10/30/60 min, 24h window) recovers us.
 */
export const dynamic = "force-dynamic";

export async function POST(request) {
  const rawBody = await request.text();
  const signatureHeader = request.headers.get("PayCo-Signature") || request.headers.get("payco-signature");
  const deliveryId = request.headers.get("Nimbus-Delivery") || "";

  const event = verifyNimbusWebhook({ rawBody, signatureHeader });
  if (!event) {
    console.warn("[nimbus webhook] invalid signature", { deliveryId });
    return Response.json({ ok: true, ignored: "invalid_signature" }, { status: 200 });
  }
  if (event.type !== "order.paid") {
    return Response.json({ ok: true, ignored: event.type || "unknown" }, { status: 200 });
  }

  const nimbusOrder = event?.data?.object;
  const nimbusOrderId = nimbusOrder?.id;
  if (!nimbusOrderId) {
    return Response.json({ ok: true, ignored: "missing_order_id" }, { status: 200 });
  }

  try {
    const existing = await getOrderByNimbusId(nimbusOrderId);
    if (!existing) {
      console.warn("[nimbus webhook] unknown order", { nimbusOrderId, deliveryId });
      return Response.json({ ok: true, ignored: "unknown_order" }, { status: 200 });
    }
    const updated = await markOrderPaid({
      nimbusOrderId,
      paymentId: nimbusOrder.payment_id || null,
      utr: nimbusOrder.utr || null,
    });
    return Response.json({
      ok: true,
      orderId: existing.id,
      alreadyPaid: !updated,
    });
  } catch (error) {
    console.error("[nimbus webhook] failed", { nimbusOrderId, deliveryId, error: String(error) });
    return Response.json({ ok: false, error: "INTERNAL" }, { status: 500 });
  }
}
