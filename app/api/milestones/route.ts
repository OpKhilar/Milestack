import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { NOT_CONFIGURED_ERROR, isSupabaseConfigured } from "@/lib/supabase/env";
import {
  parseFigmaFileKey,
  parseGithubPrInput,
  validateFigmaTarget,
  validateGithubTarget,
} from "@/lib/verification";
import type { Milestone, VerificationType } from "@/lib/types";

const VERIFICATION_TYPES = ["github_pr", "figma_approval", "manual_review"];

/**
 * GET /api/milestones?projectId=... — milestones for a project the user
 * belongs to (enforced by RLS via the helper functions in the schema).
 */
export async function GET(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: NOT_CONFIGURED_ERROR }, { status: 503 });
  }

  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId");
  if (!projectId) {
    return NextResponse.json(
      { error: "Missing ?projectId query parameter." },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("milestones")
    .select("*")
    .eq("project_id", projectId)
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ milestones: data as Milestone[] });
}

/** POST /api/milestones — add a milestone to a project the user belongs to. */
export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: NOT_CONFIGURED_ERROR }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const projectId = typeof body?.projectId === "string" ? body.projectId : "";
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const amount = Number(body?.amount);
  const verificationType = VERIFICATION_TYPES.includes(body?.verificationType)
    ? body.verificationType
    : "manual_review";

  if (!projectId) {
    return NextResponse.json({ error: "Missing projectId." }, { status: 400 });
  }
  if (title.length < 3) {
    return NextResponse.json(
      { error: "Title must be at least 3 characters." },
      { status: 400 }
    );
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json(
      { error: "Amount must be greater than 0." },
      { status: 400 }
    );
  }

  // Verification targets must be complete — same rules as the createMilestone
  // server action, so an unverifiable milestone can't be minted through REST.
  const type: VerificationType = verificationType as VerificationType;
  let githubRepoOwner =
    typeof body?.githubRepoOwner === "string"
      ? body.githubRepoOwner.trim() || null
      : null;
  let githubRepoName =
    typeof body?.githubRepoName === "string"
      ? body.githubRepoName.trim() || null
      : null;
  let githubPrNumber =
    typeof body?.githubPrNumber === "number" && Number.isInteger(body.githubPrNumber)
      ? body.githubPrNumber
      : typeof body?.githubPrNumber === "string" && body.githubPrNumber.trim()
        ? parseInt(body.githubPrNumber, 10) || null
        : null;
  let figmaFileKey =
    typeof body?.figmaFileKey === "string" ? body.figmaFileKey.trim() || null : null;

  if (type === "github_pr") {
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
    if (problem) {
      return NextResponse.json({ error: problem }, { status: 400 });
    }
    figmaFileKey = null;
  } else if (type === "figma_approval") {
    figmaFileKey = figmaFileKey ? parseFigmaFileKey(figmaFileKey) ?? figmaFileKey : null;
    const problem = validateFigmaTarget(figmaFileKey ?? "");
    if (problem) {
      return NextResponse.json({ error: problem }, { status: 400 });
    }
    githubRepoOwner = null;
    githubRepoName = null;
    githubPrNumber = null;
  } else {
    githubRepoOwner = null;
    githubRepoName = null;
    githubPrNumber = null;
    figmaFileKey = null;
  }

  const autoReleaseDeadline = new Date(
    Date.now() + 7 * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data, error } = await supabase
    .from("milestones")
    .insert({
      project_id: projectId,
      title,
      amount,
      verification_type: type,
      github_repo_owner: githubRepoOwner,
      github_repo_name: githubRepoName,
      github_pr_number: githubPrNumber,
      figma_file_key: figmaFileKey,
      auto_release_deadline: autoReleaseDeadline,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ milestone: data as Milestone }, { status: 201 });
}
