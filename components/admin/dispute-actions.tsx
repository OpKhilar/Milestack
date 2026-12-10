"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Banknote, Undo2 } from "lucide-react";

import { resolveDispute, type DisputeOutcome } from "@/app/actions/disputes";
import { Button } from "@/components/ui/button";

/**
 * Dispute resolution action bar.
 *
 * Styling per the button system contract:
 *  - "Release to Freelancer" — solid Primary #6C151E (Button default variant)
 *  - "Refund Client"         — solid Accent  #0F3D3A (Button accent variant)
 *
 * Both outcomes move money, so each asks for an explicit confirmation naming
 * the amount and consequence before the server action runs.
 */
export function DisputeActions({
  disputeId,
  milestoneTitle,
  amountLabel,
}: {
  disputeId: string;
  milestoneTitle: string;
  amountLabel: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [busy, setBusy] = useState<DisputeOutcome | null>(null);

  const run = (outcome: DisputeOutcome) => {
    const message =
      outcome === "release"
        ? `Release ${amountLabel} to the freelancer for "${milestoneTitle}"?\n\nThis executes the Razorpay Route transfer, marks the milestone released, and closes the dispute.`
        : `Refund ${amountLabel} back to the client for "${milestoneTitle}"?\n\nThis refunds the escrow payment, marks the milestone refunded, and closes the dispute.`;
    if (!window.confirm(message)) return;

    setBusy(outcome);
    startTransition(async () => {
      const result = await resolveDispute(disputeId, outcome);
      if (result.error) window.alert(result.error);
      setBusy(null);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        size="lg"
        variant="default"
        disabled={isPending}
        onClick={() => run("release")}
      >
        <Banknote aria-hidden />
        {busy === "release" ? "Releasing…" : "Release to Freelancer"}
      </Button>
      <Button
        size="lg"
        variant="accent"
        disabled={isPending}
        onClick={() => run("refund")}
      >
        <Undo2 aria-hidden />
        {busy === "refund" ? "Refunding…" : "Refund Client"}
      </Button>
      {isPending && (
        <span className="text-sm text-muted-foreground" role="status">
          Executing payout…
        </span>
      )}
    </div>
  );
}
