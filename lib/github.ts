import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * GitHub helpers for the dispute-resolution interface.
 *
 * The webhook route (app/api/webhooks/github) owns signature verification;
 * this module owns REST reads: PR metadata + the unified diff of its changed
 * files, parsed into hunks so the admin page can render a true side-by-side
 * view (before | after) without a diff library.
 *
 * Auth: optional GITHUB_TOKEN (classic PAT with repo read scope). Without it
 * public repos still work (60 req/h rate limit per IP); private repos return
 * a friendly error from fetchPrDiff.
 */

export function verifyGitHubSignature(rawBody: string, header: string | null) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret || !header) return false;
  const expected = `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(header, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

const GITHUB_API = "https://api.github.com";

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "milestack-dispute-view",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

export interface PullRequestMeta {
  number: number;
  title: string;
  state: string;
  merged: boolean;
  author: string | null;
  baseRef: string | null;
  headRef: string | null;
  changedFiles: number;
  additions: number;
  deletions: number;
  url: string;
  /** Null when the PR can't be read (private repo without a token, 404…). */
  error?: string;
}

export async function fetchPullRequestMeta(input: {
  owner: string;
  repo: string;
  number: number;
}): Promise<PullRequestMeta | null> {
  try {
    const res = await fetch(
      `${GITHUB_API}/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(
        input.repo
      )}/pulls/${input.number}`,
      { headers: githubHeaders(), cache: "no-store" }
    );
    if (!res.ok) return null;
    const pr = await res.json();
    return {
      number: pr.number,
      title: pr.title ?? "",
      state: pr.state ?? "unknown",
      merged: pr.merged === true,
      author: pr.user?.login ?? null,
      baseRef: pr.base?.ref ?? null,
      headRef: pr.head?.ref ?? null,
      changedFiles: pr.changed_files ?? 0,
      additions: pr.additions ?? 0,
      deletions: pr.deletions ?? 0,
      url: pr.html_url ?? "",
    };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * Unified-diff parsing (enough of the format for side-by-side render)
 * ------------------------------------------------------------------ */

export type DiffLineType = "context" | "add" | "del" | "meta";

export interface DiffLine {
  type: DiffLineType;
  /** Line content WITHOUT the +/-/space prefix. */
  text: string;
  oldNo: number | null;
  newNo: number | null;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  newStart: number;
  lines: DiffLine[];
}

export interface DiffFile {
  filename: string;
  previousFilename: string | null;
  status: "added" | "removed" | "modified" | "renamed" | "changed";
  additions: number;
  deletions: number;
  patch: string | null;
  hunks: DiffHunk[];
}

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * Parses a GitHub unified diff (`patch` field) into numbered hunks. Binary
 * files and >300KB diffs arrive without a patch — callers get an empty hunks
 * array and can show a fallback link.
 */
export function parseUnifiedDiff(patch: string | null): DiffHunk[] {
  if (!patch) return [];
  const hunks: DiffHunk[] = [];
  let current: DiffHunk | null = null;
  let oldNo = 0;
  let newNo = 0;

  for (const raw of patch.split("\n")) {
    const headerMatch = HUNK_RE.exec(raw);
    if (headerMatch) {
      oldNo = parseInt(headerMatch[1], 10);
      newNo = parseInt(headerMatch[3], 10);
      current = {
        header: raw,
        oldStart: oldNo,
        newStart: newNo,
        lines: [],
      };
      hunks.push(current);
      continue;
    }
    if (!current) continue;

    const marker = raw.charAt(0);
    const text = raw.slice(1);
    if (marker === "+") {
      current.lines.push({ type: "add", text, oldNo: null, newNo });
      newNo += 1;
    } else if (marker === "-") {
      current.lines.push({ type: "del", text, oldNo, newNo: null });
      oldNo += 1;
    } else if (marker === "\\") {
      // "\ No newline at end of file"
      current.lines.push({ type: "meta", text: raw, oldNo: null, newNo: null });
    } else {
      // Context line (leading space, or empty tail line).
      current.lines.push({
        type: "context",
        text: raw.startsWith(" ") ? text : raw,
        oldNo,
        newNo,
      });
      oldNo += 1;
      newNo += 1;
    }
  }
  return hunks;
}

/**
 * Full diff payload for the dispute viewer: PR metadata plus every changed
 * file with parsed hunks. `truncated` marks the case where GitHub withheld a
 * patch (binary/large files) — the UI links out to github.com instead.
 */
export async function fetchPullRequestDiff(input: {
  owner: string;
  repo: string;
  number: number;
}): Promise<DiffFile[]> {
  const res = await fetch(
    `${GITHUB_API}/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(
      input.repo
    )}/pulls/${input.number}/files?per_page=100`,
    { headers: githubHeaders(), cache: "no-store" }
  );
  if (!res.ok) {
    throw new Error(
      res.status === 404
        ? "GitHub returned 404 for this pull request (private repo? set GITHUB_TOKEN)."
        : res.status === 403 || res.status === 429
          ? "GitHub rate limit reached — try again shortly or set GITHUB_TOKEN."
          : `GitHub API error (HTTP ${res.status}).`
    );
  }

  const files = (await res.json()) as Array<{
    filename: string;
    previous_filename?: string;
    status: string;
    additions: number;
    deletions: number;
    patch?: string;
  }>;

  return files.map((f) => ({
    filename: f.filename,
    previousFilename: f.previous_filename ?? null,
    status: (["added", "removed", "renamed", "modified"].includes(f.status)
      ? f.status
      : "changed") as DiffFile["status"],
    additions: f.additions ?? 0,
    deletions: f.deletions ?? 0,
    patch: f.patch ?? null,
    hunks: parseUnifiedDiff(f.patch ?? null),
  }));
}
