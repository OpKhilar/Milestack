import { CheckCircle2, ExternalLink, FileSignature, Lock, ShieldCheck, Wallet, Zap } from "lucide-react";

import { CopyLinkButton } from "@/components/contract/copy-link-button";
import { FundButton } from "@/components/contract/fund-button";
import { MilestoneStatusBadge, ProjectStatusBadge } from "@/components/status-badges";
import type { Milestone, Project, VerificationType } from "@/lib/types";
import { formatINR } from "@/lib/utils";

/**
 * The shared client agreement (/contract/[projectId]).
 *
 * Design contract:
 *  - page backdrop: Background #F5DABF (inherited from the global body)
 *  - contract headers: Primary #6C151E (the document header band + section titles)
 *  - "Fund Milestone in Escrow" CTA: Accent #0F3D3A with smooth hover transitions
 */

const VERIFICATION_LABEL: Record<VerificationType, string> = {
  github_pr: "GitHub PR",
  figma_approval: "Figma approval",
  manual_review: "Manual review",
};

/**
 * Latest escrow transaction for a milestone — shown on the shared contract
 * as the anonymous payer's receipt (no account required to find it again).
 */
export interface MilestonePaymentReceipt {
  paymentId: string | null;
  orderId: string;
  amount: number;
  status: "locked" | "released" | "refunded";
  paidAt: string;
}

function formatDate(value: string | null) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * The milestone's verification detail: which gate releases the money (PR
 * merge, Figma check, or client sign-off), its current waiting-state, and a
 * link to the evidence — visible to the anonymous payer on the shared
 * contract page, not just signed-in dashboards.
 */
