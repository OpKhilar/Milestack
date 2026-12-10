import Link from "next/link";
import { Lock } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function Navbar() {
  return (
    <header className="sticky top-0 z-50 w-full border-b border-primary-foreground/10 bg-primary text-primary-foreground shadow-sm">
      <div className="container flex h-16 items-center justify-between">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary-foreground/15">
            <Lock className="h-4 w-4" aria-hidden />
          </span>
          <span className="text-lg tracking-tight">
            MileStack<span className="text-primary-foreground/60">.dev</span>
          </span>
        </Link>

        <nav className="hidden items-center gap-6 text-sm text-primary-foreground/80 md:flex">
          <Link href="/#how-it-works" className="transition-colors hover:text-primary-foreground">
            How it works
          </Link>
          <Link href="/#escrow-flow" className="transition-colors hover:text-primary-foreground">
            Escrow flow
          </Link>
          <Link href="/dashboard" className="transition-colors hover:text-primary-foreground">
            Dashboard
          </Link>
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href="/auth/login"
            className={cn(
              buttonVariants({ variant: "ghost", size: "sm" }),
              "text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
            )}
          >
            Sign in
          </Link>
          <Link
            href="/dashboard"
            className={cn(
              buttonVariants({ variant: "accent", size: "sm" })
            )}
          >
            Start a project
          </Link>
        </div>
      </div>
    </header>
  );
}
