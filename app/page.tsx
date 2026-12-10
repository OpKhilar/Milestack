import Link from "next/link";
import { ArrowRight, CheckCircle2, Figma, GitPullRequest, Lock, ShieldCheck, Zap } from "lucide-react";

import { Footer } from "@/components/site/footer";
import { MilestoneStatusBadge, ProjectStatusBadge } from "@/components/status-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { formatINR } from "@/lib/utils";

const STEPS = [
  { title: "Fund escrow", text: "Client pays via Razorpay. Money is locked, not sent." },
  { title: "Deliver work", text: "Freelancer submits a GitHub PR, Figma file, or manual handoff." },
  { title: "Review", text: "Client verifies the milestone — or a dispute freezes everything." },
  { title: "Auto-release", text: "Approved (or unchallenged after the deadline) work is paid out to UPI." },
];

const FEATURES = [
  {
    icon: GitPullRequest,
    title: "GitHub PR verification",
    text: "Milestones tie to a specific pull request, so release logic can be fully automatic.",
  },
  {
    icon: Figma,
    title: "Figma approval gates",
    text: "Design milestones release when the named Figma file is approved by the client.",
  },
  {
    icon: ShieldCheck,
    title: "Dispute protection",
    text: "Either side can freeze a milestone. Funds stay locked until the dispute is resolved.",
  },
];

const SAMPLE_MILESTONES = [
  { title: "Wireframes & low-fi layout", amount: 15000, status: "released" as const },
  { title: "High-fidelity Figma design", amount: 25000, status: "funded_in_escrow" as const },
  { title: "Next.js build & PR merge", amount: 40000, status: "ready_for_review" as const },
  { title: "Launch & handover docs", amount: 20000, status: "pending_deposit" as const },
];

export default function HomePage() {
  return (
    <main>
      {/* Hero */}
      <section className="container grid items-center gap-12 py-20 md:grid-cols-2 md:py-28">
        <div className="animate-fade-in">
          <Badge variant="outline" className="mb-4 border-accent/40 text-accent">
            MVP · Payments by Razorpay
          </Badge>
          <h1 className="text-4xl font-bold leading-tight tracking-tight md:text-5xl">
            Ship code &amp; design.
            <br />
            Get paid with certainty.
          </h1>
          <p className="mt-5 max-w-lg text-lg text-foreground/75">
            MileStack locks client funds the moment a milestone is funded, then
            releases them the second the work is verified — a merged GitHub PR,
            an approved Figma file, or a manual sign-off.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button size="lg" variant="accent" asChild>
              <Link href="/dashboard">
                Post a project <ArrowRight aria-hidden />
              </Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link href="/dashboard">Join as a freelancer</Link>
            </Button>
          </div>
        </div>

        {/* Sample escrow card — shows primary + accent + surface in action */}
        <Card className="animate-fade-in border-primary/15 shadow-lg">
          <CardHeader className="flex-row items-start justify-between space-y-0 gap-4">
            <div className="space-y-1.5">
              <CardTitle>Landing page redesign</CardTitle>
              <CardDescription>Client: Acme Studio · 4 milestones</CardDescription>
            </div>
            <ProjectStatusBadge status="active" />
          </CardHeader>
          <CardContent className="space-y-5">
            <div>
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Escrow progress</span>
                <span className="font-semibold text-accent">62% released</span>
              </div>
              <Progress value={62} aria-label="Escrow progress" />
            </div>

            <ul className="divide-y divide-border rounded-md border">
              {SAMPLE_MILESTONES.map((m) => (
                <li
                  key={m.title}
                  className="flex items-center justify-between gap-3 bg-background/40 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{m.title}</p>
                    <p className="text-xs text-muted-foreground">{formatINR(m.amount)}</p>
                  </div>
                  <MilestoneStatusBadge status={m.status} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </section>

      {/* How it works — accent step indicators */}
      <section id="how-it-works" className="border-y border-border bg-card/60 py-20">
        <div className="container">
          <h2 className="text-3xl font-bold tracking-tight">How the escrow works</h2>
          <p className="mt-2 max-w-2xl text-foreground/70">
            Four steps, zero guesswork — every transition is enforced in
            Postgres with row-level security.
          </p>
          <ol className="mt-10 grid gap-6 md:grid-cols-4">
            {STEPS.map((step, i) => (
              <li key={step.title} className="relative">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-accent text-accent-foreground shadow-sm">
                  <span className="text-sm font-bold">{i + 1}</span>
                </span>
                {i < STEPS.length - 1 && (
                  <span
                    aria-hidden
                    className="absolute left-11 top-5 hidden h-[2px] w-[calc(100%-1.5rem)] bg-accent/30 md:block"
                  />
                )}
                <h3 className="mt-4 text-lg font-semibold">{step.title}</h3>
                <p className="mt-1 text-sm text-foreground/70">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Features */}
      <section id="escrow-flow" className="container py-20">
        <h2 className="text-3xl font-bold tracking-tight">Verification that fits the work</h2>
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {FEATURES.map((f) => (
            <Card key={f.title} className="border-border/80">
              <CardHeader>
                <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-accent/10 text-accent">
                  <f.icon className="h-5 w-5" aria-hidden />
                </span>
                <CardTitle className="text-lg">{f.title}</CardTitle>
                <CardDescription>{f.text}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>

      {/* CTA band */}
      <section className="container pb-20">
        <Card className="border-accent/20 bg-primary text-primary-foreground shadow-lg">
          <CardContent className="flex flex-col items-center justify-between gap-6 py-10 text-center md:flex-row md:text-left">
            <div>
              <h2 className="text-2xl font-bold text-primary-foreground md:text-3xl">
                Ready to lock your next deliverable?
              </h2>
              <p className="mt-2 text-primary-foreground/75">
                Create a project, split it into milestones, and let the escrow do the chasing.
              </p>
            </div>
            <Button size="lg" variant="accent" className="shrink-0" asChild>
              <Link href="/dashboard">
                Open dashboard <Lock aria-hidden />
              </Link>
            </Button>
          </CardContent>
        </Card>
      </section>

      {/* Trust strip */}
      <section className="border-t border-border bg-card/60 py-8">
        <div className="container flex flex-wrap items-center justify-center gap-x-10 gap-y-3 text-sm text-muted-foreground">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-accent" aria-hidden /> Funds locked in
            milestone escrow
          </span>
          <span className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-accent" aria-hidden /> Auto-release after review window
          </span>
          <span className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-accent" aria-hidden /> RLS-enforced data access
          </span>
        </div>
      </section>

      <Footer />
    </main>
  );
}
