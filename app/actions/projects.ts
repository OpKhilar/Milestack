"use server";

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";
import { NOT_CONFIGURED_ERROR, isSupabaseConfigured } from "@/lib/supabase/env";
import {
  parseFigmaFileKey,
  parseGithubPrInput,
  validateFigmaTarget,
  validateGithubTarget,
} from "@/lib/verification";
import type {
  ActionResult,
  Project,
  VerificationType,
} from "@/lib/types";

export interface CreateProjectInput {
  title: string;
  description?: string;
  clientEmail?: string;
  totalAmount: number;
}

async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

/** List projects the signed-in user belongs to (freelancer or client). */
export async function listProjects(): Promise<ActionResult<Project[]>> {
  if (!isSupabaseConfigured()) {
    return { data: null, error: NOT_CONFIGURED_ERROR };
  }

  const { supabase, user } = await requireUser();
  if (!user) return { data: null, error: "Not authenticated. Sign in first." };

  // RLS further restricts rows to projects the user belongs to.
  const { data, error } = await supabase
    .from("projects")
    .select("*, milestones(*)")
    .order("created_at", { ascending: false });

  if (error) return { data: null, error: error.message };
  return { data: data as Project[], error: null };
}

/** Fetch a single project (and its milestones) the user belongs to. */
export async function getProject(
  projectId: string
): Promise<ActionResult<Project>> {
  if (!isSupabaseConfigured()) {
    return { data: null, error: NOT_CONFIGURED_ERROR };
  }

  const { supabase, user } = await requireUser();
  if (!user) return { data: null, error: "Not authenticated. Sign in first." };

  const { data, error } = await supabase
    .from("projects")
    .select("*, milestones(*)")
    .eq("id", projectId)
    .maybeSingle();

  if (error) return { data: null, error: error.message };
  if (!data) return { data: null, error: "Project not found or access denied." };
  return { data: data as Project, error: null };
}

/** Create a project owned by the signed-in freelancer. */
export async function createProject(
  input: CreateProjectInput
): Promise<ActionResult<Project>> {
  if (!isSupabaseConfigured()) {
    return { data: null, error: NOT_CONFIGURED_ERROR };
  }

  const { supabase, user } = await requireUser();
  if (!user) return { data: null, error: "Not authenticated. Sign in first." };

  if (!input.title || input.title.trim().length < 3) {
    return { data: null, error: "Title must be at least 3 characters." };
  }
  if (!Number.isFinite(input.totalAmount) || input.totalAmount <= 0) {
    return { data: null, error: "Total amount must be greater than 0." };
  }

  const { data, error } = await supabase
    .from("projects")
    .insert({
      title: input.title.trim(),
      description: input.description?.trim() || null,
      client_email: input.clientEmail?.trim().toLowerCase() || null,
      total_amount: input.totalAmount,
      freelancer_id: user.id, // enforced again by RLS
      status: "draft",
    })
    .select()
    .single();

  if (error) return { data: null, error: error.message };

  revalidatePath("/dashboard");
  return { data: data as Project, error: null };
}

/** One milestone in the contract generator's payload. */
export interface ContractMilestoneInput {
  title: string;
  amount: number;
  verificationType: VerificationType;
  githubRepoOwner?: string;
  githubRepoName?: string;
  githubPrNumber?: number;
  figmaFileKey?: string;
  autoReleaseDays?: number;
}

export interface GenerateContractInput {
  title: string;
  description?: string;
  clientEmail?: string;
  totalAmount: number;
  milestones: ContractMilestoneInput[];
}

const VERIFICATION_TYPES: VerificationType[] = [
  "github_pr",
  "figma_approval",
  "manual_review",
];

/**
 * Project/Contract Generator — creates the project AND its milestones in one
 * round trip from /projects/new, returning the id used by the shared client
 * link (/contract/[projectId]).
 *
 * Validation mirrors (and pre-empts) the DB triggers: milestone amounts must
 * each be > 0 and must not sum past the project total; titles are 3–200 chars.
 * On a partial failure the freshly created draft is rolled back (RLS lets the
 * owner delete their own drafts), so no half-built contract is ever left behind.
 */
