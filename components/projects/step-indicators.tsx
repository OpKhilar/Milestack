import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

export interface StepDef {
  title: string;
  subtitle: string;
}

/**
 * Contract generator step indicators — Accent #0F3D3A.
 * Active step: accent ring (ring-2 ring-offset-2) + accent-tinted card;
 * completed: solid accent disc with a check; upcoming: muted.
 */
export function StepIndicators({
  steps,
  current,
}: {
  steps: readonly StepDef[];
  current: number;
}) {
  return (
    <ol className="grid gap-3 sm:grid-cols-3">
      {steps.map((step, i) => {
        const state =
          i < current ? "complete" : i === current ? "active" : "upcoming";
        return (
          <li
            key={step.title}
            aria-current={state === "active" ? "step" : undefined}
            className="relative"
          >
            <div
              className={cn(
                "flex items-center gap-3 rounded-lg border px-4 py-3 transition-colors",
                state === "active" &&
                  "border-accent/40 bg-accent/10 shadow-sm",
                state === "complete" && "border-accent/20 bg-card",
                state === "upcoming" && "border-border/70 bg-card/50"
              )}
            >
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-colors",
                  state === "upcoming"
                    ? "bg-muted text-muted-foreground"
                    : "bg-accent text-accent-foreground",
                  state === "active" &&
                    "ring-2 ring-accent ring-offset-2 ring-offset-background"
                )}
                aria-hidden
              >
                {i < current ? <Check className="h-4 w-4" /> : i + 1}
              </span>
              <span className="min-w-0">
                <span
                  className={cn(
                    "block text-sm font-semibold",
                    state === "active"
                      ? "text-accent"
                      : state === "upcoming"
                        ? "text-muted-foreground"
                        : "text-foreground"
                  )}
                >
                  {step.title}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {step.subtitle}
                </span>
              </span>
            </div>
            {i < steps.length - 1 && (
              <span
                aria-hidden
                className="absolute -right-3 top-1/2 hidden h-px w-3 bg-accent/40 sm:block"
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
