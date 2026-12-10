import type { Milestone } from "@/lib/types";
import { formatINR } from "@/lib/utils";
import { BellRing } from "lucide-react";

/**
 * Prominent Accent #0F3D3A banner shown on the client dashboard while work
 * awaits review — fed by automated verification (GitHub PR merges, Figma
 * checks), manual submissions, and the countdown-expiry cron.
 *
 * Each row's countdown comes from the milestone's auto_release_deadline
 * (7 days manual, 5 days Figma-verified).
 */
export function ReadyForReviewBanner({
  milestones,
}: {
  milestones: Milestone[];
}) {
  const amount = milestones.reduce(
    (acc, m) => acc + Number(m.amount ?? 0),
    0
  );
  const deadlines = milestones
    .map((m) =>
      m.auto_release_deadline ? Date.parse(m.auto_release_deadline) : NaN
    )
    .filter((t) => !Number.isNaN(t));
  const earliest = deadlines.length ? new Date(Math.min(...deadlines)) : null;

  const count = milestones.length;
  const plural = count === 1 ? "" : "s";

  return (
    <section
      role="status"
      aria-live="polite"
      aria-label="Work ready for your review"
      className="flex flex-wrap items-center gap-4 rounded-lg border-2 border-accent bg-accent px-5 py-4 text-accent-foreground shadow-lg"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-foreground/15">
        <BellRing className="h-6 w-6" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-base font-semibold">
          <span
            className="inline-block h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-accent-foreground"
            aria-hidden
          />
          {count} deliverable{plural} awaiting your review
        </p>
        <p className="mt-0.5 text-sm text-accent-foreground/85">
          {formatINR(amount)} releases to the freelancer once you approve — or
          it auto-releases on{" "}
          {earliest
            ? earliest.toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })
            : "the deadline above"}
          .
        </p>
      </div>
    </section>
  );
}
