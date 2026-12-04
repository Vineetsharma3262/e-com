import { authResponse, createOrder, attachNimbusOrder, currentUser } from "@/lib/auth";
import { createNimbusOrder, NimbusApiError } from "@/lib/nimbus";

/**
 * Starts an online payment: (1) persists the order locally with status
 * `awaiting_payment`, (2) creates the gateway order at Nimbus and attaches
 * its id to the local row, (3) returns the hosted checkout URL for the
 * browser to redirect to.
 *
 * If the Nimbus call fails the local order stays `awaiting_payment` and the
 * client can retry — the local order id is also returned so the customer is
 * never stranded without a reference.
 */
export async function POST(request) {
  try {
    const user = await currentUser();
    if (!user) return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
    const body = await request.json().catch(() => ({}));
    const order = await createOrder(user.id, { ...body, payment: "online" });

    try {
      // Nimbus appends ?order_id=…&status=… on redirect; our /checkout/return
      // page reads `order_id` and polls /api/orders/:id/status.
      const returnBase = process.env.NIMBUS_RETURN_URL || "";
      const returnUrl = returnBase ? `${returnBase}?order=${encodeURIComponent(order.id)}` : undefined;
      const nimbus = await createNimbusOrder({
        amountPaise: order.total * 100, // local amounts are in rupees; Nimbus wants paise
        receipt: order.id,
        returnUrl,
        notes: { user_id: user.id },
      });
      await attachNimbusOrder(order.id, nimbus.nimbusOrderId);
      if (!nimbus.checkoutUrl) {
        return Response.json(
          { ok: false, error: "NIMBUS_NO_CHECKOUT", orderId: order.id },
          { status: 502 },
        );
      }
      return Response.json({
        ok: true,
        orderId: order.id,
        nimbusOrderId: nimbus.nimbusOrderId,
        checkoutUrl: nimbus.checkoutUrl,
      });
    } catch (error) {
      if (error instanceof NimbusApiError) {
        console.error("[checkout/pay] nimbus api error", {
          code: error.code,
          status: error.status,
          message: error.message,
          orderId: order.id,
        });
        return Response.json(
          { ok: false, error: error.code, message: error.message, orderId: order.id },
          { status: 502 },
        );
      }
      throw error;
    }
  } catch (error) {
    // Log the actual stack so the Vercel/Render/Netlify logs tell us what
    // broke rather than returning an opaque 500 to the browser.
    console.error("[checkout/pay] fatal", error);
    const authResp = authResponse(error);
    if (authResp) return authResp;
    return Response.json(
      {
        ok: false,
        error: "CHECKOUT_PAY_FAILED",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    );
  }
}
