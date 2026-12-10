import { NextResponse } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  NOT_CONFIGURED_ERROR,
  SERVICE_ROLE_NOT_CONFIGURED_ERROR,
  isServiceRoleConfigured,
  isSupabaseConfigured,
} from "@/lib/supabase/env";
import type { MilestoneStatus } from "@/lib/types";

export const runtime = "nodejs";

/**
 * POST /api/verify/figma — automated design verification for milestones whose
 * `verification_type` is figma_approval.
 *
 * Checks the milestone's `figma_file_key` against the Figma REST API using
 * the server-held FIGMA_ACCESS_TOKEN (the file must be reachable by that
 * token), optionally confirming the exact `version` the freelancer submitted.
 * On success the milestone flips to ready_for_review and the **5-day**
 * auto-release timer starts (deliberately shorter than the 7-day manual
 * review window — design sign-off is expected to be quick).
 *
 * Auth: cookie session + RLS — only a member of the milestone's project can
 * trigger the check; all reads run under that session. The success flip is
 * written with the service role: the DB write guard reserves verified-work
 * transitions (github_pr / figma_approval) for trusted server paths, so a
 * member can never flip one by hand.
 */

const AUTO_RELEASE_DAYS = 5;
const FIGMA_API = "https://api.figma.com/v1";

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: NOT_CONFIGURED_ERROR }, { status: 503 });
  }
  if (!process.env.FIGMA_ACCESS_TOKEN) {
    return NextResponse.json(
      {
        error:
          "Figma verification is not configured. Set FIGMA_ACCESS_TOKEN in .env.local (see .env.example).",
      },
      { status: 503 }
    );
  }
  if (!isServiceRoleConfigured()) {
    return NextResponse.json(
      { error: SERVICE_ROLE_NOT_CONFIGURED_ERROR },
      { status: 503 }
    );
  }

  const body = await request.json().catch(() => null);
  const milestoneId = typeof body?.milestoneId === "string" ? body.milestoneId : "";
  const claimedVersion =
    typeof body?.version === "string" && body.version.trim()
      ? body.version.trim()
      : null;

  if (!milestoneId) {
    return NextResponse.json({ error: "Missing milestoneId." }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  // RLS scopes this to members of the milestone's project.
  const { data: milestone, error: loadError } = await supabase
    .from("milestones")
    .select("id, status, verification_type, figma_file_key")
    .eq("id", milestoneId)
    .maybeSingle();

  if (loadError) {
    return NextResponse.json({ error: loadError.message }, { status: 400 });
  }
  if (!milestone) {
    return NextResponse.json(
      { error: "Milestone not found or access denied." },
      { status: 404 }
    );
  }
  if (milestone.verification_type !== "figma_approval") {
    return NextResponse.json(
      { error: "This milestone is not verified through Figma." },
      { status: 400 }
    );
  }
  if (milestone.status !== "funded_in_escrow") {
    return NextResponse.json(
      { error: "Only a funded milestone can be verified for review." },
      { status: 409 }
    );
  }
  if (!milestone.figma_file_key) {
    return NextResponse.json(
      { error: "No Figma file key is set on this milestone." },
      { status: 400 }
    );
  }

  // --- Figma API check (server-held token, file key from the milestone) ---
  let figma: any;
  try {
    const res = await fetch(
      `${FIGMA_API}/files/${encodeURIComponent(milestone.figma_file_key)}?depth=1`,
      {
        headers: { "X-Figma-Token": process.env.FIGMA_ACCESS_TOKEN! },
        cache: "no-store",
      }
    );
    if (res.status === 404 || res.status === 403) {
      return NextResponse.json(
        {
          error:
            "Figma could not find that file with this token — check the file key and that the file is shared with the token's account.",
        },
        { status: 409 }
      );
    }
    if (!res.ok) {
      return NextResponse.json(
        { error: `Figma API error (HTTP ${res.status}). Try again shortly.` },
        { status: 502 }
      );
    }
    figma = await res.json();
  } catch (err) {
    console.error("[verify/figma] upstream error:", err);
    return NextResponse.json(
      { error: "Could not reach the Figma API. Try again shortly." },
      { status: 502 }
    );
  }

  const currentVersion = String(figma?.version ?? "");
  if (claimedVersion && currentVersion && claimedVersion !== currentVersion) {
    return NextResponse.json(
      {
        error: `The Figma file has advanced past the submitted version (submitted ${claimedVersion}, current ${currentVersion}).`,
        currentVersion,
      },
      { status: 409 }
    );
  }

  // --- Verified: start the 5-day auto-release timer (trusted service-role
  // write; the status guard still makes racing callers converge) ---
  const autoReleaseDeadline = new Date(
    Date.now() + AUTO_RELEASE_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();

  const admin = createAdminClient();
  const { data: updated, error: updateError } = await admin
    .from("milestones")
    .update({
      status: "ready_for_review" satisfies MilestoneStatus,
      submitted_at: new Date().toISOString(),
      auto_release_deadline: autoReleaseDeadline,
    })
    .eq("id", milestone.id)
    .eq("status", "funded_in_escrow")
    .select("status")
    .maybeSingle();

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 400 });
  }
  if (!updated) {
    return NextResponse.json(
      { error: "Milestone changed state concurrently — refresh and retry." },
      { status: 409 }
    );
  }

  return NextResponse.json({
    ok: true,
    status: "ready_for_review",
    autoReleaseDeadline,
    figmaVersion: currentVersion || null,
  });
}
