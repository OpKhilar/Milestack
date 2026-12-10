import { redirect } from "next/navigation";

import { ProfileSettingsForm } from "@/components/dashboard/profile-settings-form";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Settings — MileStack",
};

/**
 * /dashboard/settings — contact + payout details. The UPI VPA stored here
 * is where Razorpay Route transfers land when a milestone is released, so
 * freelancers must set it before their first approval (payouts read it
 * server-side; the browser never sees it again after saving).
 */
export default async function SettingsPage() {
  if (!isSupabaseConfigured()) {
    return (
      <main className="container py-14">
        <Alert variant="accent" className="max-w-2xl">
          <AlertTitle>Connect your Supabase project</AlertTitle>
          <AlertDescription>
            Set <code className="font-mono">.env.local</code> from{" "}
            <code className="font-mono">.env.example</code> to load your
            profile.
          </AlertDescription>
        </Alert>
      </main>
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/auth/login?next=/dashboard/settings");

  const { data: profile } = await supabase
    .from("users")
    .select("email, role, full_name, github_username, upi_id")
    .eq("id", user.id)
    .maybeSingle();

  return (
    <main className="container max-w-3xl space-y-6 py-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <p className="mt-1 text-foreground/70">
          Your contact and payout details — used on contracts and by the
          payout executor.
        </p>
      </div>

      <Card className="border-primary/15">
        <CardHeader>
          <CardTitle>Payout &amp; profile</CardTitle>
          <CardDescription>
            When the client approves a milestone, the escrow amount is
            transferred to the UPI ID below via Razorpay Route. Set it before
            work starts — a release cannot complete without it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileSettingsForm
            email={profile?.email ?? user.email ?? ""}
            role={profile?.role ?? (user.user_metadata?.role as string) ?? null}
            fullName={profile?.full_name ?? ""}
            githubUsername={profile?.github_username ?? ""}
            upiId={profile?.upi_id ?? ""}
          />
        </CardContent>
      </Card>

      <Card className="border-accent/20 bg-accent/5">
        <CardHeader>
          <CardTitle className="text-base">How payouts work</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-foreground/75">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              The client&apos;s deposit is captured by Razorpay and held
              against the milestone — no funds reach you up front.
            </li>
            <li>
              On approval (or auto-release), the milestone amount is sent to
              your UPI VPA as a Route transfer. Transfers are idempotent — a
              retry or double approval can never pay twice.
            </li>
            <li>
              Payouts fail safely: if a transfer cannot complete, the milestone
              stays awaiting review and the hourly cron retries automatically.
            </li>
          </ul>
        </CardContent>
      </Card>
    </main>
  );
}
