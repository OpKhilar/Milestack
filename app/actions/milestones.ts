"use server";

import { revalidatePath } from "next/cache";

import { fetchPullRequestMeta } from "@/lib/github";
import { createAdminClient } from "@/lib/supabase/admin";
import { releaseAndPayout } from "@/lib/payouts";
import { createClient } from "@/lib/supabase/server";
import {
  NOT_CONFIGURED_ERROR,
  SERVICE_ROLE_NOT_CONFIGURED_ERROR,
  isServiceRoleConfigured,
  isSupabaseConfigured,
} from "@/lib/supabase/env";
import { isRazorpayConfigured } from "@/lib/razorpay";
import {
  parseFigmaFileKey,
  parseGithubPrInput,
  validateFigmaTarget,
  validateGithubTarget,
} from "@/lib/verification";
import type {
  ActionResult,
  Milestone,
  MilestoneStatus,
  VerificationType,
} from "@/lib/types";

export interface CreateMilestoneInput {
  projectId: string;
  title: string;
  amount: number;
  verificationType: VerificationType;
  githubRepoOwner?: string;
  githubRepoName?: string;
  githubPrNumber?: number;
  figmaFileKey?: string;
  autoReleaseDays?: number;
}

async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

/** Create a milestone on a project the user belongs to (RLS-checked). */
export async function createMilestone(
  input: CreateMilestoneInput
): Promise<ActionResult<Milestone>> {
  if (!isSupabaseConfigured()) {
    return { data: null, error: NOT_CONFIGURED_ERROR };
  }

  const { supabase, user } = await requireUser();
  if (!user) return { data: null, error: "Not authenticated. Sign in first." };

  if (!input.title || input.title.trim().length < 3) {
    return { data: null, error: "Title must be at least 3 characters." };
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    return { data: null, error: "Amount must be greater than 0." };
  }

  // Verification targets must be complete — an incomplete GitHub PR target
  // can never match the webhook, and a bad Figma key fails every check.
  let githubRepoOwner = input.githubRepoOwner?.trim() || null;
  let githubRepoName = input.githubRepoName?.trim() || null;
  let githubPrNumber = input.githubPrNumber || null;
  let figmaFileKey = input.figmaFileKey?.trim() || null;

  if (input.verificationType === "github_pr") {
    const parsed = githubRepoOwner ? parseGithubPrInput(githubRepoOwner) : null;
    if (parsed?.number) {
      githubRepoOwner = parsed.owner ?? githubRepoOwner;
      githubRepoName = parsed.repo ?? githubRepoName;
      githubPrNumber = parsed.number;
    }
    const problem = validateGithubTarget({
      owner: githubRepoOwner ?? "",
      repo: githubRepoName ?? "",
      prNumber: githubPrNumber,
    });
    if (problem) return { data: null, error: problem };
  }
  if (input.verificationType === "figma_approval") {
    figmaFileKey = figmaFileKey
      ? (parseFigmaFileKey(figmaFileKey) ?? figmaFileKey)
      : null;
    const problem = validateFigmaTarget(figmaFileKey ?? "");
    if (problem) return { data: null, error: problem };
  }

  const autoReleaseDays = input.autoReleaseDays ?? 7;
  const autoReleaseDeadline = new Date(
    Date.now() + autoReleaseDays * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data, error } = await supabase
    .from("milestones")
    .insert({
      project_id: input.projectId,
      title: input.title.trim(),
      amount: input.amount,
      verification_type: input.verificationType,
      github_repo_owner: githubRepoOwner,
      github_repo_name: githubRepoName,
      github_pr_number: githubPrNumber,
      figma_file_key: figmaFileKey,
      auto_release_deadline: autoReleaseDeadline,
    })
    .select()
    .single();

  if (error) return { data: null, error: error.message };

  revalidatePath("/dashboard");
  return { data: data as Milestone, error: null };
}

export interface UpdateMilestoneInput {
  title?: string;
  amount?: number;
  verificationType?: VerificationType;
  githubRepoOwner?: string;
  githubRepoName?: string;
  githubPrNumber?: number;
  figmaFileKey?: string;
}

