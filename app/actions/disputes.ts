"use server";

import { revalidatePath } from "next/cache";

import {
  ADMIN_NOT_CONFIGURED_ERROR,
  isAdminConfigured,
  requireAdmin,
} from "@/lib/admin";
import { refundDispute, releaseAndPayout } from "@/lib/payouts";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  NOT_CONFIGURED_ERROR,
  SERVICE_ROLE_NOT_CONFIGURED_ERROR,
  isServiceRoleConfigured,
  isSupabaseConfigured,
} from "@/lib/supabase/env";
import type { ActionResult, Dispute, DisputeStatus } from "@/lib/types";

/**
 * Dispute resolution server action — admin-only (ADMIN_EMAILS allowlist,
 * re-checked here; the page gate is UI convenience).
 *
 * Both outcomes run through the shared payout executors with the milestone
 * in its `disputed` state, so money movement keeps the same idempotency
 * guarantees as the approve/cron paths. The dispute row is flipped LAST and
 * status-guarded: if an executor fails, the dispute stays open and the admin
 * can simply retry.
 */

export type DisputeOutcome = "release" | "refund";

export async function resolveDispute(
  disputeId: string,
  outcome: DisputeOutcome
): Promise<ActionResult<Dispute>> {
  if (!isSupabaseConfigured()) {
    return { data: null, error: NOT_CONFIGURED_ERROR };
  }
  if (!isAdminConfigured()) {
    return { data: null, error: ADMIN_NOT_CONFIGURED_ERROR };
  }
  if (!isServiceRoleConfigured()) {
    return { data: null, error: SERVICE_ROLE_NOT_CONFIGURED_ERROR };
  }
  if (outcome !== "release" && outcome !== "refund") {
    return { data: null, error: "Unknown resolution outcome." };
  }

  const gate = await requireAdmin();
  if (gate.unauthenticated) {
    return { data: null, error: "Not authenticated. Sign in first." };
  }
  if (gate.forbidden) {
    return { data: null, error: "Admin access denied." };
  }

  const supabase = createAdminClient();

  // Load the dispute and its milestone under the service role; the status
  // guard below makes concurrent clicks / double submits harmless.
  const { data: dispute, error: loadError } = await supabase
    .from("disputes")
    .select("id, milestone_id, status")
    .eq("id", disputeId)
    .maybeSingle();

  if (loadError) return { data: null, error: loadError.message };
  if (!dispute) return { data: null, error: "Dispute not found." };
  if (dispute.status !== "open") {
    return {
      data: null,
      error: "This dispute has already been resolved.",
    };
  }

  // Money first — release pays the freelancer, refund returns the client's
  // escrow payment. Both are idempotent and status-guarded on the milestone.
  const payout =
    outcome === "release"
      ? await releaseAndPayout(dispute.milestone_id, { fromStatus: "disputed" })
      : await refundDispute(dispute.milestone_id);

  if (!payout.ok) {
    return { data: null, error: payout.error ?? "Resolution failed." };
  }

  const nextStatus: DisputeStatus =
    outcome === "release" ? "resolved_freelancer" : "resolved_client";

  const { data: updated, error: updateError } = await supabase
    .from("disputes")
    .update({ status: nextStatus })
    .eq("id", dispute.id)
    .eq("status", "open")
    .select()
    .maybeSingle();

  if (updateError) return { data: null, error: updateError.message };
  if (!updated) {
    // Extremely unlikely (status re-checked above), but never lie about it:
    // the money moved; the dispute row needs a manual status fix.
    return {
      data: null,
      error:
        "Funds moved, but the dispute row could not be marked resolved — refresh and check before retrying.",
    };
  }

  revalidatePath("/admin/disputes/[disputeId]", "page");
  revalidatePath("/dashboard");
  return { data: updated as Dispute, error: null };
}

/* ------------------------------------------------------------------ *
 * Raising a dispute — either project member, from the milestone rows
 * ------------------------------------------------------------------ */

export interface RaiseDisputeInput {
  milestoneId: string;
  reason: string;
  evidenceUrl?: string;
}

/** Maps raw PostgREST/trigger errors to messages a user can act on. */
function friendlyDisputeError(raw: string): string {
  if (raw.includes("disputes_one_open_per_milestone")) {
    return "There is already an open dispute on this milestone.";
  }
  if (raw.includes("Disputes can only be raised")) {
    return "Disputes can only be raised on milestones that are funded or awaiting review.";
  }
  if (raw.includes("Milestone not found")) {
    return "Milestone not found or access denied.";
  }
  return raw;
}

/**
 * Either project member opens a dispute on a funded / awaiting-review
 * milestone, freezing its escrow until an admin resolves the case.
 *
 * Runs under the member's session so RLS decides membership and stamps
 * raised_by = self; the DB triggers do the rest: one open case per
 * milestone (unique index), fund-backed milestones only, and the freeze
 * of the milestone + project. If the insert loses the unique race, the
 * friendly error tells the member a case is already open.
 */
export async function raiseDispute(
  input: RaiseDisputeInput
): Promise<ActionResult<Dispute>> {
  if (!isSupabaseConfigured()) {
    return { data: null, error: NOT_CONFIGURED_ERROR };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { data: null, error: "Not authenticated. Sign in first." };

  const reason = (input.reason ?? "").trim();
  if (reason.length < 10) {
    return {
      data: null,
      error: "Describe the problem in at least 10 characters — the admin team reviews it.",
    };
  }
  if (reason.length > 2000) {
    return { data: null, error: "Reason is too long (2000 characters max)." };
  }

  let evidenceUrl = input.evidenceUrl?.trim() || null;
  if (evidenceUrl) {
    try {
      const url = new URL(evidenceUrl);
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new Error("bad protocol");
      }
    } catch {
      return {
        data: null,
        error: "Evidence must be a valid http(s) link (e.g. a Drive or Loom URL).",
      };
    }
  }

  const { data, error } = await supabase
    .from("disputes")
    .insert({
      milestone_id: input.milestoneId,
      raised_by_id: user.id, // enforced again by RLS
      reason,
      evidence_url: evidenceUrl,
    })
    .select()
    .maybeSingle();

  if (error) return { data: null, error: friendlyDisputeError(error.message) };
  if (!data) {
    return { data: null, error: "Could not open the dispute — refresh and retry." };
  }

  revalidatePath("/dashboard");
  return { data: data as Dispute, error: null };
}
