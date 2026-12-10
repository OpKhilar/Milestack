/* eslint-disable @next/next/no-img-element */
import { ExternalLink, Frame } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import type { FigmaFileSummary } from "@/lib/figma";
import { cn, formatDate } from "@/lib/utils";

/**
 * Figma preview card for the dispute interface: rendered thumbnail of the
 * file's first canvas plus version metadata, so an admin can compare the
 * disputed design against the milestone scope without leaving the page.
 *
 * Neutral Background-shade surface (card token) per the inspection-panel
 * treatment; the accent is reserved for the version metadata accents.
 */
export function FigmaPreviewCard({
  fileKey,
  summary,
  error,
}: {
  fileKey: string;
  summary: FigmaFileSummary | null;
  error?: string | null;
}) {
  const figmaUrl = `https://www.figma.com/file/${encodeURIComponent(fileKey)}`;

  return (
    <Card className="overflow-hidden border-border bg-card shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-secondary/40 px-4 py-2.5">
        <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Frame className="h-4 w-4 text-accent" aria-hidden />
          Figma design
        </span>
        <a
          href={figmaUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline"
        >
          Open <ExternalLink className="h-3 w-3" aria-hidden />
        </a>
      </div>

      {error ? (
        <CardContent className="py-8 text-center">
          <p className="text-sm text-muted-foreground">{error}</p>
        </CardContent>
      ) : summary ? (
        <CardContent className="space-y-3 pt-4">
          <div className="overflow-hidden rounded-md border border-border bg-background/50">
            {summary.thumbnailUrl ? (
              <img
                src={summary.thumbnailUrl}
                alt={`Figma thumbnail of ${summary.name}`}
                className="h-auto w-full"
                loading="lazy"
              />
            ) : (
              <div className="flex h-36 items-center justify-center text-sm text-muted-foreground">
                No preview render available
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <p className="truncate text-sm font-medium text-foreground" title={summary.name}>
              {summary.name}
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              <dt className="text-muted-foreground">Version</dt>
              <dd className="truncate font-mono text-foreground/80" title={summary.version ?? undefined}>
                {summary.version ?? "—"}
              </dd>
              <dt className="text-muted-foreground">Last modified</dt>
              <dd className="text-foreground/80">{formatDate(summary.lastModified)}</dd>
              <dt className="text-muted-foreground">File key</dt>
              <dd className="truncate font-mono text-foreground/80" title={fileKey}>
                {fileKey}
              </dd>
            </dl>
          </div>
        </CardContent>
      ) : null}
    </Card>
  );
}

/** Letter tile used when the milestone has no Figma file attached. */
export function FigmaPreviewPlaceholder({ note }: { note: string }) {
  return (
    <Card className="border-dashed bg-background/40">
      <CardContent className={cn("flex flex-col items-center gap-2 py-8 text-center")}>
        <Frame className="h-6 w-6 text-muted-foreground" aria-hidden />
        <p className="text-sm text-muted-foreground">{note}</p>
      </CardContent>
    </Card>
  );
}