/**
 * Edits a milestone's terms BEFORE it is funded.
 *
 * Fixes the contract-generator trap: `github_pr_number` is captured at
 * contract creation, but the PR doesn't exist yet — if the merged PR ends up
 * with a different number, automated verification would silently never fire.
 * The freelancer can correct the target here instead of recreating the whole
 * contract. RLS scopes the write; the DB guard (00003) rejects edits once
 * status leaves pending_deposit, and this action re-checks first.
 */
export async function updateMilestone(
  milestoneId: string,
  input: UpdateMilestoneInput
): Promise<ActionResult<Milestone>> {
  if (!isSupabaseConfigured()) {
    return { data: null, error: NOT_CONFIGURED_ERROR };
  }

  const { supabase, user } = await requireUser();
  if (!user) return { data: null, error: "Not authenticated. Sign in first." };

  const { data: existing, error: loadError } = await supabase
    .from("milestones")
    .select("id, status, verification_type")
    .eq("id", milestoneId)
    .maybeSingle();
  if (loadError) return { data: null, error: loadError.message };
  if (!existing) {
    return { data: null, error: "Milestone not found or access denied." };
  }
  if (existing.status !== "pending_deposit") {
    return {
      data: null,
      error:
        "This milestone is already funded — its terms are locked. Open a dispute if something needs contesting.",
    };
  }

  const verificationType = input.verificationType ?? existing.verification_type;

  let githubRepoOwner = input.githubRepoOwner?.trim() || null;
  let githubRepoName = input.githubRepoName?.trim() || null;
  let githubPrNumber = input.githubPrNumber || null;
  let figmaFileKey = input.figmaFileKey?.trim() || null;

  if (verificationType === "github_pr") {
    const parsed = githubRepoOwner ? parseGithubPrInput(githubRepoOwner) : null;
    if (parsed?.number) {
      githubRepoOwner = parsed.owner ?? githubRepoOwner;
      githubRepoName = parsed.repo ?? githubRepoName;
      githubPrNumber = parsed.number;
    }
    const problem = validateGithubTarget({
      owner: githubRepoOwner ?? "",
      repo: githubRepoName ?? "",
      prNumber: githubPrNumber,
    });
    if (problem) return { data: null, error: problem };
  }
  if (verificationType === "figma_approval") {
    figmaFileKey = figmaFileKey ? (parseFigmaFileKey(figmaFileKey) ?? figmaFileKey) : null;
    const problem = validateFigmaTarget(figmaFileKey ?? "");
    if (problem) return { data: null, error: problem };
  }

  const patch: Record<string, unknown> = { verification_type: verificationType };
  if (input.title !== undefined) {
    const title = input.title.trim();
    if (title.length < 3) {
      return { data: null, error: "Title must be at least 3 characters." };
    }
    patch.title = title;
  }
  if (input.amount !== undefined) {
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      return { data: null, error: "Amount must be greater than 0." };
    }
    patch.amount = input.amount;
  }
  if (verificationType === "github_pr") {
    patch.github_repo_owner = githubRepoOwner;
    patch.github_repo_name = githubRepoName;
    patch.github_pr_number = githubPrNumber;
    patch.figma_file_key = null;
  } else if (verificationType === "figma_approval") {
    patch.figma_file_key = figmaFileKey;
    patch.github_repo_owner = null;
    patch.github_repo_name = null;
    patch.github_pr_number = null;
  } else {
    patch.github_repo_owner = null;
    patch.github_repo_name = null;
    patch.github_pr_number = null;
    patch.figma_file_key = null;
  }

  const { data, error } = await supabase
    .from("milestones")
    .update(patch)
    .eq("id", milestoneId)
    .eq("status", "pending_deposit")
    .select()
    .maybeSingle();

  if (error) return { data: null, error: error.message };
  if (!data) {
    return {
      data: null,
      error: "Milestone was funded while editing — refresh; its terms are now locked.",
    };
  }

  revalidatePath("/dashboard");
  revalidatePath(`/contract/${data.project_id}`);
  return { data: data as Milestone, error: null };
}

