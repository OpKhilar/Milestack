import { createClient } from "@/lib/supabase/server";
import type { Milestone, Project } from "@/lib/types";

export interface Metric {
  label: string;
  /** Pre-formatted display value, e.g. "₹80,000" or "3". */
  value: string;
  hint?: string;
}

function inr(n: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n);
}

export interface FreelancerOverview {
  projects: Project[];
  milestones: Milestone[];
  metrics: Metric[];
}

/**
 * Everything a freelancer sees: the projects they own, their milestones, and
 * headline metrics. RLS scopes the queries to the signed-in user regardless.
 */
export async function getFreelancerOverview(): Promise<FreelancerOverview> {
  const supabase = await createClient();

  const { data: projects } = await supabase
    .from("projects")
    .select("*, milestones(*)")
    .order("created_at", { ascending: false });

  const projectList = (projects ?? []) as Project[];
  const projectIds = projectList.map((p) => p.id);

  // Only milestones from projects this user FREELANCES (they could also be
  // the client on other projects — those belong on the client dashboard).
  const { data: milestones } = projectIds.length
    ? await supabase
        .from("milestones")
        .select("*")
        .in("project_id", projectIds)
        .order("created_at")
    : { data: [] };

  const allMilestones = (milestones ?? []) as Milestone[];
  const locked = sum(allMilestones.filter((m) => m.status === "funded_in_escrow"));
  const released = sum(allMilestones.filter((m) => m.status === "released"));
  const pendingReview = allMilestones.filter((m) => m.status === "ready_for_review");
  const awaitingDeposit = allMilestones.filter((m) => m.status === "pending_deposit");

  const metrics: Metric[] = [
    {
      label: "Total locked in escrow",
      value: inr(locked),
      hint: "Funded, not yet released",
    },
    {
      label: "Milestones pending review",
      value: String(pendingReview.length),
      hint: "Waiting on client approval",
    },
    {
      label: "Awaiting deposit",
      value: String(awaitingDeposit.length),
      hint: "Not yet funded",
    },
    {
      label: "Total released",
      value: inr(released),
      hint: "Paid out to date",
    },
  ];

  return {
    projects: projectList,
    milestones: allMilestones,
    metrics,
  };
}

export interface ClientOverview {
  projects: Project[];
  invites: Project[];
  milestones: Milestone[];
  metrics: Metric[];
}

/** Everything a client sees across the projects they were invited to. */
export async function getClientOverview(): Promise<ClientOverview> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // RLS already limits rows to projects where this user is the client; we
  // additionally filter so invites (client_id null) never leak into metrics.
  const [{ data: projects }, { data: milestones }, { data: inviteRows }] =
    await Promise.all([
      supabase
        .from("projects")
        .select("*, milestones(*)")
        .not("client_id", "is", null)
        .order("created_at", { ascending: false }),
      supabase.from("milestones").select("*").order("created_at"),
      supabase
        .from("projects")
        .select("*")
        .is("client_id", null)
        .eq("client_email", user?.email ?? "")
        .order("created_at", { ascending: false }),
    ]);

  const projectIds = new Set(((projects ?? []) as Project[]).map((p) => p.id));
  const allMilestones = ((milestones ?? []) as Milestone[]).filter((m) =>
    projectIds.has(m.project_id)
  );

  const locked = sum(allMilestones.filter((m) => m.status === "funded_in_escrow"));
  const released = sum(allMilestones.filter((m) => m.status === "released"));
  const needsReview = allMilestones.filter((m) => m.status === "ready_for_review");
  const committed = ((projects ?? []) as Project[]).reduce(
    (acc, p) => acc + Number(p.total_amount ?? 0),
    0
  );

  const metrics: Metric[] = [
    {
      label: "Total committed",
      value: inr(committed),
      hint: "Across all projects",
    },
    {
      label: "Held in escrow",
      value: inr(locked),
      hint: "Funded, not yet released",
    },
    {
      label: "Needs your review",
      value: String(needsReview.length),
      hint: "Approve to release funds",
    },
    {
      label: "Released to date",
      value: inr(released),
    },
  ];

  return {
    projects: (projects ?? []) as Project[],
    invites: (inviteRows ?? []) as Project[],
    milestones: allMilestones,
    metrics,
  };
}

function sum<T extends { amount: number }>(rows: T[]): number {
  return rows.reduce((acc, r) => acc + Number(r.amount ?? 0), 0);
}
