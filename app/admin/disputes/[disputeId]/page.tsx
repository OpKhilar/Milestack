import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, GitPullRequest, Scale, UserRound } from "lucide-react";

import { DisputeActions } from "@/components/admin/dispute-actions";
import {
  DiffViewer,
  DiffViewerEmpty,
  InspectionPanel,
} from "@/components/admin/diff-viewer";
import {
  FigmaPreviewCard,
  FigmaPreviewPlaceholder,
} from "@/components/admin/figma-preview-card";
import { DisputeStatusBadge, MilestoneStatusBadge, ProjectStatusBadge } from "@/components/status-badges";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { ADMIN_NOT_CONFIGURED_ERROR, isAdminConfigured, requireAdmin } from "@/lib/admin";
import { fetchPullRequestDiff, fetchPullRequestMeta, type DiffFile } from "@/lib/github";
import { fetchFigmaFileSummary, isFigmaConfigured, type FigmaFileSummary } from "@/lib/figma";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  NOT_CONFIGURED_ERROR,
  SERVICE_ROLE_NOT_CONFIGURED_ERROR,
  isServiceRoleConfigured,
  isSupabaseConfigured,
} from "@/lib/supabase/env";
import type { Dispute, Milestone, Profile, Project } from "@/lib/types";
import { cn, formatDate, formatINR } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Dispute resolution — MileStack Admin",
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VERIFICATION_LABEL: Record<Milestone["verification_type"], string> = {
  github_pr: "GitHub pull request",
  figma_approval: "Figma design approval",
  manual_review: "Manual review",
};

/**
 * /admin/disputes/[disputeId] — the operator's dispute desk.
 *
 * Reads run under the service role (an admin is never a project member, so
 * RLS would hide the rows); the layout's allowlist gate is what keeps this
 * private. Upstream evidence (GitHub diff, Figma render) is fetched
 * best-effort in parallel — a missing token or rate limit degrades to an
 * inline notice, never a broken page.
 */
