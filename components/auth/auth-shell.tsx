import Link from "next/link";
import { Lock } from "lucide-react";

import { Card, CardContent, CardHeader } from "@/components/ui/card";

/**
 * Shared auth layout: a Primary (#6C151E) brand header and a card surface in
 * the Background tone (#F5DABF). Everything sits on the warm canvas.
 */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <main className="min-h-[calc(100vh-4rem)] bg-primary/10">
      <div className="container flex flex-col items-center justify-center py-14">
        <Link href="/" className="mb-8 flex items-center gap-2 text-primary">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Lock className="h-5 w-5" aria-hidden />
          </span>
          <span className="text-xl font-semibold tracking-tight">
            MileStack<span className="text-primary/60">.dev</span>
          </span>
        </Link>

        <Card className="w-full max-w-md border-primary/15 bg-background shadow-lg">
          <CardHeader className="space-y-1.5 text-center">
            <h1 className="text-2xl font-bold tracking-tight text-primary">{title}</h1>
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          </CardHeader>
          <CardContent className="space-y-5">{children}</CardContent>
        </Card>

        {footer && (
          <p className="mt-6 text-center text-sm text-muted-foreground">{footer}</p>
        )}
      </div>
    </main>
  );
}
