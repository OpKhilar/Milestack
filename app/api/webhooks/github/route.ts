import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";
import {
  SERVICE_ROLE_NOT_CONFIGURED_ERROR,
  isServiceRoleConfigured,
  isSupabaseConfigured,
  NOT_CONFIGURED_ERROR,
} from "@/lib/supabase/env";
import type { MilestoneStatus } from "@/lib/types";

export const runtime = "nodejs";

/**
 * POST /api/webhooks/github — automated delivery gate for GitHub PRs.
 *
 * Configure a repository webhook (or GitHub App) with:
 *   Payload URL:  https://YOUR_APP/api/webhooks/github
 *   Content type: application/json
 *   Secret:       same value as GITHUB_WEBHOOK_SECRET
 *   Events:       Pull requests
 *
 * When a PR targeting the milestone's repo merges, the matching funded
 * milestone flips to ready_for_review and starts its auto-release countdown —
 * the same transition the manual "Submit for review" button performs, but
 * driven by the merge itself. The client dashboard then shows the accent
 * notification banner.
 *
 * Signature: X-Hub-Signature-256 = `sha256=<HMAC(raw body, secret)>`,
 * compared in constant time. Unverified payloads are rejected with 401.
 */

const RELEASE_DEADLINE_DAYS = 7;

function verifySignature(rawBody: string, header: string | null): boolean {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret || !header) return false;
  const expected = `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(header, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

interface PullRequestEvent {
  action?: string;
  number?: number;
  pull_request?: {
    number?: number;
    merged?: boolean;
    base?: { repo?: { name?: string; owner?: { login?: string } } };
    head?: { repo?: { name?: string; owner?: { login?: string } } };
  };
  repository?: { name?: string; owner?: { login?: string } };
}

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
  if (!process.env.GITHUB_WEBHOOK_SECRET) {
    return NextResponse.json(
      {
        error:
          "GitHub webhooks are not configured. Set GITHUB_WEBHOOK_SECRET in .env.local (see .env.example).",
      },
      { status: 503 }
    );
  }

  // The signature covers the exact bytes GitHub sent — raw text, not JSON.
  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");
  if (!verifySignature(rawBody, signature)) {
    return NextResponse.json(
      { error: "Invalid webhook signature." },
      { status: 401 }
    );
  }

  const event = request.headers.get("x-github-event") ?? "unknown";

  // GitHub's connectivity ping.
  if (event === "ping") {
    return NextResponse.json({ ok: true, pong: true });
  }

  if (event !== "pull_request") {
    // Acknowledge everything else so GitHub doesn't hammer us with retries.
    return NextResponse.json({ ok: true, ignored: event });
  }

  let payload: PullRequestEvent;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Malformed JSON." }, { status: 400 });
  }

  const merged = payload.pull_request?.merged === true;
  const action = payload.action ?? "";
  if (action !== "closed" || !merged) {
    return NextResponse.json({
      ok: true,
      ignored: `pull_request ${action}${merged ? "" : " (not merged)"}`,
    });
  }

  // The PR's base repo + number identify the milestone's verification target.
  const repoName =
    payload.pull_request?.base?.repo?.name ?? payload.repository?.name ?? "";
  const owner =
    payload.pull_request?.base?.repo?.owner?.login ??
    payload.repository?.owner?.login ??
    "";
  const number =
    typeof payload.pull_request?.number === "number"
      ? payload.pull_request.number
      : null;

  if (!repoName || !owner || !number) {
    return NextResponse.json(
      { ok: true, ignored: "missing repo or PR number in payload" },
      { status: 200 }
    );
  }

  const supabase = createAdminClient();

  // Candidate milestones: same PR number + GitHub verification. Owner/name are
  // compared case-insensitively in JS (avoids ilike's `_` wildcard matching).
  const { data, error } = await supabase
    .from("milestones")
    .select("id, github_repo_owner, github_repo_name, status")
    .eq("verification_type", "github_pr")
    .eq("github_pr_number", number)
    .eq("status", "funded_in_escrow");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const matches = (data ?? []).filter(
    (m) =>
      (m.github_repo_owner ?? "").toLowerCase() === owner.toLowerCase() &&
      (m.github_repo_name ?? "").toLowerCase() === repoName.toLowerCase()
  );

  if (matches.length === 0) {
    return NextResponse.json({
      ok: true,
      matched: 0,
      note: "No funded milestone is waiting on this pull request.",
    });
  }

  const deadline = new Date(
    Date.now() + RELEASE_DEADLINE_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();

  // Status-guarded flip: only funded_in_escrow can move (idempotent if the
  // webhook is redelivered).
  const { data: updated, error: updateError } = await supabase
    .from("milestones")
    .update({
      status: "ready_for_review" satisfies MilestoneStatus,
      submitted_at: new Date().toISOString(),
      auto_release_deadline: deadline,
    })
    .in(
      "id",
      matches.map((m) => m.id)
    )
    .eq("status", "funded_in_escrow")
    .select("id");

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    matched: matches.length,
    updated: (updated ?? []).map((m) => m.id),
    autoReleaseDeadline: deadline,
  });
}
