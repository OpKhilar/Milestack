"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileSignature,
  Link2,
  Plus,
  Trash2,
} from "lucide-react";

import {
  generateContract,
  type ContractMilestoneInput,
} from "@/app/actions/projects";
import { StepIndicators, type StepDef } from "@/components/projects/step-indicators";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { VerificationType } from "@/lib/types";
import {
  parseFigmaFileKey,
  parseGithubPrInput,
  validateFigmaTarget,
  validateGithubTarget,
} from "@/lib/verification";
import { cn, formatINR } from "@/lib/utils";

/**
 * Project/Contract Generator — a 3-step wizard:
 *   1. Project details (scope, client, total budget)
 *   2. Milestones (the escrow splits, with verification rules)
 *   3. Review & generate → creates the contract and hands back its
 *      shareable client link (/contract/[projectId]).
 *
 * Design contract: step indicators and focused inputs use Accent #0F3D3A
 * rings; everything else inherits the global brand palette.
 */

const STEPS: StepDef[] = [
  { title: "Project", subtitle: "Scope & budget" },
  { title: "Milestones", subtitle: "Split the escrow" },
  { title: "Review", subtitle: "Generate contract" },
];

const VERIFICATION_OPTIONS: { value: VerificationType; label: string }[] = [
  { value: "github_pr", label: "GitHub PR" },
  { value: "figma_approval", label: "Figma approval" },
  { value: "manual_review", label: "Manual review" },
];

