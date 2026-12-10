import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * Metric highlight card — value and accent rail use Accent #0F3D3A on the
 * neutral card surface.
 */
export function MetricCard({
  label,
  value,
  hint,
  className,
}: {
  label: string;
  value: string;
  hint?: string;
  className?: string;
}) {
  return (
    <Card
      className={cn(
        "relative overflow-hidden border-border bg-card shadow-sm",
        className
      )}
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-1.5 bg-accent" />
      <CardContent className="py-5 pl-6 pr-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {label}
        </p>
        <p className="mt-1.5 text-2xl font-bold tabular-nums text-accent">
          {value}
        </p>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}
