import { NextResponse } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";
import {
  SERVICE_ROLE_NOT_CONFIGURED_ERROR,
  isServiceRoleConfigured,
  isSupabaseConfigured,
  NOT_CONFIGURED_ERROR,
} from "@/lib/supabase/env";
import {
  RAZORPAY_NOT_CONFIGURED_ERROR,
  RazorpayError,
  createRazorpayOrder,
  isRazorpayConfigured,
} from "@/lib/razorpay";

export const runtime = "nodejs";

/** Razorpay key id (public by design — Checkout needs it in the browser). */
function razorpayKeyId() {
  return process.env.RAZORPAY_KEY_ID ?? "";
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/razorpay/order — creates a Razorpay order for one pending
 * milestone on the public contract page. The payer (the client) is typically
 * anonymous, so the milestone lookup runs with the service role; the only
 * trust boundary is the milestone's own DB amount, which is what gets
 * charged — the client never supplies a price.
 *
 * Body: { milestoneId: string, projectId: string }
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
  const milestoneId = typeof body?.milestoneId === "string" ? body.milestoneId : "";
  const projectId = typeof body?.projectId === "string" ? body.projectId : "";

  if (!UUID_RE.test(milestoneId) || !UUID_RE.test(projectId)) {
    return NextResponse.json(
      { error: "Missing or invalid milestoneId / projectId." },
      { status: 400 }
    );
  }

  const supabase = createAdminClient();

  // The amount is read from the DB, never from the client.
  const { data: milestone, error: loadError } = await supabase
    .from("milestones")
    .select("id, project_id, title, amount, status")
    .eq("id", milestoneId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (loadError) {
    return NextResponse.json({ error: loadError.message }, { status: 400 });
  }
  if (!milestone) {
    return NextResponse.json(
      { error: "Milestone not found in this contract." },
      { status: 404 }
    );
  }
  if (milestone.status !== "pending_deposit") {
    return NextResponse.json(
      { error: "This milestone is not awaiting a deposit." },
      { status: 409 }
    );
  }

  const amountPaise = Math.round(Number(milestone.amount) * 100);
  if (!Number.isFinite(amountPaise) || amountPaise < 100) {
    return NextResponse.json(
      { error: "Milestone amount is below the ₹1 Razorpay minimum." },
      { status: 400 }
    );
  }

  try {
    const order = await createRazorpayOrder({
      amountPaise,
      // Razorpay receipts max out at 248 chars; keep it short and unique.
      receipt: `ms_${milestone.id.replace(/-/g, "").slice(0, 16)}_${Date.now().toString(36)}`,
      notes: {
        milestone_id: milestone.id,
        project_id: milestone.project_id,
        milestone_title: milestone.title.slice(0, 200),
      },
    });

    return NextResponse.json({
      orderId: order.id as string,
      amount: amountPaise,
      currency: "INR",
      keyId: razorpayKeyId(),
      milestoneTitle: milestone.title as string,
    });
  } catch (err) {
    if (err instanceof RazorpayError) {
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
    console.error("[razorpay/order] unexpected error:", err);
    return NextResponse.json(
      { error: "Could not create the payment order. Try again." },
      { status: 500 }
    );
  }
}
