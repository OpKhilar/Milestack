import { acceptProjectInvite } from "@/app/actions/projects";
import { MetricCard } from "@/components/dashboard/metric-card";
import { ProjectCard } from "@/components/dashboard/project-card";
import { ReadyForReviewBanner } from "@/components/dashboard/ready-for-review-banner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getClientOverview } from "@/lib/metrics";
import { formatINR } from "@/lib/utils";
import { Inbox } from "lucide-react";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Client Dashboard — MileStack",
};

/** Form action wrapper — Next form actions must return void. */
async function onAccept(projectId: string): Promise<void> {
  "use server";
  await acceptProjectInvite(projectId);
}

export default async function ClientDashboardPage() {
  const overview = isSupabaseConfigured()
    ? await getClientOverview()
    : { projects: [], invites: [], milestones: [], metrics: [] };

  const isEmpty = overview.projects.length === 0;
  const readyForReview = overview.milestones.filter(
    (m) => m.status === "ready_for_review"
  );

  return (
    <main className="container space-y-8 py-8">
      {/* Primary #6C151E page heading (base layer styles h1) */}
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Client Dashboard</h1>
        <p className="mt-1 text-foreground/70">
          Fund milestones, review delivered work, and release escrow with confidence.
        </p>
      </div>

      {/* Prominent Accent #0F3D3A review notification — fed by automated
          verification (GitHub PR merges, Figma checks) and submissions. */}
      {readyForReview.length > 0 && (
        <ReadyForReviewBanner milestones={readyForReview} />
      )}

      {/* Metric highlights — Accent #0F3D3A */}
      <section
        aria-label="Escrow metrics"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {overview.metrics.map((m) => (
          <MetricCard key={m.label} {...m} />
        ))}
      </section>

      {/* Invitations awaiting acceptance */}
      {overview.invites.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Invitations</h2>
          <div className="grid gap-3">
            {overview.invites.map((project) => (
              <Card key={project.id} className="border-accent/25 bg-card">
                <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div>
                    <p className="font-semibold">{project.title}</p>
                    <p className="text-sm text-muted-foreground">
                      Budget {formatINR(project.total_amount)}
                    </p>
                  </div>
                  <form action={onAccept.bind(null, project.id)}>
                    <Button type="submit" variant="accent">
                      Accept invite
                    </Button>
                  </form>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-5">
        <h2 className="text-xl font-semibold">Your projects</h2>
        {isEmpty ? (
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
              <Inbox className="h-9 w-9 text-muted-foreground" aria-hidden />
              <p className="font-medium">No projects yet</p>
              <p className="max-w-sm text-sm text-muted-foreground">
                When a freelancer invites you to a project, it will appear here.
                You can then fund milestones into escrow and release them on approval.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid items-start gap-6 xl:grid-cols-2">
            {overview.projects.map((project) => (
              <ProjectCard key={project.id} project={project} perspective="client" />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
