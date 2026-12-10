"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Inbox } from "lucide-react";

import { acceptProjectInvite } from "@/app/actions/projects";
import { MetricCard } from "@/components/dashboard/metric-card";
import { ProjectCard } from "@/components/dashboard/project-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { Project } from "@/lib/types";

/**
 * The client dashboard renders as a client component wrapper around server
 * data so the "Accept invite" flow can call a Server Action and revalidate.
 * The actual data fetch happens in the server parent (page.tsx) and is passed
 * in as props.
 */
export function ClientDashboardView({
  metrics,
  projects,
  invites,
  unconfigured,
}: {
  metrics: { label: string; value: string; hint?: string }[];
  projects: Project[];
  invites: Project[];
  unconfigured: boolean;
}) {
  return (
    <main className="container space-y-8 py-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Client Dashboard</h1>
        <p className="mt-1 text-foreground/70">
          Review deliverables and release escrow with confidence.
        </p>
      </div>

      {unconfigured && (
        <Alert variant="accent">
          <AlertTitle>Connect your Supabase project</AlertTitle>
          <AlertDescription>
            Set <code className="font-mono">.env.local</code> from{" "}
            <code className="font-mono">.env.example</code> to load your
            projects and escrow metrics.
          </AlertDescription>
        </Alert>
      )}

      {/* Metric highlights — Accent #0F3D3A */}
      <section aria-label="Escrow metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((m) => (
          <MetricCard key={m.label} {...m} />
        ))}
      </section>

      {invites.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Pending invites</h2>
          <div className="grid gap-4">
            {invites.map((p) => (
              <InviteRow key={p.id} project={p} />
            ))}
          </div>
        </section>
      )}

      <section className="space-y-5">
        <h2 className="text-xl font-semibold">Your projects</h2>
        {projects.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
              <Inbox className="h-9 w-9 text-muted-foreground" aria-hidden />
              <p className="font-medium">No active projects</p>
              <p className="max-w-sm text-sm text-muted-foreground">
                When a freelancer invites you by email, the project appears here
                for you to accept and fund.
              </p>
              <Button variant="outline" size="sm" asChild>
                <Link href="/dashboard/freelancer">Post a project instead</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          projects.map((project) => (
            <ProjectCard key={project.id} project={project} perspective="client" />
          ))
        )}
      </section>
    </main>
  );
}

function InviteRow({ project }: { project: Project }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  return (
    <Card className="border-accent/30 bg-accent/5">
      <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
        <div>
          <p className="font-medium text-foreground">{project.title}</p>
          <p className="text-sm text-muted-foreground">
            You were invited as the client for this project.
          </p>
        </div>
        <Button
          size="sm"
          variant="accent"
          disabled={isPending}
          onClick={() =>
            startTransition(async () => {
              const result = await acceptProjectInvite(project.id);
              if (result.error) window.alert(result.error);
              router.refresh();
            })
          }
        >
          {isPending ? "Accepting…" : "Accept invite"}
        </Button>
      </CardContent>
    </Card>
  );
}

export function ClientDashboardSkeleton() {
  return (
    <main className="container space-y-8 py-8">
      <Skeleton className="h-9 w-64" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
      <Skeleton className="h-48" />
    </main>
  );
}
