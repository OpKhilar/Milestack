"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Lock, LogOut } from "lucide-react";

import { signOut } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/dashboard/freelancer", label: "Freelancer" },
  { href: "/dashboard/client", label: "Client" },
  { href: "/dashboard/settings", label: "Settings" },
] as const;

/**
 * Main dashboard header — Primary #6C151E surface, cream text, active link
 * highlighted with an accent underline.
 */
export function DashboardHeader({
  name,
  role,
}: {
  name: string | null;
  role: string | null;
}) {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-50 border-b border-primary-foreground/10 bg-primary text-primary-foreground shadow-sm">
      <div className="container flex h-16 items-center justify-between gap-4">
        <div className="flex items-center gap-6">
          <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary-foreground/15">
              <Lock className="h-4 w-4" aria-hidden />
            </span>
            <span className="text-lg tracking-tight">
              MileStack<span className="text-primary-foreground/60">.dev</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-1 text-sm md:flex">
            {NAV.map((item) => {
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative rounded-md px-3 py-2 transition-colors",
                    active
                      ? "bg-primary-foreground/15 font-medium text-primary-foreground"
                      : "text-primary-foreground/75 hover:bg-primary-foreground/10 hover:text-primary-foreground"
                  )}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden
                      className="absolute inset-x-3 -bottom-[13px] h-0.5 bg-accent"
                    />
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {name && (
            <span className="hidden text-right text-sm leading-tight sm:block">
              <span className="block font-medium">{name}</span>
              <span className="block text-xs uppercase tracking-wide text-primary-foreground/60">
                {role ?? "member"}
              </span>
            </span>
          )}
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
  );
}
