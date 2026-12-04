import { authResponse, currentUser, getOrderById, markOrderPaid } from "@/lib/auth";
import { getNimbusOrder } from "@/lib/nimbus";

/**
 * Lightweight polling endpoint used by the /checkout/return page. Returns the
 * current payment status of the user's own order. If the local state is still
 * `awaiting_payment` but Nimbus already marked the gateway order as paid
 * (webhook delayed), we reconcile here so the UX unblocks within one poll.
 */
export const dynamic = "force-dynamic";

export async function GET(_request, { params }) {
  try {
    const user = await currentUser();
    if (!user) return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
    const { id } = await params;
    let order = await getOrderById(id, user.id);
    if (!order) return Response.json({ ok: false, error: "NOT_FOUND" }, { status: 404 });

    // Reconcile if we're still awaiting_payment but have a Nimbus order id.
    if (order.paymentStatus === "awaiting_payment" && order.nimbusOrderId) {
      try {
        const nimbus = await getNimbusOrder(order.nimbusOrderId);
        if (nimbus?.status === "paid") {
          const updated = await markOrderPaid({
            nimbusOrderId: order.nimbusOrderId,
            paymentId: nimbus.payment_id || null,
            utr: nimbus.utr || null,
          });
          if (updated) order = updated;
        }
      } catch {
        // Silently fall back to the stored status; webhook will catch up.
      }
    }

    return Response.json({
      ok: true,
      orderId: order.id,
      paymentStatus: order.paymentStatus,
      paymentId: order.paymentId,
      utr: order.utr,
      paidAt: order.paidAt,
    });
  } catch (error) {
    return authResponse(error);
  }
}
