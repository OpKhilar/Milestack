import { redirect } from "next/navigation";

import { ContractGenerator } from "@/components/projects/contract-generator";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "New contract — MileStack",
};

/**
 * /projects/new — the Project/Contract Generator. Freelancers describe the
 * project, split it into milestones, and get back a shareable client link
 * (/contract/[projectId]) for funding. Without Supabase env the form still
 * renders; submitting surfaces the friendly setup error.
 */
export default async function NewContractPage() {
  let name: string | null = null;
  let role: string | null = null;

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) redirect("/auth/login?next=/projects/new");

    const { data: profile } = await supabase
      .from("users")
      .select("full_name, role")
      .eq("id", user.id)
      .maybeSingle();

    name = profile?.full_name || user.email || null;
    role = profile?.role || (user.user_metadata?.role as string) || null;
  }

  return (
    <div className="min-h-screen bg-background">
      <DashboardHeader name={name} role={role} />
      <main className="container max-w-5xl space-y-8 py-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            New project &amp; contract
          </h1>
          <p className="mt-1 text-foreground/70">
            Describe the work, split it into escrow milestones, then share the
            client link so your client can fund each one.
          </p>
        </div>

        <ContractGenerator />
      </main>
    </div>
  );
}
