import { createAdminClient } from "@/lib/supabase/admin";
import type { MilestoneStatus, ProjectStatus } from "@/lib/types";

/**
 * Marks a milestone as funded after a Razorpay payment succeeded.
 *
 * Used by BOTH the Checkout verify route (payer may be anonymous on the
 * public contract link, so RLS cannot govern this write) and the webhook.
 * Requires SUPABASE_SERVICE_ROLE_KEY — see isServiceRoleConfigured().
 *
 * Idempotent: safe to call repeatedly for the same order (unique
 * escrow_transactions.razorpay_order_id + status-guarded milestone update),
 * so a webhook retry or a double submit can never double-fund.
 */
export interface FundResult {
  ok: boolean;
  status?: MilestoneStatus;
  error?: string;
}

export async function markMilestoneFunded(input: {
  milestoneId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  amountPaise: number;
}): Promise<FundResult> {
  const supabase = createAdminClient();

  const { data: milestone, error: loadError } = await supabase
    .from("milestones")
    .select("id, project_id, amount, status")
    .eq("id", input.milestoneId)
    .maybeSingle();

  if (loadError) return { ok: false, error: loadError.message };
  if (!milestone) return { ok: false, error: "Milestone not found." };

  // Amount must match the milestone exactly — an order is always created for
  // the milestone's own amount, so a mismatch means something is wrong.
  const expectedPaise = Math.round(Number(milestone.amount) * 100);
  if (expectedPaise !== input.amountPaise) {
    return {
      ok: false,
      error: `Paid amount (₹${(input.amountPaise / 100).toFixed(2)}) does not match the milestone amount (₹${Number(milestone.amount).toFixed(2)}).`,
    };
  }

  // Already funded (or beyond) — treat as an idempotent success so webhook
  // retries and Checkout's verify + webhook double-fire both converge.
  if (milestone.status !== "pending_deposit") {
    return { ok: true, status: milestone.status as MilestoneStatus };
  }

  const { error: txError } = await supabase.from("escrow_transactions").upsert(
    {
      milestone_id: milestone.id,
      razorpay_order_id: input.razorpayOrderId,
      razorpay_payment_id: input.razorpayPaymentId,
      amount: Number(milestone.amount),
      status: "locked" as const,
    },
    { onConflict: "razorpay_order_id", ignoreDuplicates: true }
  );
  if (txError) return { ok: false, error: txError.message };

  // Status-guarded flip: only pending_deposit can move to funded_in_escrow,
  // so racing callers can't double-apply.
  const { data: updated, error: updateError } = await supabase
    .from("milestones")
    .update({ status: "funded_in_escrow" })
    .eq("id", milestone.id)
    .eq("status", "pending_deposit")
    .select("status")
    .maybeSingle();

  if (updateError) return { ok: false, error: updateError.message };

  // Money moved: a draft contract is now live. (release_due_milestones()
  // only completes active projects, so this keeps the lifecycle honest.)
  if (!updated) {
    // Another caller funded it between our read and the update.
    return { ok: true, status: "funded_in_escrow" };
  }
  await supabase
    .from("projects")
    .update({ status: "active" satisfies ProjectStatus })
    .eq("id", milestone.project_id)
    .eq("status", "draft");

  return { ok: true, status: "funded_in_escrow" };
}
