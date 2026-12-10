import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

import { releaseAndPayout } from "@/lib/payouts";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  SERVICE_ROLE_NOT_CONFIGURED_ERROR,
  isServiceRoleConfigured,
  isSupabaseConfigured,
  NOT_CONFIGURED_ERROR,
} from "@/lib/supabase/env";

export const runtime = "nodejs";
/** Payout runs can take a few Route round-trips per milestone. */
export const maxDuration = 60;

/**
 * GET|POST /api/cron/auto-release — the countdown expiry job.
 *
 * Every milestone in ready_for_review carries an auto_release_deadline
 * (7 days manual, 5 days Figma-verified). When the client's countdown
 * expires, this job executes the Razorpay Route transfer and marks the
 * milestone released — the same executor the "Approve & Release Funds"
 * button uses, so both paths are idempotent (unique_tag + status guards).
 *
 * Schedule it with cron (Vercel Cron, GitHub Actions, pg_cron → HTTP, etc.):
 *   Authorization: Bearer $CRON_SECRET   (or ?secret= for simple pollers)
 *   Suggested cadence: hourly — overdue milestones still carry their
 *   original deadline, so a late run never changes what was promised.
 *
 * It SUPERSEDES the DB-only release_due_milestones() pg_cron job for
 * payout-enabled deployments (that function releases without paying).
 */
function checkSecret(url: URL, request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const header = request.headers.get("authorization") ?? "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
  const query = url.searchParams.get("secret") ?? "";
  const provided = bearer || query;
  if (!provided) return false;

  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(secret, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function run() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: NOT_CONFIGURED_ERROR }, { status: 503 });
  }
  if (!isServiceRoleConfigured()) {
    return NextResponse.json(
      { error: SERVICE_ROLE_NOT_CONFIGURED_ERROR },
      { status: 503 }
    );
  }

  const supabase = createAdminClient();
  const now = new Date().toISOString();

  const { data: overdue, error } = await supabase
    .from("milestones")
    .select("id, title, auto_release_deadline")
    .eq("status", "ready_for_review")
    .not("auto_release_deadline", "is", null)
    .lte("auto_release_deadline", now);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const results = await Promise.all(
    (overdue ?? []).map(async (m) => {
      const result = await releaseAndPayout(m.id);
      return {
        milestoneId: m.id,
        title: m.title,
        ok: result.ok,
        payout: result.payout ?? null,
        transferId: result.transferId ?? null,
        error: result.error ?? null,
      };
    })
  );

  const released = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;

  return NextResponse.json({
    ok: failed === 0,
    now,
    overdue: results.length,
    released,
    failed,
    results,
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  if (!process.env.CRON_SECRET) {
    return NextResponse.json(
      {
        error:
          "Auto-release cron is not configured. Set CRON_SECRET in .env.local (see .env.example).",
      },
      { status: 503 }
    );
  }
  if (!checkSecret(url, request)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  return run();
}

export async function POST(request: Request) {
  return GET(request);
}