function MilestoneVerificationNote({ milestone }: { milestone: Milestone }) {
  const prUrl =
    milestone.verification_type === "github_pr" &&
    milestone.github_repo_owner &&
    milestone.github_repo_name &&
    milestone.github_pr_number
      ? `https://github.com/${milestone.github_repo_owner}/${milestone.github_repo_name}/pull/${milestone.github_pr_number}`
      : null;

  if (prUrl) {
    const merged =
      milestone.status === "ready_for_review" || milestone.status === "released";
    return (
      <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        <span>
          {merged
            ? "PR merged — awaiting client approval."
            : "Waiting for the pull request to merge — releases automatically once merged."}
        </span>
        <a
          href={prUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-0.5 font-medium text-accent underline-offset-2 hover:underline"
        >
          PR #{milestone.github_pr_number} on GitHub
          <ExternalLink className="h-3 w-3" aria-hidden />
        </a>
      </p>
    );
  }

  if (milestone.verification_type === "figma_approval") {
    return (
      <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        <span>
          {milestone.status === "ready_for_review" || milestone.status === "released"
            ? "Figma check passed — awaiting client approval."
            : "Releases once the automated Figma check passes."}
        </span>
        {milestone.figma_file_key && (
          <a
            href={`https://www.figma.com/file/${milestone.figma_file_key}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-medium text-accent underline-offset-2 hover:underline"
          >
            Open design
            <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        )}
      </p>
    );
  }

  return (
    <p className="mt-1 text-xs text-muted-foreground">
      {milestone.status === "ready_for_review" || milestone.status === "released"
        ? "Submitted for review — awaiting client sign-off."
        : "Releases on the client's sign-off (7-day auto-release window)."}
    </p>
  );
}

const TERMS = [
  {
    icon: Lock,
    title: "Funds lock on deposit",
    text: "Each deposit sits in escrow — the freelancer never sees your money up front.",
  },
  {
    icon: ShieldCheck,
    title: "Work is verified",
    text: "A merged PR, an approved Figma file, or your manual sign-off releases it.",
  },
  {
    icon: Zap,
    title: "Auto-release window",
    text: "Unreviewed work auto-releases 7 days after submission — no chasing.",
  },
  {
    icon: Wallet,
    title: "No platform fee",
    text: "The deposit is the full milestone amount and the payout equals it — MileStack takes no cut (standard Razorpay charges may apply).",
  },
];

export function ContractView({
  project,
  freelancer,
  escrowByMilestone = {},
}: {
  project: Project;
  freelancer: { full_name: string | null; email: string } | null;
  escrowByMilestone?: Record<string, MilestonePaymentReceipt>;
}) {
  const milestones = ((project.milestones ?? []) as Milestone[])
    .slice()
    .sort((a, b) => a.created_at.localeCompare(b.created_at));

  const fundedTotal = milestones
    .filter((m) => m.status !== "pending_deposit" && m.status !== "disputed")
    .reduce((acc, m) => acc + Number(m.amount), 0);
  const total = Number(project.total_amount);

  return (
    <main className="min-h-screen bg-background py-10">
      <div className="mx-auto w-full max-w-4xl px-4">
        {/* Contract document */}
        <article className="overflow-hidden rounded-xl border border-primary/15 bg-card shadow-lg">
          {/* Document header — Primary #6C151E */}
          <header className="bg-primary px-6 py-7 text-primary-foreground sm:px-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary-foreground/60">
                  MileStack · Service agreement
                </p>
                <h1 className="mt-2 text-2xl font-bold tracking-tight text-primary-foreground sm:text-3xl">
                  {project.title}
                </h1>
                <p className="mt-2 text-sm text-primary-foreground/75">
                  Contract {project.id.slice(0, 8).toUpperCase()}
                  {formatDate(project.created_at) &&
                    ` · created ${formatDate(project.created_at)}`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <ProjectStatusBadge status={project.status} />
                <CopyLinkButton />
              </div>
            </div>
          </header>

          {/* Parties */}
          <section className="grid gap-px border-b border-border bg-border sm:grid-cols-3">
            <div className="bg-card px-6 py-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Freelancer
              </p>
              <p className="mt-1 truncate font-medium text-primary">
                {freelancer?.full_name || freelancer?.email || "—"}
              </p>
            </div>
            <div className="bg-card px-6 py-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Client
              </p>
              <p className="mt-1 truncate font-medium">
                {project.client_email || (
                  <span className="text-muted-foreground">
                    Invited via this link
                  </span>
                )}
              </p>
            </div>
            <div className="bg-card px-6 py-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Contract value
              </p>
              <p className="mt-1 font-semibold text-accent">{formatINR(total)}</p>
            </div>
          </section>

          {/* Scope */}
          <section className="border-b border-border px-6 py-6 sm:px-8">
            <h2 className="text-lg font-semibold">Scope</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-foreground/75">
              {project.description?.trim() ||
                "The freelancer and client agree to the milestones below. Each milestone is funded into escrow by the client and released to the freelancer upon verification."}
            </p>
          </section>

          {/* Escrow progress */}
          <section className="border-b border-border bg-accent/5 px-6 py-5 sm:px-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-medium text-accent">
                {formatINR(fundedTotal)} secured in escrow
              </p>
              <p className="text-sm text-muted-foreground">
                {milestones.length} milestone
                {milestones.length === 1 ? "" : "s"} · {formatINR(total)} total
              </p>
            </div>
          </section>

          {/* Milestones + funding CTAs */}
          <section className="px-6 py-6 sm:px-8">
            <h2 className="text-lg font-semibold">Milestones</h2>
            <ul className="mt-4 space-y-4">
              {milestones.map((m, i) => {
                const deadline =
                  m.status === "ready_for_review"
                    ? formatDate(m.auto_release_deadline)
                    : null;
                const receipt = escrowByMilestone[m.id];
                return (
                  <li
                    key={m.id}
                    className="rounded-lg border border-border bg-background/50 p-4 transition-colors sm:p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                      <div className="flex min-w-0 gap-3">
                        <span
                          className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-accent-foreground"
                          aria-hidden
                        >
                          {i + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="font-medium leading-snug">{m.title}</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {VERIFICATION_LABEL[m.verification_type] ??
                              m.verification_type}
                            {" · funded on delivery of this milestone"}
                          </p>
                          <MilestoneVerificationNote milestone={m} />
                          {receipt && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              Paid {formatDate(receipt.paidAt)} ·{" "}
                              {formatINR(receipt.amount)} · payment ID{" "}
                              <code className="rounded bg-accent/10 px-1 font-mono text-[11px]">
                                {receipt.paymentId ?? receipt.orderId}
                              </code>
                              {receipt.status === "refunded"
                                ? " · refunded to the client"
                                : receipt.status === "released"
                                  ? " · released to the freelancer"
                                  : " · locked in escrow"}
                            </p>
                          )}
                          {deadline && (
                            <p className="mt-1 text-xs text-accent">
                              Submitted
                              {m.submitted_at
                                ? ` ${formatDate(m.submitted_at) ?? ""}` : ""} —
                              auto-releases on {deadline} if not reviewed.
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-2">
                        <span className="text-base font-semibold text-accent">
                          {formatINR(Number(m.amount))}
                        </span>
                        <MilestoneStatusBadge status={m.status} />
                      </div>
                    </div>

                    {m.status === "pending_deposit" && (
                      <div className="mt-4 border-t border-dashed border-border pt-4">
                        <FundButton
                          projectId={project.id}
                          milestoneId={m.id}
                          milestoneTitle={m.title}
                          amount={Number(m.amount)}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Terms strip */}
          <section className="border-t border-border bg-card px-6 py-6 sm:px-8">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <FileSignature className="h-4 w-4 text-accent" aria-hidden />
              How this escrow works
            </h2>
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {TERMS.map((t) => (
                <li key={t.title} className="flex gap-3">
                  <t.icon
                    className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                    aria-hidden
                  />
                  <div>
                    <p className="text-sm font-medium">{t.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                      {t.text}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </article>

        {/* Trust footer under the document */}
        <p className="mt-6 flex items-center justify-center gap-2 text-center text-xs text-muted-foreground">
          <CheckCircle2 className="h-3.5 w-3.5 text-accent" aria-hidden />
          Payments by Razorpay · funds held per milestone until verified or
          auto-released
        </p>
      </div>
    </main>
  );
}