/**
 * Freelancer submits work: funded_in_escrow -> ready_for_review, stamping
 * submitted_at and (re)starting the auto-release window.
 *
 * Only manual_review milestones may be submitted by hand — GitHub PR and
 * Figma milestones flip through their automated checks (checkGithubPr /
 * /api/verify/figma), and the DB guard rejects anything else, so work can
 * never be certified past the verification the client funded.
 */
export async function submitMilestoneForReview(
  milestoneId: string
): Promise<ActionResult<Milestone>> {
  if (!isSupabaseConfigured()) {
    return { data: null, error: NOT_CONFIGURED_ERROR };
  }

  const { supabase, user } = await requireUser();
  if (!user) return { data: null, error: "Not authenticated. Sign in first." };

  const { data: existing, error: loadError } = await supabase
    .from("milestones")
    .select("id, status, verification_type")
    .eq("id", milestoneId)
    .maybeSingle();
  if (loadError) return { data: null, error: loadError.message };
  if (!existing) {
    return { data: null, error: "Milestone not found or access denied." };
  }
  if (existing.verification_type !== "manual_review") {
    return {
      data: null,
      error:
        "This milestone verifies automatically — it submits for review when the pull request merges or the Figma check passes.",
    };
  }

  const autoReleaseDeadline = new Date(
    Date.now() + 7 * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data, error } = await supabase
    .from("milestones")
    .update({
      status: "ready_for_review",
      submitted_at: new Date().toISOString(),
      auto_release_deadline: autoReleaseDeadline,
    })
    .eq("id", milestoneId)
    .in("status", ["funded_in_escrow"])
    .select()
    .maybeSingle();

  if (error) return { data: null, error: error.message };
  if (!data) {
    return {
      data: null,
      error: "Milestone not found, not funded in escrow, or access denied.",
    };
  }

  revalidatePath("/dashboard");
  return { data: data as Milestone, error: null };
}

/**
 * Client approves work: ready_for_review -> released, executing the Razorpay
 * Route transfer to the freelancer's UPI.
 *
 * With payout env (service role + Razorpay keys) the shared executor runs:
 * transfer first (unique_tag-idempotent), then status-guarded release — a
 * failed payout leaves the milestone in review for the cron to retry.
 * Without that env (local dev), falls back to the plain RLS release so the
 * escrow state machine still works end-to-end minus the money movement.
 */
export async function releaseMilestone(
  milestoneId: string
): Promise<ActionResult<Milestone>> {
  if (!isSupabaseConfigured()) {
    return { data: null, error: NOT_CONFIGURED_ERROR };
  }

  if (isServiceRoleConfigured() && isRazorpayConfigured()) {
    const result = await releaseAndPayout(milestoneId);
    revalidatePath("/dashboard");
    if (!result.ok) return { data: null, error: result.error ?? "Payout failed." };
    return {
      data: { id: milestoneId, status: result.status } as Milestone,
      error: null,
    };
  }

  const { supabase, user } = await requireUser();
  if (!user) return { data: null, error: "Not authenticated. Sign in first." };

  const { data, error } = await supabase
    .from("milestones")
    .update({ status: "released" })
    .eq("id", milestoneId)
    .eq("status", "ready_for_review")
    .select()
    .maybeSingle();

  if (error) return { data: null, error: error.message };
  if (!data) {
    return {
      data: null,
      error: "Milestone not found, not ready for review, or access denied.",
    };
  }

  revalidatePath("/dashboard");
  return { data: data as Milestone, error: null };
}

/**
 * Manual "Check PR" — fixes the silent webhook dead-end.
 *
 * When no GitHub webhook is configured (or a delivery was missed), a merged
 * PR would leave the milestone funded forever. Any project member can ask the
 * server to check the PR's real state via the GitHub REST API; if it is
 * merged, the milestone performs the same transition the webhook would have
 * (funded_in_escrow → ready_for_review + 7-day timer), written with the
 * service role because the DB guard reserves verified-work flips for trusted
 * server paths. RLS scopes the read; the write is status-guarded, so a
 * webhook race or double click can never double-apply.
 */
