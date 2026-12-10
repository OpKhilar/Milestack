import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { LogOut, ShieldCheck } from "lucide-react";

import { signOut } from "@/app/actions/auth";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ADMIN_NOT_CONFIGURED_ERROR, isAdminConfigured, requireAdmin } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Admin shell for /admin/* — same defense-in-depth pattern as the dashboard
 * layout: middleware bounces anonymous traffic early, then this layout
 * re-verifies the session AND the ADMIN_EMAILS allowlist server-side before
 * any dispute data renders. A signed-in non-admin gets 404 (the route's
 * existence is not disclosed); a signed-out visitor goes to login.
 */
export default async function AdminLayout({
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
            <code className="font-mono">.env.local</code> to unlock the admin
            dispute queue.
          </AlertDescription>
        </Alert>
      </main>
    );
  }

  if (!isAdminConfigured()) {
    return (
      <main className="container py-14">
        <Alert variant="primary" className="max-w-2xl">
          <AlertTitle>Admin access is not configured</AlertTitle>
          <AlertDescription>{ADMIN_NOT_CONFIGURED_ERROR}</AlertDescription>
        </Alert>
      </main>
    );
  }

  const gate = await requireAdmin();
  if (gate.unauthenticated) redirect("/auth/login?next=/admin");
  if (gate.forbidden) notFound();

  return (
    <div className="min-h-screen bg-background">
      {/* Primary #6C151E admin bar — mirrors the dashboard header so the
          operator shell reads as the same product, not a different app. */}
      <header className="sticky top-0 z-50 border-b border-primary-foreground/10 bg-primary text-primary-foreground shadow-sm">
        <div className="container flex h-16 items-center justify-between gap-4">
          <Link href="/admin" className="flex items-center gap-2 font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary-foreground/15">
              <ShieldCheck className="h-4 w-4" aria-hidden />
            </span>
            <span className="text-lg tracking-tight">
              MileStack<span className="text-primary-foreground/60">.admin</span>
            </span>
          </Link>

          <div className="flex items-center gap-3 text-sm">
            <span className="hidden text-xs uppercase tracking-wide text-primary-foreground/60 sm:block">
              Dispute resolution
            </span>
            <Link
              href="/dashboard"
              className="rounded-md px-3 py-2 text-primary-foreground/75 transition-colors hover:bg-primary-foreground/10 hover:text-primary-foreground"
            >
              Dashboard
            </Link>
            <form action={signOut}>
              <Button
                type="submit"
                size="sm"
                variant="ghost"
                className="text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
              >
                <LogOut aria-hidden /> Sign out
              </Button>
            </form>
          </div>
        </div>
      </header>

      {children}
    </div>
  );
}
