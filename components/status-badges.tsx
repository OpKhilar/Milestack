import { Badge } from "@/components/ui/badge";
import type { DisputeStatus, MilestoneStatus, ProjectStatus } from "@/lib/types";

type Variant =
  | "default"
  | "secondary"
  | "accent"
  | "outline"
  | "destructive"
  | "accent-soft"
  | "accent-strong-tint"
  | "accent-outline";

const PROJECT_BADGES: Record<ProjectStatus, { label: string; variant: Variant }> = {
  draft: { label: "Draft", variant: "secondary" },
  active: { label: "Active", variant: "accent-strong-tint" },
  completed: { label: "Completed", variant: "accent" },
  /* Disputed = frozen case: solid Primary #6C151E (contrast against the
     accent-tinted lifecycle badges, not a red destructive signal). */
  disputed: { label: "Disputed", variant: "default" },
};

/**
 * Escrow lifecycle statuses are rendered as tint variations of Accent
 * #0F3D3A: solid for funds at rest, mid tint for actionable, soft tint for
 * informational, outline for completed.
 */
const MILESTONE_BADGES: Record<MilestoneStatus, { label: string; variant: Variant }> = {
  pending_deposit: { label: "Pending deposit", variant: "secondary" },
  funded_in_escrow: { label: "Funds in escrow", variant: "accent" },
  ready_for_review: { label: "Ready for review", variant: "accent-strong-tint" },
  released: { label: "Released", variant: "accent-soft" },
  /* Primary solid / Primary outline — the two contrast variants reserved
     for disputed work in the accent-tinted badge system. */
  disputed: { label: "Disputed", variant: "default" },
  refunded: { label: "Refunded to client", variant: "outline" },
};

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  const { label, variant } = PROJECT_BADGES[status] ?? PROJECT_BADGES.draft;
  return <Badge variant={variant}>{label}</Badge>;
}

export function MilestoneStatusBadge({ status }: { status: MilestoneStatus }) {
  const { label, variant } =
    MILESTONE_BADGES[status] ?? MILESTONE_BADGES.pending_deposit;
  return <Badge variant={variant}>{label}</Badge>;
}

/**
 * Dispute lifecycle tags — contrast variants of the two brand colors:
 *  - open case          → solid Primary #6C151E (needs attention)
 *  - won by freelancer  → solid Accent  #0F3D3A (funds paid out)
 *  - won by client      → Accent outline (funds returned, calmer weight)
 */
const DISPUTE_BADGES: Record<DisputeStatus, { label: string; variant: Variant }> = {
  open: { label: "Dispute open", variant: "default" },
  resolved_freelancer: { label: "Won by freelancer", variant: "accent" },
  resolved_client: { label: "Won by client", variant: "accent-outline" },
};

export function DisputeStatusBadge({ status }: { status: DisputeStatus }) {
  const { label, variant } = DISPUTE_BADGES[status] ?? DISPUTE_BADGES.open;
  return <Badge variant={variant}>{label}</Badge>;
}
