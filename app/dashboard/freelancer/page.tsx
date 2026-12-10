import { ProjectForm } from "@/components/dashboard/project-form";
import { MetricCard } from "@/components/dashboard/metric-card";
import { ProjectCard } from "@/components/dashboard/project-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getFreelancerOverview } from "@/lib/metrics";
import { FileSignature, FolderOpen } from "lucide-react";
import Link from "next/link";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Freelancer Dashboard — MileStack",
};

export default async function FreelancerDashboardPage() {
  const overview = isSupabaseConfigured()
    ? await getFreelancerOverview()
    : { projects: [], milestones: [], metrics: [] };

  const isEmpty = overview.projects.length === 0;

  return (
    <main className="container space-y-8 py-8">
      {/* Primary #6C151E page heading (base layer styles h1) */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Freelancer Dashboard</h1>
          <p className="mt-1 text-foreground/70">
            Your escrow position across every project you deliver.
          </p>
        </div>
        <Button size="lg" variant="accent" asChild>
          <Link href="/projects/new">
            <FileSignature aria-hidden /> New project &amp; contract
          </Link>
        </Button>
      </div>

      {/* Metric highlights — Accent #0F3D3A */}
      <section
        aria-label="Escrow metrics"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {overview.metrics.map((m) => (
          <MetricCard key={m.label} {...m} />
        ))}
      </section>

      <section className="grid items-start gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-5">
          <h2 className="text-xl font-semibold">Your projects</h2>
          {isEmpty ? (
            <Card className="border-dashed">
              <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
                <FolderOpen className="h-9 w-9 text-muted-foreground" aria-hidden />
                <p className="font-medium">No projects yet</p>
                <p className="max-w-sm text-sm text-muted-foreground">
                  Create your first escrow project, split it into milestones, and
                  invite the client — funds lock the moment they deposit.
                </p>
              </CardContent>
            </Card>
          ) : (
            overview.projects.map((project) => (
              <ProjectCard key={project.id} project={project} perspective="freelancer" />
            ))
          )}
        </div>

        <Card className="border-primary/15">
          <CardHeader>
            <CardTitle className="text-lg">New project</CardTitle>
            <CardDescription>
              Owned by you as a freelancer. RLS scopes every query to members.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ProjectForm />
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
