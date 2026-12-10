"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Scale } from "lucide-react";

import { raiseDispute } from "@/app/actions/disputes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/**
 * "Raise dispute" — either project member can freeze a funded milestone's
 * escrow from its dashboard row. The DB triggers enforce the rest (one open
 * case per milestone, fund-backed milestones only, milestone + project
 * freeze), so this form stays a plain session-authenticated insert.
 */
export function DisputeForm({
  milestoneId,
  className,
}: {
  milestoneId: string;
  className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (!open) {
    return (
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className={cn(
          "h-7 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive",
          className
        )}
        onClick={() => setOpen(true)}
      >
        <Scale aria-hidden /> Raise dispute
      </Button>
    );
  }

  return (
    <form
      className={cn(
        "w-full space-y-3 rounded-md border border-destructive/30 bg-destructive/5 p-3",
        className
      )}
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await raiseDispute({ milestoneId, reason, evidenceUrl });
          if (result.error) {
            setError(result.error);
            return;
          }
          setOpen(false);
          setReason("");
          setEvidenceUrl("");
          router.refresh();
        });
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor={`dispute-reason-${milestoneId}`} className="text-xs">
          What went wrong?
        </Label>
        <Textarea
          id={`dispute-reason-${milestoneId}`}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          placeholder="e.g. The merged PR does not include the agreed homepage redesign."
          className="bg-background text-sm"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`dispute-evidence-${milestoneId}`} className="text-xs">
          Evidence link (optional)
        </Label>
        <Input
          id={`dispute-evidence-${milestoneId}`}
          type="url"
          value={evidenceUrl}
          onChange={(e) => setEvidenceUrl(e.target.value)}
          placeholder="https://…"
          className="h-8 bg-background text-sm"
        />
      </div>
      {error && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          size="sm"
          variant="destructive"
          disabled={isPending}
          className="h-8"
        >
          {isPending ? "Opening…" : "Open dispute"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={isPending}
          className="h-8"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
        >
          Cancel
        </Button>
        <p className="text-xs text-muted-foreground">
          Freezes this milestone until an admin reviews the case.
        </p>
      </div>
    </form>
  );
}