const VERIFICATION_HINT: Record<VerificationType, string> = {
  github_pr: "Releases when the named pull request merges — owner, repo and PR # are all required.",
  figma_approval: "Releases when the named Figma file passes the automated check.",
  manual_review: "Releases on the client's sign-off (7-day auto-release window).",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Accent #0F3D3A focus ring for every active input on this form. */
const FIELD =
  "focus-visible:ring-accent focus:ring-accent focus-visible:border-accent/60 focus:border-accent/60";

interface MilestoneDraft {
  key: string;
  title: string;
  amount: string;
  verificationType: VerificationType;
  githubRepoOwner: string;
  githubRepoName: string;
  githubPrNumber: string;
  figmaFileKey: string;
}

function emptyMilestone(): MilestoneDraft {
  return {
    key: Math.random().toString(36).slice(2, 10),
    title: "",
    amount: "",
    verificationType: "manual_review",
    githubRepoOwner: "",
    githubRepoName: "",
    githubPrNumber: "",
    figmaFileKey: "",
  };
}

function toInput(m: MilestoneDraft): ContractMilestoneInput {
  const prNumber = parseInt(m.githubPrNumber, 10);
  return {
    title: m.title.trim(),
    amount: parseFloat(m.amount),
    verificationType: m.verificationType,
    githubRepoOwner: m.githubRepoOwner.trim() || undefined,
    githubRepoName: m.githubRepoName.trim() || undefined,
    githubPrNumber: Number.isFinite(prNumber) && prNumber > 0 ? prNumber : undefined,
    figmaFileKey: m.figmaFileKey.trim() || undefined,
    autoReleaseDays: 7,
  };
}

/**
 * If someone pastes a full GitHub PR URL (or an "owner/repo#12" shorthand)
 * into the owner field, split it across owner/repo/PR # instead of silently
 * storing a URL that could never match the webhook.
 */
function splitGithubPaste(m: MilestoneDraft): MilestoneDraft {
  const parsed = parseGithubPrInput(m.githubRepoOwner);
  if (!parsed?.owner) return m;
  return {
    ...m,
    githubRepoOwner: parsed.owner,
    githubRepoName: parsed.repo ?? m.githubRepoName,
    githubPrNumber: parsed.number ? String(parsed.number) : m.githubPrNumber,
  };
}

export function ContractGenerator() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [totalAmount, setTotalAmount] = useState("");

  const [milestones, setMilestones] = useState<MilestoneDraft[]>([
    emptyMilestone(),
  ]);

  const total = parseFloat(totalAmount) || 0;
  const budgeted = milestones.reduce(
    (acc, m) => acc + (parseFloat(m.amount) || 0),
    0
  );
  const remaining = total - budgeted;
  const overBudget = total > 0 && budgeted > total + 1e-9;
  const budgetPct =
    total > 0 ? Math.min(100, Math.round((budgeted / total) * 100)) : 0;

  function patchMilestone(key: string, patch: Partial<MilestoneDraft>) {
    setMilestones((list) =>
      list.map((m) => (m.key === key ? { ...m, ...patch } : m))
    );
  }

  function validateProjectStep(): string | null {
    if (title.trim().length < 3) return "Give the project a title of at least 3 characters.";
    if (!Number.isFinite(total) || total <= 0)
      return "Total budget must be greater than 0.";
    if (clientEmail.trim() && !EMAIL_RE.test(clientEmail.trim()))
      return "Enter a valid client email, or leave it blank.";
    return null;
  }

  function untitledLabel(m: MilestoneDraft): string {
    return `milestone ${milestones.indexOf(m) + 1}`;
  }

  function validateMilestonesStep(): string | null {
    if (milestones.length === 0) return "Add at least one milestone.";
    for (const raw of milestones) {
      const m = splitGithubPaste(raw);
      if (m.title.trim().length < 3)
        return "Every milestone needs a title of at least 3 characters.";
      const amount = parseFloat(m.amount);
      if (!Number.isFinite(amount) || amount <= 0)
        return `Milestone "${m.title.trim()}" needs an amount greater than 0.`;
      if (m.verificationType === "github_pr") {
        const prNumber = parseInt(m.githubPrNumber, 10);
        const problem = validateGithubTarget({
          owner: m.githubRepoOwner,
          repo: m.githubRepoName,
          prNumber: Number.isFinite(prNumber) && prNumber > 0 ? prNumber : undefined,
        });
        if (problem) return `Milestone "${m.title.trim() || untitledLabel(m)}": ${problem}`;
      }
      if (m.verificationType === "figma_approval") {
        const problem = validateFigmaTarget(m.figmaFileKey);
        if (problem) return `Milestone "${m.title.trim() || untitledLabel(m)}": ${problem}`;
      }
    }
    if (overBudget)
      return `Milestones add up to ${formatINR(budgeted)}, over the ${formatINR(total)} budget.`;
    return null;
  }

  function handleNext() {
    setError(null);
    const problem = step === 0 ? validateProjectStep() : validateMilestonesStep();
    if (problem) {
      setError(problem);
      return;
    }
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleBack() {
    setError(null);
    setStep((s) => Math.max(s - 1, 0));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleGenerate() {
    setError(null);
    // Re-validate everything right before the write — the user can jump back.
    const projectProblem = validateProjectStep();
    if (projectProblem) {
      setError(projectProblem);
      setStep(0);
      return;
    }
    const milestoneProblem = validateMilestonesStep();
    if (milestoneProblem) {
      setError(milestoneProblem);
      setStep(1);
      return;
    }

    startTransition(async () => {
      const result = await generateContract({
        title: title.trim(),
        description: description.trim(),
        clientEmail: clientEmail.trim(),
        totalAmount: total,
        // Apply pasted-URL splitting before serializing.
        milestones: milestones.map((m) => toInput(splitGithubPaste(m))),
      });

      if (result.error || !result.data) {
        setError(result.error ?? "Could not create the contract.");
        return;
      }
      router.push(`/contract/${result.data.id}`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <StepIndicators steps={STEPS} current={step} />

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Check the highlighted details</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {step === 0 && (
        <Card className="border-primary/15 animate-fade-in">
          <CardHeader>
            <CardTitle>Project details</CardTitle>
            <CardDescription>
              These become the contract header your client reviews before
              funding.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="cg-title">Project title</Label>
              <Input
                id="cg-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Marketing site rebuild"
                minLength={3}
                required
                className={FIELD}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="cg-client">Client email (for the invite)</Label>
              <Input
                id="cg-client"
                type="email"
                value={clientEmail}
                onChange={(e) => setClientEmail(e.target.value)}
                placeholder="client@company.com"
                className={FIELD}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="cg-budget">Total budget (₹)</Label>
              <Input
                id="cg-budget"
                type="number"
                min={1}
                step="1000"
                value={totalAmount}
                onChange={(e) => setTotalAmount(e.target.value)}
                placeholder="80000"
                required
                className={FIELD}
              />
            </div>

            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="cg-description">Scope & deliverables</Label>
              <Textarea
                id="cg-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Scope, deliverables, and acceptance criteria your client will sign off on…"
                rows={4}
                className={FIELD}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {step === 1 && (
        <div className="space-y-4 animate-fade-in">
          {/* Live budget meter — accent fill per the design system */}
          <Card className="border-accent/20 bg-card">
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-muted-foreground">
                  Budgeted so far
                </span>
                <span
                  className={cn(
                    "font-semibold",
                    overBudget ? "text-destructive" : "text-accent"
                  )}
                >
                  {formatINR(budgeted)}{" "}
                  <span className="font-normal text-muted-foreground">
                    of {formatINR(total)}
                  </span>
                </span>
              </div>
              <Progress
                value={budgetPct}
                aria-label="Portion of the budget allocated to milestones"
              />
              <p
                className={cn(
                  "text-xs",
                  overBudget ? "text-destructive" : "text-muted-foreground"
                )}
              >
                {overBudget
                  ? `Over budget by ${formatINR(Math.abs(remaining))} — trim a milestone.`
                  : `${formatINR(remaining)} still unallocated.`}
              </p>
            </CardContent>
          </Card>

          {milestones.map((m, i) => (
            <Card key={m.key} className="border-primary/15 animate-fade-in">
              <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
                <div>
                  <CardTitle className="text-base">
                    Milestone {i + 1}
                  </CardTitle>
                  <CardDescription>
                    {VERIFICATION_HINT[m.verificationType]}
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove milestone ${i + 1}`}
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() =>
                    setMilestones((list) => list.filter((x) => x.key !== m.key))
                  }
                >
                  <Trash2 aria-hidden />
                </Button>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor={`ms-title-${m.key}`}>Milestone title</Label>
                  <Input
                    id={`ms-title-${m.key}`}
                    value={m.title}
                    onChange={(e) => patchMilestone(m.key, { title: e.target.value })}
                    placeholder="e.g. High-fidelity Figma design"
                    minLength={3}
                    required
                    className={FIELD}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor={`ms-amount-${m.key}`}>Amount (₹)</Label>
                  <Input
                    id={`ms-amount-${m.key}`}
                    type="number"
                    min={1}
                    step="500"
                    value={m.amount}
                    onChange={(e) => patchMilestone(m.key, { amount: e.target.value })}
                    placeholder="25000"
                    required
                    className={FIELD}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor={`ms-verify-${m.key}`}>Verified by</Label>
                  <Select
                    value={m.verificationType}
                    onValueChange={(v) =>
                      patchMilestone(m.key, { verificationType: v as VerificationType })
                    }
                  >
                    <SelectTrigger
                      id={`ms-verify-${m.key}`}
                      className={FIELD}
                      aria-label="Verification type"
                    >
                      <SelectValue placeholder="Pick a verification rule" />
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

                {m.verificationType === "github_pr" && (
                  <>
                    <div className="space-y-2 md:col-span-2">
                      <Label htmlFor={`ms-owner-${m.key}`}>
                        Repository owner or full pull request URL
                      </Label>
                      <Input
                        id={`ms-owner-${m.key}`}
                        value={m.githubRepoOwner}
                        onChange={(e) =>
                          patchMilestone(m.key, { githubRepoOwner: e.target.value })
                        }
                        onBlur={(e) => {
                          // Pasting a full PR URL here fills owner/repo/PR #.
                          const parsed = parseGithubPrInput(e.target.value);
                          if (parsed?.owner) {
                            patchMilestone(m.key, {
                              githubRepoOwner: parsed.owner,
                              githubRepoName: parsed.repo ?? m.githubRepoName,
                              githubPrNumber: parsed.number
                                ? String(parsed.number)
                                : m.githubPrNumber,
                            });
                          }
                        }}
                        placeholder="acme-corp  or  https://github.com/acme-corp/site/pull/42"
                        className={FIELD}
                      />
                      <p className="text-xs text-muted-foreground">
                        The owner is the first part of the GitHub URL
                        (<code className="font-mono">github.com/</code>
                        <span className="font-mono">owner</span>
                        <code className="font-mono">/repo</code>). Pasting the
                        full pull request URL fills all three fields for you.
                      </p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`ms-repo-${m.key}`}>Repository name</Label>
                      <Input
                        id={`ms-repo-${m.key}`}
                        value={m.githubRepoName}
                        onChange={(e) =>
                          patchMilestone(m.key, { githubRepoName: e.target.value })
                        }
                        placeholder="marketing-site"
                        className={FIELD}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`ms-pr-${m.key}`}>Pull request #</Label>
                      <Input
                        id={`ms-pr-${m.key}`}
                        type="number"
                        min={1}
                        value={m.githubPrNumber}
                        onChange={(e) =>
                          patchMilestone(m.key, { githubPrNumber: e.target.value })
                        }
                        placeholder="42"
                        className={FIELD}
                      />
                      <p className="text-xs text-muted-foreground">
                        Merging this exact PR releases the milestone. If the PR
                        number changes later, edit the milestone while it is
                        still unfunded.
                      </p>
                    </div>
                  </>
                )}

                {m.verificationType === "figma_approval" && (
                  <div className="space-y-2 md:col-span-2">
                    <Label htmlFor={`ms-figma-${m.key}`}>
                      Figma file key or design URL
                    </Label>
                    <Input
                      id={`ms-figma-${m.key}`}
                      value={m.figmaFileKey}
                      onChange={(e) =>
                        patchMilestone(m.key, { figmaFileKey: e.target.value })
                      }
                      onBlur={(e) => {
                        // Pasting a full Figma URL extracts just the key.
                        const key = parseFigmaFileKey(e.target.value);
                        if (key) patchMilestone(m.key, { figmaFileKey: key });
                      }}
                      placeholder="https://figma.com/file/AbCdEf123456/…"
                      className={FIELD}
                    />
                    <p className="text-xs text-muted-foreground">
                      Open the design and paste its URL — the key is the segment
                      after <code className="font-mono">/file/</code> or{" "}
                      <code className="font-mono">/design/</code>. The file must
                      be shared with the platform&apos;s Figma token account.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}

          <Button
            type="button"
            variant="outline"
            onClick={() => setMilestones((list) => [...list, emptyMilestone()])}
          >
            <Plus aria-hidden /> Add milestone
          </Button>
        </div>
      )}

      {step === 2 && (
        <Card className="border-primary/15 animate-fade-in">
          {/* Review step lists each milestone's resolved verification target */}
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileSignature className="h-5 w-5 text-accent" aria-hidden />
              Review & generate
            </CardTitle>
            <CardDescription>
              Once generated, this contract gets a shareable client link.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <dl className="grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                  Project
                </dt>
                <dd className="font-medium text-primary">{title.trim()}</dd>
                {description.trim() && (
                  <dd className="mt-1 text-sm text-foreground/70">
                    {description.trim()}
                  </dd>
                )}
              </div>
              <div className="space-y-3">
                <div>
                  <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                    Client
                  </dt>
                  <dd className="font-medium">
                    {clientEmail.trim() || (
                      <span className="text-muted-foreground">
                        Not set — share the link instead
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                    Total budget
                  </dt>
                  <dd className="font-semibold text-accent">
                    {formatINR(total)}
                  </dd>
                </div>
              </div>
            </dl>

            <div>
              <h3 className="mb-2 text-sm font-semibold text-primary">
                Milestones ({milestones.length})
              </h3>
              <ul className="divide-y divide-border rounded-md border">
                {milestones.map((m, i) => (
                  <li
                    key={m.key}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">
                        {i + 1}. {m.title.trim()}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {
                          VERIFICATION_OPTIONS.find(
                            (o) => o.value === m.verificationType
                          )?.label
                        }
                        {m.verificationType === "github_pr" &&
                          (() => {
                            const p = splitGithubPaste(m);
                            return p.githubRepoOwner && p.githubRepoName
                              ? ` · ${p.githubRepoOwner}/${p.githubRepoName}#${p.githubPrNumber || "?"}`
                              : "";
                          })()}
                        {m.verificationType === "figma_approval" &&
                          (m.figmaFileKey.trim()
                            ? ` · key ${m.figmaFileKey.trim()}`
                            : "")}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-accent">
                      {formatINR(parseFloat(m.amount) || 0)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <Alert variant="accent">
              <Link2 className="h-4 w-4" aria-hidden />
              <AlertTitle>Shareable client link</AlertTitle>
              <AlertDescription>
                After generating you&apos;ll land on the contract page — copy its
                <code className="mx-1 rounded bg-accent/10 px-1 font-mono text-xs">
                  /contract/…
                </code>
                link and send it to your client. They can fund any milestone
                straight from that page, no account required.
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      )}

      {/* Wizard navigation */}
      <div className="flex items-center justify-between gap-3">
        <Button
          type="button"
          variant="outline"
          onClick={handleBack}
          disabled={isPending || step === 0}
        >
          <ArrowLeft aria-hidden /> Back
        </Button>

        {step < STEPS.length - 1 ? (
          <Button type="button" onClick={handleNext} disabled={isPending}>
            Continue <ArrowRight aria-hidden />
          </Button>
        ) : (
          <Button
            type="button"
            variant="accent"
            onClick={handleGenerate}
            disabled={isPending}
            className="transition-colors duration-200 hover:bg-accent/85"
          >
            {isPending ? (
              "Generating…"
            ) : (
              <>
                Generate contract <Check aria-hidden />
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
