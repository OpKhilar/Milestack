import { NextResponse } from "next/server";

import { markMilestoneFunded } from "@/lib/escrow";
import {
  SERVICE_ROLE_NOT_CONFIGURED_ERROR,
  isServiceRoleConfigured,
  isSupabaseConfigured,
  NOT_CONFIGURED_ERROR,
} from "@/lib/supabase/env";
import {
  RAZORPAY_NOT_CONFIGURED_ERROR,
  RazorpayError,
  fetchRazorpayOrder,
  fetchRazorpayPayment,
  isRazorpayConfigured,
  verifyCheckoutSignature,
} from "@/lib/razorpay";

export const runtime = "nodejs";

/**
 * POST /api/razorpay/verify — called by the Checkout handler in the browser
 * after a payment succeeds. Verifies the HMAC signature Razorpay handed the
 * client, then re-fetches the payment server-side (never trusts the client's
 * claim) before flipping the milestone to funded_in_escrow. The webhook stays
 * the authoritative fallback; markMilestoneFunded is idempotent so both paths
 * can safely run.
 *
 * Body: { orderId, paymentId, signature }
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: NOT_CONFIGURED_ERROR }, { status: 503 });
  }
  if (!isServiceRoleConfigured()) {
    return NextResponse.json(
      { error: SERVICE_ROLE_NOT_CONFIGURED_ERROR },
      { status: 503 }
    );
  }
  if (!isRazorpayConfigured()) {
    return NextResponse.json(
      { error: RAZORPAY_NOT_CONFIGURED_ERROR },
      { status: 503 }
    );
  }

  const body = await request.json().catch(() => null);
  const orderId = typeof body?.orderId === "string" ? body.orderId : "";
  const paymentId = typeof body?.paymentId === "string" ? body.paymentId : "";
  const signature = typeof body?.signature === "string" ? body.signature : "";

  if (!orderId || !paymentId || !signature) {
    return NextResponse.json(
      { error: "Missing orderId / paymentId / signature." },
      { status: 400 }
    );
  }

  // 1) Signature check — proves Razorpay issued this handler response.
  if (!verifyCheckoutSignature({ orderId, paymentId, signature })) {
    return NextResponse.json(
      { error: "Signature verification failed." },
      { status: 400 }
    );
  }

  try {
    // 2) Server-side truth: the payment exists, belongs to this order, and
    //    was actually captured (capture: "automatic" on order creation).
    const payment = await fetchRazorpayPayment(paymentId);
    if (payment.order_id !== orderId) {
      return NextResponse.json(
        { error: "Payment does not belong to this order." },
        { status: 400 }
      );
    }
    if (payment.captured !== true) {
      return NextResponse.json(
        { error: "Payment is authorized but not captured yet." },
        { status: 409 }
      );
    }

    // 3) Resolve the milestone from the order's notes — not from the client.
    const order = await fetchRazorpayOrder(orderId);
    const milestoneId = order?.notes?.milestone_id as string | undefined;
    if (!milestoneId) {
      return NextResponse.json(
        { error: "Order has no milestone attached." },
        { status: 400 }
      );
    }

    const result = await markMilestoneFunded({
      milestoneId,
      razorpayOrderId: orderId,
      razorpayPaymentId: paymentId,
      amountPaise: Number(payment.amount),
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    // Hand the payment id back so the (possibly anonymous) payer gets an
    // immediate receipt — it also stays visible on the contract page.
    return NextResponse.json({
      ok: true,
      status: result.status,
      paymentId,
      orderId,
      amountPaise: Number(payment.amount),
    });
  } catch (err) {
    if (err instanceof RazorpayError) {
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
    console.error("[razorpay/verify] unexpected error:", err);
    return NextResponse.json(
      { error: "Could not verify the payment. Try again." },
      { status: 500 }
    );
  }
}
