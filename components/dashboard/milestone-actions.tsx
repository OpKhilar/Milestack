"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

import {
  checkGithubPr,
  releaseMilestone,
  submitMilestoneForReview,
} from "@/app/actions/milestones";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Milestone row actions.
 *  - freelancer: submits a funded manual-review milestone for client review,
 *    or asks the server to check the PR state (fixes the silent webhook
 *    dead-end — a merged PR flips the milestone even without a webhook)
 *  - either member: verifies a Figma milestone via the API (5-day timer),
 *    or the client approves & releases escrow (Razorpay Route payout)
 *
 * "Approve & Release Funds" is the money button — solid Primary #6C151E.
 */
export function MilestoneActions({
  milestoneId,
  action,
  className,
}: {
  milestoneId: string;
  action: "submit" | "release" | "verify-figma" | "check-github";
  className?: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    startTransition(async () => {
      if (action === "verify-figma") {
        try {
          const res = await fetch("/api/verify/figma", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ milestoneId }),
          });
          const json = await res.json().catch(() => null);
          if (!res.ok) {
            window.alert(json?.error ?? "Figma verification failed.");
          }
        } catch {
          window.alert("Figma verification failed — check your connection.");
        }
        router.refresh();
        return;
      }

      if (action === "check-github") {
        const result = await checkGithubPr(milestoneId);
        if (result.error) {
          window.alert(result.error);
        } else if (result.data && !result.data.merged) {
          window.alert(
            `Pull request #${result.data.prNumber} is ${result.data.state}, not merged yet. The milestone submits for review automatically when it merges.`
          );
        }
        // Merged: silent success — the row flips to "Ready for review".
        router.refresh();
        return;
      }

      const result =
        action === "submit"
          ? await submitMilestoneForReview(milestoneId)
          : await releaseMilestone(milestoneId);
      if (result.error) {
        window.alert(result.error);
      }
      router.refresh();
    });
  }

  const label = isPending
    ? "Working…"
    : action === "submit"
      ? "Submit for review"
      : action === "verify-figma"
        ? "Verify in Figma"
        : action === "check-github"
          ? "Check PR"
          : "Approve & Release Funds";

  return (
    <Button
      type="button"
      size="sm"
      variant={
        action === "release"
          ? "default"
          : action === "submit" || action === "check-github"
            ? "outline"
            : "accent"
      }
      disabled={isPending}
      onClick={handleClick}
      className={cn(className)}
    >
      {label}
    </Button>
  );
}
