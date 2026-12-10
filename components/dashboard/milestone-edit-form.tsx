"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";

import { updateMilestone } from "@/app/actions/milestones";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Milestone, VerificationType } from "@/lib/types";
import {
  parseFigmaFileKey,
  parseGithubPrInput,
} from "@/lib/verification";
import { cn } from "@/lib/utils";

const FIELD =
  "focus-visible:ring-accent focus:ring-accent focus-visible:border-accent/60 focus:border-accent/60";

const VERIFICATION_OPTIONS: { value: VerificationType; label: string }[] = [
  { value: "manual_review", label: "Manual review" },
  { value: "github_pr", label: "GitHub PR" },
  { value: "figma_approval", label: "Figma approval" },
];

/**
 * "Edit" — the freelancer fixes an UNFUNDED milestone's terms in place.
 *
 * This closes the contract-generator trap: `github_pr_number` is often
 * written before the PR exists, and if the merged PR ends up with another
 * number, automated verification would silently never fire. Editing before
 * funding corrects the target without recreating the contract; once funds
 * land, the DB guard locks the terms and this button disappears.
 */
export function MilestoneEditForm({ milestone }: { milestone: Milestone }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState(milestone.title);
  const [amount, setAmount] = useState(String(milestone.amount));
  const [verificationType, setVerificationType] = useState<VerificationType>(
    milestone.verification_type
  );
  const [githubRepoOwner, setGithubRepoOwner] = useState(
    milestone.github_repo_owner ?? ""
  );
  const [githubRepoName, setGithubRepoName] = useState(
    milestone.github_repo_name ?? ""
  );
  const [githubPrNumber, setGithubPrNumber] = useState(
    milestone.github_pr_number ? String(milestone.github_pr_number) : ""
  );
  const [figmaFileKey, setFigmaFileKey] = useState(
    milestone.figma_file_key ?? ""
  );

  if (!open) {
    return (
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 px-2 text-xs text-muted-foreground hover:text-primary"
        onClick={() => setOpen(true)}
      >
        <Pencil aria-hidden /> Edit
      </Button>
    );
  }

  function handleSave() {
    setError(null);
    const parsedAmount = parseFloat(amount);
    if (title.trim().length < 3) {
      setError("Title must be at least 3 characters.");
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("Amount must be greater than 0.");
      return;
    }

    startTransition(async () => {
      const result = await updateMilestone(milestone.id, {
        title: title.trim(),
        amount: parsedAmount,
        verificationType,
        githubRepoOwner: githubRepoOwner.trim() || undefined,
        githubRepoName: githubRepoName.trim() || undefined,
        githubPrNumber: parseInt(githubPrNumber, 10) || undefined,
        figmaFileKey: figmaFileKey.trim() || undefined,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <div className="w-full space-y-3 rounded-md border border-primary/20 bg-background p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`edit-title-${milestone.id}`} className="text-xs">
            Title
          </Label>
          <Input
            id={`edit-title-${milestone.id}`}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            minLength={3}
            className={cn(FIELD, "h-8 text-sm")}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`edit-amount-${milestone.id}`} className="text-xs">
            Amount (₹)
          </Label>
          <Input
            id={`edit-amount-${milestone.id}`}
            type="number"
            min={1}
            step="500"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={cn(FIELD, "h-8 text-sm")}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Verified by</Label>
          <Select
            value={verificationType}
            onValueChange={(v) => setVerificationType(v as VerificationType)}
          >
            <SelectTrigger className={cn(FIELD, "h-8 text-sm")}>
              <SelectValue placeholder="Verification" />
            </SelectTrigger>
            <SelectContent>
              {VERIFICATION_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {verificationType === "github_pr" && (
          <>
            <div className="space-y-1.5">
              <Label
                htmlFor={`edit-owner-${milestone.id}`}
                className="text-xs"
              >
                Repository owner or PR URL
              </Label>
              <Input
                id={`edit-owner-${milestone.id}`}
                value={githubRepoOwner}
                onChange={(e) => setGithubRepoOwner(e.target.value)}
                onBlur={(e) => {
                  const parsed = parseGithubPrInput(e.target.value);
                  if (parsed?.owner) {
                    setGithubRepoOwner(parsed.owner);
                    if (parsed.repo) setGithubRepoName(parsed.repo);
                    if (parsed.number) setGithubPrNumber(String(parsed.number));
                  }
                }}
                placeholder="acme-corp or a full PR URL"
                className={cn(FIELD, "h-8 text-sm")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`edit-repo-${milestone.id}`} className="text-xs">
                Repository name
              </Label>
              <Input
                id={`edit-repo-${milestone.id}`}
                value={githubRepoName}
                onChange={(e) => setGithubRepoName(e.target.value)}
                placeholder="marketing-site"
                className={cn(FIELD, "h-8 text-sm")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`edit-pr-${milestone.id}`} className="text-xs">
                Pull request #
              </Label>
              <Input
                id={`edit-pr-${milestone.id}`}
                type="number"
                min={1}
                value={githubPrNumber}
                onChange={(e) => setGithubPrNumber(e.target.value)}
                placeholder="42"
                className={cn(FIELD, "h-8 text-sm")}
              />
            </div>
          </>
        )}

        {verificationType === "figma_approval" && (
          <div className="space-y-1.5">
            <Label htmlFor={`edit-figma-${milestone.id}`} className="text-xs">
              Figma file key or design URL
            </Label>
            <Input
              id={`edit-figma-${milestone.id}`}
              value={figmaFileKey}
              onChange={(e) => setFigmaFileKey(e.target.value)}
              onBlur={(e) => {
                const key = parseFigmaFileKey(e.target.value);
                if (key) setFigmaFileKey(key);
              }}
              placeholder="https://figma.com/file/…"
              className={cn(FIELD, "h-8 text-sm")}
            />
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="accent"
          disabled={isPending}
          className="h-8"
          onClick={handleSave}
        >
          {isPending ? "Saving…" : "Save changes"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={isPending}
          className="h-8"
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
        <p className="text-xs text-muted-foreground">
          Editable until the client funds this milestone.
        </p>
      </div>
    </div>
  );
}
