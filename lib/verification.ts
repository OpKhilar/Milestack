/**
 * Verification-target parsing + validation, shared by the contract wizard
 * (client component) and the server actions so both enforce identical rules.
 *
 * The two most common freelancer mistakes are pasting a full GitHub PR URL
 * into the "repository owner" box, and pasting a whole Figma file URL where
 * the file key belongs. Rather than rejecting the paste, we parse it.
 */

export interface GithubTarget {
  owner: string;
  repo: string;
  number: number;
}

/** Matches a full PR URL: https://github.com/{owner}/{repo}/pull/{number} */
const GITHUB_PR_URL_RE =
  /^https?:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)/i;

/** Matches "owner/repo#123" or "owner/repo" fragments people paste. */
const GITHUB_SHORTHAND_RE = /^([^/\s#]+)\/([^/\s#]+)(?:#(\d+))?$/;

/** Bare GitHub slug characters — rejects pasted URLs in the owner/repo boxes. */
const GITHUB_SLUG_RE = /^[A-Za-z0-9._-]+$/;

/**
 * Extracts owner/repo/number from anything a freelancer is likely to paste:
 * a full pull-request URL, an "owner/repo#12" shorthand, or null when the
 * input doesn't look like any of those (plain slugs are handled by the
 * caller field-by-field).
 */
export function parseGithubPrInput(
  value: string
): Partial<GithubTarget> | null {
  const trimmed = value.trim();
  const url = GITHUB_PR_URL_RE.exec(trimmed);
  if (url) {
    return { owner: url[1], repo: url[2], number: parseInt(url[3], 10) };
  }
  const shorthand = GITHUB_SHORTHAND_RE.exec(trimmed);
  if (shorthand) {
    return {
      owner: shorthand[1],
      repo: shorthand[2],
      number: shorthand[3] ? parseInt(shorthand[3], 10) : undefined,
    };
  }
  return null;
}

/**
 * A GitHub PR milestone needs owner + repo + PR number before it can ever
 * verify — the webhook matches on exactly those three values. Returns an
 * error message, or null when the target is complete and well-formed.
 */
export function validateGithubTarget(input: {
  owner: string;
  repo: string;
  prNumber: number | undefined | null;
}): string | null {
  const owner = input.owner.trim();
  const repo = input.repo.trim();
  if (!owner || !repo) {
    return "GitHub milestones need the repository owner AND name (e.g. acme-corp / marketing-site).";
  }
  if (!GITHUB_SLUG_RE.test(owner) || !GITHUB_SLUG_RE.test(repo)) {
    return "Repository owner/name must be plain GitHub names — paste the full pull request URL into a single field instead.";
  }
  if (!input.prNumber || !Number.isInteger(input.prNumber) || input.prNumber < 1) {
    return "GitHub milestones need the pull request number (the # in the PR URL). Without it, merge verification can never trigger.";
  }
  return null;
}

/** Matches a Figma file URL (both /file/ and /design/ layouts). */
const FIGMA_URL_RE =
  /^https?:\/\/(?:www\.)?figma\.com\/(?:file|design|proto)\/([A-Za-z0-9]+)(?:\/|$|\?)/i;

/** Figma file keys are alphanumeric, typically 15–30+ chars. */
const FIGMA_KEY_RE = /^[A-Za-z0-9]{10,100}$/;

/**
 * Extracts a Figma file key from a pasted URL or bare key. Returns null when
 * the input doesn't look like anything Figma — the caller shows a hint.
 */
export function parseFigmaFileKey(value: string): string | null {
  const trimmed = value.trim();
  const url = FIGMA_URL_RE.exec(trimmed);
  if (url) return url[1];
  if (FIGMA_KEY_RE.test(trimmed)) return trimmed;
  return null;
}

/**
 * A Figma milestone is unverifiable without a valid file key (the API check
 * and the admin preview both fetch by key). Returns an error or null.
 */
export function validateFigmaTarget(fileKey: string): string | null {
  const key = fileKey.trim();
  if (!key) {
    return "Figma milestones need the file key — open the design, copy the URL, and paste it here.";
  }
  if (!FIGMA_KEY_RE.test(key)) {
    return "That doesn't look like a Figma file key. Paste the full design URL (figma.com/file/…) or the key itself.";
  }
  return null;
}
