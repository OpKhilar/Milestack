import { MilestoneStatusBadge, ProjectStatusBadge } from "@/components/status-badges";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { Milestone, Project } from "@/lib/types";
import { cn, formatINR } from "@/lib/utils";
import { MilestoneActions } from "@/components/dashboard/milestone-actions";
import { DisputeForm } from "@/components/dashboard/dispute-form";
import { MilestoneEditForm } from "@/components/dashboard/milestone-edit-form";
import Link from "next/link";
import { ExternalLink, Link2 } from "lucide-react";

const VERIFICATION_LABEL: Record<string, string> = {
  github_pr: "GitHub PR",
  figma_approval: "Figma approval",
  manual_review: "Manual review",
};

function formatShortDate(value: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/**
 * The verification detail line under each milestone: what the release gate
 * actually is (PR link / Figma link / manual sign-off), its waiting-state,
 * and the auto-release countdown — so nobody has to guess why money is
 * sitting in escrow.
 */
function VerificationLine({ milestone }: { milestone: Milestone }) {
  const submitted = formatShortDate(milestone.submitted_at);

  if (milestone.status === "disputed") {
    return (
      <p className="text-xs text-primary">
        Dispute open — funds frozen pending admin review.
      </p>
    );
  }

  if (milestone.status === "ready_for_review") {
    const deadline = formatShortDate(milestone.auto_release_deadline);
    return (
      <p className="text-xs text-accent">
        {milestone.verification_type === "manual_review"
          ? "Awaiting client sign-off"
          : "Verified — awaiting client approval"}
        {submitted && ` · submitted ${submitted}`}
        {deadline && ` · auto-releases ${deadline}`}
      </p>
    );
  }

  if (milestone.status !== "funded_in_escrow") return null;

  if (milestone.verification_type === "github_pr") {
    const url =
      milestone.github_repo_owner &&
      milestone.github_repo_name &&
      milestone.github_pr_number
        ? `https://github.com/${milestone.github_repo_owner}/${milestone.github_repo_name}/pull/${milestone.github_pr_number}`
        : null;
    return (
      <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        <span>Waiting for PR merge — releases automatically once merged.</span>
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "inline-flex items-center gap-0.5 font-medium text-accent underline-offset-2 hover:underline"
            )}
          >
            #{milestone.github_pr_number} on GitHub
            <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        )}
      </p>
    );
  }

  if (milestone.verification_type === "figma_approval") {
    return (
      <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        <span>Releases after the Figma check passes.</span>
        {milestone.figma_file_key && (
          <a
            href={`https://www.figma.com/file/${milestone.figma_file_key}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-medium text-accent underline-offset-2 hover:underline"
          >
            Open Figma file
            <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        )}
      </p>
    );
  }

  return (
    <p className="text-xs text-muted-foreground">
      Releases on the client&apos;s sign-off (7-day auto-release window).
    </p>
  );
}

export function ProjectCard({
  project,
  perspective,
}: {
  project: Project;
  /** Which side's milestone buttons to show. */
  perspective: "freelancer" | "client";
}) {
  const milestones = (project.milestones ?? []) as Milestone[];
  const released = milestones.filter((m) => m.status === "released").length;
  const progress = milestones.length
    ? Math.round((released / milestones.length) * 100)
    : 0;

  return (
    <Card className="border-primary/10">
      <CardHeader className="flex-row items-start justify-between space-y-0 gap-4">
        <div className="space-y-1.5">
          <CardTitle>{project.title}</CardTitle>
          <CardDescription>
            {perspective === "freelancer"
              ? project.client_email
                ? `Client: ${project.client_email}`
                : "No client invited yet"
              : `Budget: ${formatINR(project.total_amount)}`}
          </CardDescription>
        </div>
        <ProjectStatusBadge status={project.status} />
      </CardHeader>

      <CardContent className="space-y-4">
        <div>
          <div className="mb-2 flex justify-between text-sm">
            <span className="text-muted-foreground">Released</span>
            <span className="font-semibold text-accent">{progress}%</span>
          </div>
          <Progress value={progress} aria-label={`${project.title} progress`} />
        </div>

        {milestones.length === 0 ? (
          <p className="text-sm text-muted-foreground">No milestones yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border">
            {milestones.map((m) => {
              const action =
                m.status === "ready_for_review"
                  ? perspective === "client"
                    ? ("release" as const)
                    : null
                  : m.status === "funded_in_escrow"
                    ? // Verified milestones flip through their automated check;
                      // manual_review is the only hand-submittable type.
                      m.verification_type === "github_pr"
                      ? ("check-github" as const)
                      : m.verification_type === "figma_approval"
                        ? ("verify-figma" as const)
                        : ("submit" as const)
                    : null;
              return (
                <li
                  key={m.id}
                  className="space-y-1.5 px-3 py-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{m.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatINR(m.amount)} ·{" "}
                        {VERIFICATION_LABEL[m.verification_type] ?? m.verification_type}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <MilestoneStatusBadge status={m.status} />
                      {action && (
                        <MilestoneActions milestoneId={m.id} action={action} />
                      )}
                    </div>
                  </div>
                  <VerificationLine milestone={m} />
                  {(m.status === "funded_in_escrow" ||
                    m.status === "ready_for_review") && (
                    <DisputeForm milestoneId={m.id} />
                  )}
                  {perspective === "freelancer" &&
                    m.status === "pending_deposit" && (
                      <MilestoneEditForm milestone={m} />
                    )}
                </li>
              );
            })}
          </ul>
        )}

        {/* Public agreement — the client funds pending milestones from here. */}
        <div className="border-t border-border pt-3">
          <Link
            href={`/contract/${project.id}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-accent underline-offset-4 transition-colors hover:underline"
          >
            <Link2 className="h-4 w-4" aria-hidden /> View shared contract
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
