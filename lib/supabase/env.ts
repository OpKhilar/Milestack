export function isSupabaseConfigured() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export const NOT_CONFIGURED_ERROR =
  "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local (see .env.example).";

/**
 * The service role key powers trusted server contexts only (Razorpay order
 * creation, payment verification, webhooks) — the browser never sees it.
 */
export function isServiceRoleConfigured() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export const SERVICE_ROLE_NOT_CONFIGURED_ERROR =
  "This action needs the service role key. Set SUPABASE_SERVICE_ROLE_KEY in .env.local (see .env.example).";
