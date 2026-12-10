import { notFound } from "next/navigation";

import {
  ContractView,
  type MilestonePaymentReceipt,
} from "@/components/contract/contract-view";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  NOT_CONFIGURED_ERROR,
  SERVICE_ROLE_NOT_CONFIGURED_ERROR,
  isServiceRoleConfigured,
  isSupabaseConfigured,
} from "@/lib/supabase/env";
import type { Project } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Client agreement — MileStack",
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * /contract/[projectId] — the public shared client agreement. The payer is
 * typically anonymous (no account yet), so the read runs with the service
 * role server-side; the page exposes only contract content, never data of
 * other projects. All payment state changes still go through the signed
 * Razorpay routes.
 */
export default async function ContractPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;

  if (!UUID_RE.test(projectId)) notFound();

  if (!isSupabaseConfigured()) {
    return (
      <main className="container py-14">
        <Alert variant="accent" className="max-w-2xl">
          <AlertTitle>Connect your Supabase project</AlertTitle>
          <AlertDescription>{NOT_CONFIGURED_ERROR}</AlertDescription>
        </Alert>
      </main>
    );
  }

  if (!isServiceRoleConfigured()) {
    return (
      <main className="container py-14">
        <Alert variant="accent" className="max-w-2xl">
          <AlertTitle>Public contracts need the service role key</AlertTitle>
          <AlertDescription>{SERVICE_ROLE_NOT_CONFIGURED_ERROR}</AlertDescription>
        </Alert>
      </main>
    );
  }

  const supabase = createAdminClient();

  const { data, error } = await supabase
    .from("projects")
    .select("*, milestones(*)")
    .eq("id", projectId)
    .maybeSingle();

  if (error) {
    return (
      <main className="container py-14">
        <Alert variant="destructive" className="max-w-2xl">
          <AlertTitle>Could not load this contract</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      </main>
    );
  }

  if (!data) notFound();

  const project = data as Project & {
    milestones: Project["milestones"];
  };

  const { data: freelancer } = await supabase
    .from("users")
    .select("full_name, email")
    .eq("id", project.freelancer_id)
    .maybeSingle();

  // Anonymous payer receipt: the (possibly account-less) client's payment
  // stays verifiable on this link forever — latest escrow transaction per
  // milestone, service-role read.
  const milestoneIds = (project.milestones ?? [])
    .map((m) => m?.id)
    .filter((id): id is string => Boolean(id));
  const escrowByMilestone: Record<string, MilestonePaymentReceipt> = {};
  if (milestoneIds.length > 0) {
    const { data: escrowRows } = await supabase
      .from("escrow_transactions")
      .select(
        "milestone_id, razorpay_order_id, razorpay_payment_id, amount, status, created_at"
      )
      .in("milestone_id", milestoneIds)
      .order("created_at", { ascending: false });

    for (const row of escrowRows ?? []) {
      if (escrowByMilestone[row.milestone_id]) continue; // newest first
      escrowByMilestone[row.milestone_id] = {
        paymentId: row.razorpay_payment_id,
        orderId: row.razorpay_order_id,
        amount: Number(row.amount),
        status: row.status as MilestonePaymentReceipt["status"],
        paidAt: row.created_at,
      };
    }
  }

  return (
    <ContractView
      project={project}
      freelancer={
        freelancer
          ? { full_name: freelancer.full_name, email: freelancer.email }
          : null
      }
      escrowByMilestone={escrowByMilestone}
    />
  );
}