export async function generateContract(
  input: GenerateContractInput
): Promise<ActionResult<Project>> {
  if (!isSupabaseConfigured()) {
    return { data: null, error: NOT_CONFIGURED_ERROR };
  }

  const { supabase, user } = await requireUser();
  if (!user) return { data: null, error: "Not authenticated. Sign in first." };

  const title = input.title.trim();
  if (title.length < 3 || title.length > 200) {
    return { data: null, error: "Title must be 3–200 characters." };
  }
  if (!Number.isFinite(input.totalAmount) || input.totalAmount <= 0) {
    return { data: null, error: "Total amount must be greater than 0." };
  }
  if (!input.milestones || input.milestones.length === 0) {
    return { data: null, error: "Add at least one milestone." };
  }

  const milestones = input.milestones.map((m) => ({
    ...m,
    title: (m.title ?? "").trim(),
    amount: Number(m.amount),
    verificationType: VERIFICATION_TYPES.includes(m.verificationType)
      ? m.verificationType
      : ("manual_review" as VerificationType),
  }));

  for (const m of milestones) {
    if (m.title.length < 3 || m.title.length > 200) {
      return {
        data: null,
        error: `Every milestone title must be 3–200 characters ("${m.title || "untitled"}" is not).`,
      };
    }
    if (!Number.isFinite(m.amount) || m.amount <= 0) {
      return {
        data: null,
        error: `Milestone "${m.title}" needs an amount greater than 0.`,
      };
    }

    // A github_pr milestone with empty/incomplete targets can never verify —
    // the webhook matches on owner + repo + PR number. Reject early with a
    // clear message instead of creating a contract that silently never pays.
    if (m.verificationType === "github_pr") {
      const parsed = parseGithubPrInput(m.githubRepoOwner ?? "");
      // A pasted PR URL in the owner field fills in the rest.
      if (parsed?.number) {
        m.githubRepoOwner = parsed.owner;
        m.githubRepoName = parsed.repo ?? m.githubRepoName;
        m.githubPrNumber = parsed.number;
      }
      const problem = validateGithubTarget({
        owner: m.githubRepoOwner ?? "",
        repo: m.githubRepoName ?? "",
        prNumber: m.githubPrNumber,
      });
      if (problem) return { data: null, error: `Milestone "${m.title}": ${problem}` };
    }

    if (m.verificationType === "figma_approval") {
      // Accept a pasted Figma URL and store just the key.
      const key = parseFigmaFileKey(m.figmaFileKey ?? "") ?? (m.figmaFileKey ?? "").trim();
      m.figmaFileKey = key || undefined;
      const problem = validateFigmaTarget(key);
      if (problem) return { data: null, error: `Milestone "${m.title}": ${problem}` };
    }
  }

  const sum = milestones.reduce((acc, m) => acc + m.amount, 0);
  if (sum > input.totalAmount + 1e-9) {
    return {
      data: null,
      error: `Milestones add up to ₹${sum.toFixed(2)}, which exceeds the total budget of ₹${input.totalAmount.toFixed(2)}.`,
    };
  }

  // 1) Create the contract (draft until the client funds the first milestone).
  const { data: project, error: projectError } = await supabase
    .from("projects")
    .insert({
      title,
      description: input.description?.trim() || null,
      client_email: input.clientEmail?.trim().toLowerCase() || null,
      total_amount: input.totalAmount,
      freelancer_id: user.id, // enforced again by RLS
      status: "draft",
    })
    .select()
    .single();

  if (projectError) return { data: null, error: projectError.message };

  // 2) Add milestones one by one (RLS-scoped). Any failure rolls the draft back
  //    so the freelancer can simply retry instead of finding a broken contract.
  const autoReleaseDeadline = new Date(
    Date.now() + 7 * 24 * 60 * 60 * 1000
  ).toISOString();

  for (const m of milestones) {
    const { error: milestoneError } = await supabase.from("milestones").insert({
      project_id: project.id,
      title: m.title,
      amount: m.amount,
      verification_type: m.verificationType,
      github_repo_owner: m.githubRepoOwner || null,
      github_repo_name: m.githubRepoName || null,
      github_pr_number: m.githubPrNumber || null,
      figma_file_key: m.figmaFileKey || null,
      auto_release_deadline: autoReleaseDeadline,
    });

    if (milestoneError) {
      await supabase.from("projects").delete().eq("id", project.id);
      return {
        data: null,
        error: `Could not save milestone "${m.title}": ${milestoneError.message}`,
      };
    }
  }

  revalidatePath("/dashboard");
  revalidatePath(`/contract/${project.id}`);
  return { data: project as Project, error: null };
}

/**
 * Client accepts an invite: attaches their user id to the project when the
 * project's client_email matches their auth email (RLS-checked).
 */
export async function acceptProjectInvite(
  projectId: string
): Promise<ActionResult<Project>> {
  if (!isSupabaseConfigured()) {
    return { data: null, error: NOT_CONFIGURED_ERROR };
  }

  const { supabase, user } = await requireUser();
  if (!user) return { data: null, error: "Not authenticated. Sign in first." };

  const { data, error } = await supabase
    .from("projects")
    .update({ client_id: user.id, status: "active" })
    .eq("id", projectId)
    .eq("client_email", user.email ?? "")
    .is("client_id", null)
    .select()
    .maybeSingle();

  if (error) return { data: null, error: error.message };
  if (!data) {
    return {
      data: null,
      error: "Invite not found, already accepted, or email mismatch.",
    };
  }

  revalidatePath("/dashboard");
  return { data: data as Project, error: null };
}
