import type { User } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";

/**
 * Admin gate for /admin/* — there is no admin role in the users table (the
 * platform only models freelancer|client), so the operator allowlist lives in
 * env: ADMIN_EMAILS, a comma-separated list of email addresses. The page and
 * every admin server action call requireAdmin(), which re-checks the cookie
 * session against that list — an admin cookie cannot outlive its removal
 * from the list, and the middleware redirect is only a convenience layer.
 */

export const ADMIN_NOT_CONFIGURED_ERROR =
  "Admin access is not configured. Set ADMIN_EMAILS (comma-separated operator emails) in .env.local (see .env.example).";

/** Parsed, lowercased, de-duplicated operator list. */
export function adminEmails(): string[] {
  return Array.from(
    new Set(
      (process.env.ADMIN_EMAILS ?? "")
        .split(",")
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean)
    )
  );
}

export function isAdminConfigured() {
  return adminEmails().length > 0;
}

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return adminEmails().includes(email.trim().toLowerCase());
}

export interface AdminGateResult {
  user: User | null;
  /** Set when the session is valid but not on the allowlist. */
  forbidden: boolean;
  /** Set when no live session exists (stale cookie included). */
  unauthenticated: boolean;
}

/**
 * Verifies the cookie session AND the allowlist server-side. Used by both the
 * admin page (which redirects) and admin server actions (which return errors).
 */
export async function requireAdmin(): Promise<AdminGateResult> {
  if (!isAdminConfigured()) {
    return { user: null, forbidden: true, unauthenticated: false };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { user: null, forbidden: false, unauthenticated: true };
  if (!isAdminEmail(user.email)) {
    return { user: null, forbidden: true, unauthenticated: false };
  }
  return { user, forbidden: false, unauthenticated: false };
}
