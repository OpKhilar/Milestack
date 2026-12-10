import { redirect } from "next/navigation";

import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

/**
 * Shared dashboard shell. Middleware already gates /dashboard/*, but Server
 * Components re-check so a stale cookie can never render private data.
 */
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!isSupabaseConfigured()) {
    return (
      <main className="container py-14">
        <Alert variant="accent" className="max-w-2xl">
          <AlertTitle>Connect your Supabase project</AlertTitle>
          <AlertDescription>
            Copy <code className="font-mono">.env.example</code> to{" "}
            <code className="font-mono">.env.local</code>, fill in the URL and
            keys, enable the Email + GitHub auth providers, then run{" "}
            <code className="font-mono">supabase/migrations/00001_initial_schema.sql</code>.
            Auth pages remain browsable without credentials; dashboards unlock
            once Supabase is configured.
          </AlertDescription>
        </Alert>
      </main>
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/auth/login?next=/dashboard");

  const { data: profile } = await supabase
    .from("users")
    .select("full_name, role")
    .eq("id", user.id)
    .maybeSingle();

  return (
    <div className="min-h-screen bg-background">
      <DashboardHeader
        name={profile?.full_name || user.email || null}
        role={profile?.role || (user.user_metadata?.role as string) || null}
      />
      {children}
    </div>
  );
}
