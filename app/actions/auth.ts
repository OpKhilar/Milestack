"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { NOT_CONFIGURED_ERROR, isSupabaseConfigured } from "@/lib/supabase/env";

export interface AuthState {
  error: string | null;
  message: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function origin() {
  const h = await headers();
  const host = h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? "http";
  return `${proto}://${host}`;
}

/** Where to send a user after auth, based on their profile role. */
async function dashboardForRole(role: string | undefined, next?: string) {
  if (next && next.startsWith("/") && !next.startsWith("//")) return next;
  return role === "client" ? "/dashboard/client" : "/dashboard/freelancer";
}

export async function loginWithEmail(
  _prev: AuthState,
  formData: FormData
): Promise<AuthState> {
  if (!isSupabaseConfigured()) return { error: NOT_CONFIGURED_ERROR, message: null };

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "");

  if (!EMAIL_RE.test(email)) return { error: "Enter a valid email address.", message: null };
  if (password.length < 8) return { error: "Password must be at least 8 characters.", message: null };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: error.message, message: null };

  const role = data.user?.user_metadata?.role as string | undefined;
  redirect(await dashboardForRole(role, next));
}

export async function signUpWithEmail(
  _prev: AuthState,
  formData: FormData
): Promise<AuthState> {
  if (!isSupabaseConfigured()) return { error: NOT_CONFIGURED_ERROR, message: null };

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const fullName = String(formData.get("fullName") ?? "").trim();
  const role = String(formData.get("role") ?? "freelancer");
  const githubUsername = String(formData.get("githubUsername") ?? "").trim();
  const next = String(formData.get("next") ?? "");

  if (!EMAIL_RE.test(email)) return { error: "Enter a valid email address.", message: null };
  if (password.length < 8) return { error: "Password must be at least 8 characters.", message: null };
  if (!fullName) return { error: "Enter your full name.", message: null };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        role: role === "client" ? "client" : "freelancer",
        full_name: fullName,
        github_username: githubUsername || undefined,
      },
      emailRedirectTo: `${await origin()}/auth/callback?next=${encodeURIComponent(next || "/dashboard")}`,
    },
  });
  if (error) return { error: error.message, message: null };

  // If email confirmation is off, a session comes back immediately.
  if (data.session) {
    redirect(await dashboardForRole(data.user?.user_metadata?.role, next));
  }

  return {
    error: null,
    message: "Check your inbox to confirm your email, then sign in.",
  };
}

type OAuthProvider = "github" | "google";

/**
 * Shared OAuth entry point (GitHub, Google). Carries `next` and the signup
 * `role` picker through the redirect so OAuth signups don't all land as
 * "freelancer" — the callback applies the role after the exchange.
 */
async function startOAuth(provider: OAuthProvider, formData?: FormData): Promise<void> {
  if (!isSupabaseConfigured()) {
    redirect(`/auth/login?error=${encodeURIComponent(NOT_CONFIGURED_ERROR)}`);
  }

  const next = String(formData?.get("next") ?? "");
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  const role = String(formData?.get("role") ?? "");

  const callback = new URL("/auth/callback", await origin());
  callback.searchParams.set("next", safeNext);
  if (role === "client" || role === "freelancer") {
    callback.searchParams.set("role", role);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: callback.toString() },
  });
  if (error || !data.url) {
    redirect(
      `/auth/login?error=${encodeURIComponent(error?.message ?? `${provider} sign-in failed`)}`
    );
  }
  redirect(data.url);
}

export async function signInWithGitHub(formData?: FormData): Promise<void> {
  await startOAuth("github", formData);
}

export async function signInWithGoogle(formData?: FormData): Promise<void> {
  await startOAuth("google", formData);
}

export async function signOut(): Promise<void> {
  if (!isSupabaseConfigured()) redirect("/auth/login");
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/auth/login");
}

/* ------------------------------------------------------------------ *
 * Profile / payout settings (Settings → Payouts)
 * ------------------------------------------------------------------ */

export interface ProfileState {
  error: string | null;
  message: string | null;
}

/** Mirrors the users_update_guard VPA check in migration 00003. */
const UPI_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;
/** GitHub's own username rules (letters, digits, single hyphens, ≤39 chars). */
const GITHUB_USERNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

function friendlyProfileError(raw: string): string {
  if (raw.includes("Invalid UPI ID")) {
    return "That UPI ID isn't a valid VPA — expected something like name@bank.";
  }
  if (raw.includes("role")) {
    return "Only your name, GitHub username and UPI ID can be edited here.";
  }
  return raw;
}

/**
 * Saves the signed-in user's contact + payout details. The UPI VPA is where
 * Route transfers land on release — payouts read it server-side (service
 * role), so it must be right before work starts, not after approval.
 * RLS scopes the update to the caller's own row; the 00003 guard rejects
 * identity fields and re-validates the VPA.
 */
export async function updatePayoutProfile(
  _prev: ProfileState,
  formData: FormData
): Promise<ProfileState> {
  if (!isSupabaseConfigured()) {
    return { error: NOT_CONFIGURED_ERROR, message: null };
  }

  const fullName = String(formData.get("fullName") ?? "").trim();
  const githubUsername = String(formData.get("githubUsername") ?? "").trim();
  const upiId = String(formData.get("upiId") ?? "").trim();

  if (fullName.length > 120) {
    return { error: "Name is too long (120 characters max).", message: null };
  }
  if (githubUsername && !GITHUB_USERNAME_RE.test(githubUsername)) {
    return {
      error: "That doesn't look like a GitHub username (letters, digits and single hyphens).",
      message: null,
    };
  }
  if (upiId && !UPI_RE.test(upiId)) {
    return {
      error: "That UPI ID isn't a valid VPA — expected something like name@bank.",
      message: null,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated. Sign in first.", message: null };

  const { error } = await supabase
    .from("users")
    .update({
      full_name: fullName || null,
      github_username: githubUsername || null,
      upi_id: upiId || null,
    })
    .eq("id", user.id); // enforced again by RLS

  if (error) return { error: friendlyProfileError(error.message), message: null };

  return {
    error: null,
    message: upiId
      ? "Payout details saved — future releases transfer to this UPI ID."
      : "Details saved. Add a UPI ID before your first release so payouts can be sent.",
  };
}