export interface GithubCheckResult {
  merged: boolean;
  state: string;
  title: string;
  url: string;
  prNumber: number;
  /** Present when the merge was just detected and the timer started. */
  autoReleaseDeadline?: string;
}

export async function checkGithubPr(
  milestoneId: string
): Promise<ActionResult<GithubCheckResult>> {
  if (!isSupabaseConfigured()) {
    return { data: null, error: NOT_CONFIGURED_ERROR };
  }

  const { supabase, user } = await requireUser();
  if (!user) return { data: null, error: "Not authenticated. Sign in first." };

  const { data: milestone, error: loadError } = await supabase
    .from("milestones")
    .select(
      "id, project_id, status, verification_type, github_repo_owner, github_repo_name, github_pr_number"
    )
    .eq("id", milestoneId)
    .maybeSingle();
  if (loadError) return { data: null, error: loadError.message };
  if (!milestone) {
    return { data: null, error: "Milestone not found or access denied." };
  }
  if (
    milestone.verification_type !== "github_pr" ||
    !milestone.github_repo_owner ||
    !milestone.github_repo_name ||
    !milestone.github_pr_number
  ) {
    return {
      data: null,
      error: "This milestone is not set up for GitHub PR verification.",
    };
  }
  if (milestone.status !== "funded_in_escrow") {
    return {
      data: null,
      error: `Only a funded milestone can be checked (this one is "${milestone.status}").`,
    };
  }

  const meta = await fetchPullRequestMeta({
    owner: milestone.github_repo_owner,
    repo: milestone.github_repo_name,
    number: milestone.github_pr_number,
  });
  if (!meta) {
    return {
      data: null,
      error:
        "Could not reach GitHub for that pull request — check the owner/repo/PR number, or try again later (private repos need GITHUB_TOKEN).",
    };
  }

  const result: GithubCheckResult = {
    merged: meta.merged,
    state: meta.state,
    title: meta.title,
    url: meta.url,
    prNumber: meta.number,
  };

  if (!meta.merged) {
    return { data: result, error: null };
  }

  // Merged — apply the same transition the webhook performs. Trusted path:
  // the DB guard only lets verified work flip without a member session.
  if (!isServiceRoleConfigured()) {
    return { data: null, error: SERVICE_ROLE_NOT_CONFIGURED_ERROR };
  }
  const admin = createAdminClient();
  const deadline = new Date(
    Date.now() + 7 * 24 * 60 * 60 * 1000
  ).toISOString();
  const { data: updated, error: updateError } = await admin
    .from("milestones")
    .update({
      status: "ready_for_review" satisfies MilestoneStatus,
      submitted_at: new Date().toISOString(),
      auto_release_deadline: deadline,
    })
    .eq("id", milestone.id)
    .eq("status", "funded_in_escrow")
    .select("id")
    .maybeSingle();
  if (updateError) return { data: null, error: updateError.message };

  if (updated) {
    result.autoReleaseDeadline = deadline;
    revalidatePath("/dashboard");
    revalidatePath(`/contract/${milestone.project_id}`);
  }

  return { data: result, error: null };
}

/** List milestones for a project the user belongs to (RLS-checked). */
export async function listMilestones(
  projectId: string
): Promise<ActionResult<Milestone[]>> {
  if (!isSupabaseConfigured()) {
    return { data: null, error: NOT_CONFIGURED_ERROR };
  }

  const { supabase, user } = await requireUser();
  if (!user) return { data: null, error: "Not authenticated. Sign in first." };

  const { data, error } = await supabase
    .from("milestones")
    .select("*")
    .eq("project_id", projectId)
    .order("created_at", { ascending: true });

  if (error) return { data: null, error: error.message };
  return { data: data as Milestone[], error: null };
}
