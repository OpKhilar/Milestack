import { NextResponse } from "next/server";

import { markMilestoneFunded } from "@/lib/escrow";
import {
  SERVICE_ROLE_NOT_CONFIGURED_ERROR,
  isServiceRoleConfigured,
  isSupabaseConfigured,
  NOT_CONFIGURED_ERROR,
} from "@/lib/supabase/env";
import {
  RAZORPAY_WEBHOOK_NOT_CONFIGURED_ERROR,
  RazorpayError,
  fetchRazorpayOrder,
  isWebhookConfigured,
  verifyWebhookSignature,
} from "@/lib/razorpay";

export const runtime = "nodejs";

/**
 * POST /api/razorpay/webhook — authoritative payment confirmation. Razorpay
 * signs the raw body with RAZORPAY_WEBHOOK_SECRET; we verify before acting.
 * Handles payment.captured (auto-capture orders) and forwards nothing else.
 * Safe against retries: markMilestoneFunded is idempotent.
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
  if (!isWebhookConfigured()) {
    return NextResponse.json(
      { error: RAZORPAY_WEBHOOK_NOT_CONFIGURED_ERROR },
      { status: 503 }
    );
  }

  // The signature covers the exact bytes Razorpay sent — read raw text, not JSON.
  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature");

  if (!verifyWebhookSignature(rawBody, signature)) {
    return NextResponse.json(
      { error: "Invalid webhook signature." },
      { status: 400 }
    );
  }

  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Malformed body." }, { status: 400 });
  }

  // Only captured payments move money into escrow; acknowledge everything
  // else so Razorpay doesn't retry forever.
  if (event?.event !== "payment.captured") {
    return NextResponse.json({ ok: true, ignored: event?.event ?? "unknown" });
  }

  const payment = event?.payload?.payment?.entity;
  const orderId = payment?.order_id as string | undefined;
  const paymentId = payment?.id as string | undefined;
  if (!orderId || !paymentId) {
    return NextResponse.json({ ok: true, ignored: "missing payment ids" });
  }

  try {
    // Resolve the milestone from the order notes (server-side truth).
    const order = await fetchRazorpayOrder(orderId);
    const milestoneId = order?.notes?.milestone_id as string | undefined;
    if (!milestoneId) {
      return NextResponse.json({ ok: true, ignored: "order has no milestone" });
    }

    const result = await markMilestoneFunded({
      milestoneId,
      razorpayOrderId: orderId,
      razorpayPaymentId: paymentId,
      amountPaise: Number(payment.amount),
    });

    if (!result.ok) {
      // 500 so Razorpay retries — transient DB issues recover on retry.
      return NextResponse.json({ error: result.error }, { status: 500 });
    }

    return NextResponse.json({ ok: true, status: result.status });
  } catch (err) {
    if (err instanceof RazorpayError) {
      // 502 so Razorpay retries a transient upstream failure.
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
    console.error("[razorpay/webhook] unexpected error:", err);
    return NextResponse.json({ error: "Webhook failed." }, { status: 500 });
  }
}
