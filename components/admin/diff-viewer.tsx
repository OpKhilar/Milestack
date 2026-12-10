import { Fragment } from "react";
import { ExternalLink } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { DiffFile, DiffHunk, DiffLine } from "@/lib/github";
import { cn } from "@/lib/utils";

/**
 * Side-by-side commit diff viewer for the dispute interface.
 *
 * GitHub hands us unified diffs; we pair each deletion run with the addition
 * run that follows it so the admin sees old | new columns aligned row by row.
 *
 * SURFACE: the panel and its hunk beds are neutral shades of Background
 * #F5DABF (card / background tokens) — no brand tint on the chrome, so the
 * Primary/Accent diff lines and the dispute status tags carry all the color.
 */

const MAX_FILES = 25;
const MAX_ROWS_PER_FILE = 400;

/** One visual row: the old-side line and the new-side line (either may pad). */
interface SideRow {
  left: DiffLine | null;
  right: DiffLine | null;
}

function pairRows(lines: DiffLine[]): SideRow[] {
  const rows: SideRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.type === "del" || line.type === "add") {
      const dels: DiffLine[] = [];
      const adds: DiffLine[] = [];
      while (i < lines.length && lines[i].type === "del") dels.push(lines[i++]);
      while (i < lines.length && lines[i].type === "add") adds.push(lines[i++]);
      const count = Math.max(dels.length, adds.length);
      for (let k = 0; k < count; k++) {
        rows.push({ left: dels[k] ?? null, right: adds[k] ?? null });
      }
    } else {
      rows.push({ left: line, right: line });
      i += 1;
    }
  }
  return rows;
}

const FILE_BADGE: Record<DiffFile["status"], { label: string; variant: "default" | "accent" | "secondary" | "outline" }> = {
  added: { label: "Added", variant: "accent" },
  removed: { label: "Removed", variant: "default" },
  renamed: { label: "Renamed", variant: "outline" },
  modified: { label: "Modified", variant: "secondary" },
  changed: { label: "Changed", variant: "secondary" },
};

function DiffCell({ line, side }: { line: DiffLine | null; side: "old" | "new" }) {
  if (!line) {
    return (
      <div
        aria-hidden
        className={cn(
          "min-h-6 border-r border-border",
          side === "old" ? "bg-primary/[0.04]" : "bg-accent/[0.04]"
        )}
      />
    );
  }
  const sign = line.type === "add" ? "+" : line.type === "del" ? "−" : " ";
  return (
    <div
      className={cn(
        "flex min-h-6 min-w-0 border-r border-border",
        line.type === "add" && "bg-accent-tint-soft",
        line.type === "del" && "bg-primary/10",
        line.type === "meta" && "bg-secondary/50 italic text-muted-foreground"
      )}
    >
      <span className="w-10 shrink-0 select-none border-r border-border/60 px-1.5 text-right text-[10px] leading-6 text-muted-foreground/70 tabular-nums">
        {side === "old" ? line.oldNo ?? "" : line.newNo ?? ""}
      </span>
      <span
        className={cn(
          "w-4 shrink-0 select-none text-center text-xs leading-6",
          line.type === "add" && "text-accent",
          line.type === "del" && "text-primary"
        )}
      >
        {sign}
      </span>
      <code className="whitespace-pre px-2 text-xs leading-6 text-foreground/85">
        {line.text || " "}
      </code>
    </div>
  );
}

function HunkBlock({ hunk }: { hunk: DiffHunk }) {
  const rows = pairRows(hunk.lines);
  return (
    <div className="overflow-hidden rounded-md border border-border/70">
      <div className="truncate border-b border-border/70 bg-secondary/60 px-3 py-1 font-mono text-[11px] text-muted-foreground">
        {hunk.header}
      </div>
      <div className="grid grid-cols-2 bg-background/50">
        {rows.slice(0, MAX_ROWS_PER_FILE).map((row, idx) => (
          <Fragment key={idx}>
            <DiffCell line={row.left} side="old" />
            <DiffCell line={row.right} side="new" />
          </Fragment>
        ))}
      </div>
    </div>
  );
}

function FileBlock({ file, prUrl }: { file: DiffFile; prUrl: string | null }) {
  const badge = FILE_BADGE[file.status] ?? FILE_BADGE.modified;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 break-all text-xs font-semibold text-foreground">
          {file.previousFilename && (
            <span className="text-muted-foreground">{file.previousFilename} → </span>
          )}
          {file.filename}
        </code>
        <Badge variant={badge.variant} className="text-[10px]">
          {badge.label}
        </Badge>
        <span className="text-[11px] tabular-nums text-accent">+{file.additions}</span>
        <span className="text-[11px] tabular-nums text-primary">−{file.deletions}</span>
      </div>
      {file.hunks.length > 0 ? (
        <div className="space-y-2">
          {file.hunks.map((hunk, idx) => (
            <HunkBlock key={idx} hunk={hunk} />
          ))}
        </div>
      ) : (
        <p className="rounded-md border border-dashed border-border bg-background/40 px-3 py-2 text-xs text-muted-foreground">
          {file.status === "added" && "New file — nothing to compare against."}
          {file.status === "removed" && "File deleted in this pull request."}
          {!["added", "added"].includes(file.status) &&
            !file.patch &&
            (prUrl ? (
              <>
                GitHub omitted the inline patch (binary or oversized file) —{" "}
                <a
                  href={prUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-primary underline-offset-2 hover:underline"
                >
                  view on GitHub <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
              </>
            ) : (
              "GitHub omitted the inline patch (binary or oversized file)."
            ))}
        </p>
      )}
    </div>
  );
}

export function DiffViewer({
  files,
  prUrl,
}: {
  files: DiffFile[];
  prUrl: string | null;
}) {
  const shown = files.slice(0, MAX_FILES);
  return (
    <div className="space-y-5">
      {shown.map((file) => (
        <FileBlock key={file.filename} file={file} prUrl={prUrl} />
      ))}
      {files.length > shown.length && (
        <p className="text-xs text-muted-foreground">
          Showing the first {shown.length} of {files.length} changed files
          {prUrl && (
            <>
              {" — "}
              <a
                href={prUrl}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-primary underline-offset-2 hover:underline"
              >
                view the full diff on GitHub
              </a>
            </>
          )}
          .
        </p>
      )}
    </div>
  );
}

/** Neutral empty state for milestones with no attached pull request. */
export function DiffViewerEmpty({ reason, prUrl }: { reason: string; prUrl?: string | null }) {
  return (
    <Card className="border-dashed bg-background/40">
      <CardContent className="py-10 text-center">
        <p className="text-sm text-muted-foreground">{reason}</p>
        {prUrl && (
          <a
            href={prUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-2 hover:underline"
          >
            Open the pull request on GitHub <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        )}
      </CardContent>
    </Card>
  );
}

/** Panel wrapper so every inspection surface shares one neutral treatment. */
export function InspectionPanel({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("border-border bg-card shadow-sm", className)}>
      <CardHeader className="border-b border-border/70 bg-secondary/40">
        <CardTitle className="text-lg">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="pt-5">{children}</CardContent>
    </Card>
  );
}