export default async function DisputeResolutionPage({
  params,
}: {
  params: Promise<{ disputeId: string }>;
}) {
  const { disputeId } = await params;

  if (!UUID_RE.test(disputeId)) notFound();

  // Layout already gates, but Server Components re-check (defense in depth —
  // same contract as the dashboard).
  if (!isSupabaseConfigured() || !isAdminConfigured()) notFound();
  const gate = await requireAdmin();
  if (gate.unauthenticated) {
    redirect(`/auth/login?next=${encodeURIComponent(`/admin/disputes/${disputeId}`)}`);
  }
  if (gate.forbidden) notFound();
  if (!isServiceRoleConfigured()) {
    return (
      <main className="container py-14">
        <p className="max-w-2xl rounded-lg border border-destructive/50 bg-card p-6 text-sm text-destructive">
          {SERVICE_ROLE_NOT_CONFIGURED_ERROR || NOT_CONFIGURED_ERROR}
        </p>
      </main>
    );
  }

  const supabase = createAdminClient();

  const { data: disputeRow } = await supabase
    .from("disputes")
    .select("*")
    .eq("id", disputeId)
    .maybeSingle();
  if (!disputeRow) notFound();
  const dispute = disputeRow as Dispute;

  const { data: milestoneRow } = await supabase
    .from("milestones")
    .select("*")
    .eq("id", dispute.milestone_id)
    .maybeSingle();
  if (!milestoneRow) notFound();
  const milestone = milestoneRow as Milestone;

  const { data: projectRow } = await supabase
    .from("projects")
    .select("*")
    .eq("id", milestone.project_id)
    .maybeSingle();
  if (!projectRow) notFound();
  const project = projectRow as Project;

  const profileIds = Array.from(
    new Set(
      [dispute.raised_by_id, project.freelancer_id, project.client_id].filter(
        (id): id is string => Boolean(id)
      )
    )
  );
  const { data: profileRows } = await supabase
    .from("users")
    .select("id, email, full_name, role, github_username, upi_id, created_at")
    .in("id", profileIds);
  const profiles = new Map(
    ((profileRows ?? []) as Profile[]).map((p) => [p.id, p])
  );

  const escrowPromise = supabase
    .from("escrow_transactions")
    .select("id, status, amount, razorpay_payment_id, razorpay_transfer_id, razorpay_refund_id")
    .eq("milestone_id", milestone.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  // --- Upstream evidence: GitHub diff + Figma preview, best-effort --------
  // Narrow the nullable milestone fields once so every consumer below
  // (including the Promise.all callbacks) sees clean non-null types.
  const gh =
    milestone.verification_type === "github_pr" &&
    milestone.github_repo_owner &&
    milestone.github_repo_name &&
    milestone.github_pr_number
      ? {
          owner: milestone.github_repo_owner,
          repo: milestone.github_repo_name,
          number: milestone.github_pr_number,
        }
      : null;
  const figmaKey =
    milestone.verification_type === "figma_approval" && milestone.figma_file_key
      ? milestone.figma_file_key
      : null;
  const wantsGithub = gh !== null;
  const wantsFigma = figmaKey !== null;

  const [diffResult, prMeta, figmaSummary, escrowResult] = await Promise.all([
    gh
      ? fetchPullRequestDiff(gh).then(
          (files): { files: DiffFile[] | null; error: string | null } => ({
            files,
            error: null,
          })
        )
      : Promise.resolve({ files: null, error: null }),
    gh ? fetchPullRequestMeta(gh) : Promise.resolve(null),
    figmaKey
      ? fetchFigmaFileSummary(figmaKey).then(
          (summary): { summary: FigmaFileSummary | null; error: string | null } => ({
            summary,
            error: null,
          })
        )
      : Promise.resolve({ summary: null, error: null }),
    escrowPromise,
  ]).catch((err) => {
    console.error("[admin/disputes] evidence fetch failed:", err);
    return [
      { files: null, error: "Could not load the GitHub diff." },
      null,
      { summary: null, error: "Could not load the Figma preview." },
      { data: null },
    ] as const;
  });

  const escrow = escrowResult.data;
  const prUrl =
    prMeta?.url ??
    (gh
      ? `https://github.com/${gh.owner}/${gh.repo}/pull/${gh.number}`
      : null);

  const raisedBy = profiles.get(dispute.raised_by_id);
  const freelancer = profiles.get(project.freelancer_id);
  const client = project.client_id ? profiles.get(project.client_id) : undefined;
  const isOpen = dispute.status === "open";

  return (
    <main className="container space-y-8 py-8">
      {/* ------------------------------------------------ header + tags -- */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-primary"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden /> Back
          </Link>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">Dispute resolution</h1>
          <p className="mt-1 text-foreground/70">
            {milestone.title} · {project.title}
          </p>
        </div>

        {/* Disputed status tags — contrast variants of Primary #6C151E
            (solid) and Accent #0F3D3A (solid + outline). */}
        <div className="flex flex-wrap items-center gap-2">
          <DisputeStatusBadge status={dispute.status} />
          <MilestoneStatusBadge status={milestone.status} />
          <ProjectStatusBadge status={project.status} />
        </div>
      </div>

      {/* --------------------------------------------------- case file --- */}
      <Card className="border-primary/15">
        <CardContent className="space-y-4 py-5">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <Scale className="h-4 w-4 text-primary" aria-hidden />
              Opened {formatDate(dispute.created_at)} by{" "}
              <span className="font-medium text-foreground">
                {raisedBy?.full_name || raisedBy?.email || "unknown user"}
              </span>
            </span>
            <span className="flex items-center gap-1.5 text-muted-foreground">
              Amount in dispute:{" "}
              <span className="font-semibold text-primary">
                {formatINR(Number(milestone.amount))}
              </span>
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              dispute {dispute.id.slice(0, 8)}
            </span>
          </div>

          <blockquote className="rounded-md border-l-4 border-primary bg-background/60 px-4 py-3 text-sm leading-relaxed text-foreground/90">
            {dispute.reason}
          </blockquote>

          {dispute.evidence_url && (
            <a
              href={dispute.evidence_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-2 hover:underline"
            >
              Evidence submitted by {raisedBy?.full_name || "the raiser"} ↗
            </a>
          )}

          {isOpen ? (
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border/70 pt-4">
              <p className="max-w-xl text-sm text-muted-foreground">
                Resolve below: releasing pays the freelancer from escrow
                (Razorpay Route transfer); refunding returns the client&apos;s
                payment. Both close the dispute and unfreeze the project.
              </p>
              <DisputeActions
                disputeId={dispute.id}
                milestoneTitle={milestone.title}
                amountLabel={formatINR(Number(milestone.amount))}
              />
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3 border-t border-border/70 pt-4">
              <Badge variant={dispute.status === "resolved_freelancer" ? "default" : "accent"}>
                {dispute.status === "resolved_freelancer"
                  ? "Released to freelancer"
                  : "Refunded to client"}
              </Badge>
              <p className="text-sm text-muted-foreground">
                This dispute was resolved — funds moved and the project is no
                longer frozen.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ---------------------------------- inspection: side-by-side ------ */}
      <section
        aria-label="Evidence inspection"
        className="grid items-start gap-6 xl:grid-cols-3"
      >
        {/* Left: commit diffs (spans two columns) */}
        <InspectionPanel
          className="xl:col-span-2"
          title="Commit diffs"
          description={
            wantsGithub
              ? `Pull request #${milestone.github_pr_number} in ${milestone.github_repo_owner}/${milestone.github_repo_name}${
                  prMeta ? ` — ${prMeta.title}` : ""
                }`
              : "No pull request attached to this milestone."
          }
        >
          {prMeta && (
            <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
              <Badge variant={prMeta.merged ? "accent" : "secondary"} className="text-[10px]">
                {prMeta.merged ? "Merged" : `State: ${prMeta.state}`}
              </Badge>
              <span className="text-muted-foreground">
                {prMeta.changedFiles} files · +{prMeta.additions} −{prMeta.deletions}
                {prMeta.author && <> · by @{prMeta.author}</>}
              </span>
            </div>
          )}

          {diffResult.error ? (
            <p className="rounded-md border border-dashed border-border bg-background/40 px-3 py-2 text-sm text-muted-foreground">
              {diffResult.error}
            </p>
          ) : diffResult.files && diffResult.files.length > 0 ? (
            <DiffViewer files={diffResult.files} prUrl={prUrl} />
          ) : wantsGithub ? (
            <DiffViewerEmpty
              reason="No inline diff available for this pull request."
              prUrl={prUrl}
            />
          ) : (
            <DiffViewerEmpty
              reason={`This milestone is verified by ${
                VERIFICATION_LABEL[milestone.verification_type]
                    .toLowerCase()
              } — there is no commit diff to inspect.`}
            />
          )}
        </InspectionPanel>

        {/* Right rail: Figma preview + scope requirements */}
        <div className="space-y-6">
          {wantsFigma && figmaKey ? (
            <FigmaPreviewCard
              fileKey={figmaKey}
              summary={figmaSummary.summary}
              error={
                figmaSummary.error ??
                (!isFigmaConfigured()
                  ? "Figma preview unavailable — set FIGMA_ACCESS_TOKEN."
                  : null)
              }
            />
          ) : (
            <FigmaPreviewPlaceholder note="No Figma file attached to this milestone." />
          )}

          <InspectionPanel
            title="Milestone scope"
            description="The requirements this deliverable was judged against."
          >
            <dl className="space-y-3 text-sm">
              <ScopeRow label="Deliverable">
                <span className="font-medium text-foreground">{milestone.title}</span>
              </ScopeRow>
              <ScopeRow label="Amount">
                <span className="font-semibold text-primary">
                  {formatINR(Number(milestone.amount))}
                </span>
              </ScopeRow>
              <ScopeRow label="Verification">
                <span className="text-foreground/85">
                  {VERIFICATION_LABEL[milestone.verification_type]}
                </span>
              </ScopeRow>
              {wantsGithub && (
                <ScopeRow label="Target PR">
                  <a
                    href={prUrl ?? "#"}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-primary underline-offset-2 hover:underline"
                  >
                    <GitPullRequest className="h-3.5 w-3.5" aria-hidden />                    {milestone.github_repo_owner}/{milestone.github_repo_name}#
                    {milestone.github_pr_number}
                  </a>
                </ScopeRow>
              )}
              {wantsFigma && figmaKey && (
                <ScopeRow label="Target file">
                  <a
                    href={`https://www.figma.com/file/${encodeURIComponent(figmaKey)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-primary underline-offset-2 hover:underline"
                  >
                    {milestone.figma_file_key}
                  </a>
                </ScopeRow>
              )}
              <ScopeRow label="Submitted">
                <span className="text-foreground/85">
                  {formatDate(milestone.submitted_at)}
                </span>
              </ScopeRow>
              <ScopeRow label="Auto-release">
                <span className="text-foreground/85">
                  {milestone.auto_release_deadline
                    ? `${formatDate(milestone.auto_release_deadline)} (frozen while disputed)`
                    : "—"}
                </span>
              </ScopeRow>
              {project.description && (
                <ScopeRow label="Project scope">
                  <span className="text-foreground/85">{project.description}</span>
                </ScopeRow>
              )}
            </dl>

            <div className="mt-4 grid gap-2 border-t border-border/70 pt-4 text-xs">
              <PartyRow role="Freelancer" profile={freelancer} />
              <PartyRow role="Client" profile={client} />
            </div>

            {escrow && (
              <div className="mt-4 rounded-md border border-border bg-background/50 px-3 py-2 text-xs text-muted-foreground">
                Escrow: <span className="font-medium text-foreground">{escrow.status}</span>
                {" · "}
                {formatINR(Number(escrow.amount))}
                {escrow.razorpay_payment_id && <> · payment {escrow.razorpay_payment_id}</>}
                {escrow.razorpay_transfer_id && (
                  <> · transfer {escrow.razorpay_transfer_id}</>
                )}
                {escrow.razorpay_refund_id && <> · refund {escrow.razorpay_refund_id}</>}
              </div>
            )}
          </InspectionPanel>
        </div>
      </section>
    </main>
  );
}

function ScopeRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words">{children}</dd>
    </div>
  );
}

function PartyRow({ role, profile }: { role: string; profile?: Profile }) {
  return (
    <div className="flex items-start gap-2">
      <UserRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
      <span className="text-muted-foreground">
        {role}:{" "}
        <span className={cn("font-medium text-foreground")}>
          {profile?.full_name || profile?.email || "—"}
        </span>
      </span>
    </div>
  );
}
