import { NextResponse, type NextRequest } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/** Exchanges the OAuth code for a session, then routes the user by role. */
export async function GET(request: NextRequest) {
  const { searchParams, origin: reqOrigin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next");
  const safeNext =
    next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  const errorParam = searchParams.get("error");

  if (errorParam) {
    return NextResponse.redirect(
      `${reqOrigin}/auth/login?error=${encodeURIComponent(errorParam)}`
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.redirect(`${reqOrigin}/auth/login`);
  }

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      const requested = searchParams.get("role");
      const role =
        requested === "client" || requested === "freelancer"
          ? requested
          : (data.user?.user_metadata?.role as string | undefined);

      // OAuth signups skip the form's role picker, so the chosen role rides
      // along in ?role=. Persist it to both places the app reads (metadata
      // for middleware, users.role for dashboards/RLS). Best-effort: a failed
      // profile update must not block the sign-in itself. RLS permits this
      // via the users_update_self policy.
      if (
        (requested === "client" || requested === "freelancer") &&
        data.user
      ) {
        if (data.user.user_metadata?.role !== requested) {
          await supabase.auth.updateUser({ data: { role: requested } });
        }
        await supabase
          .from("users")
          .update({ role: requested })
          .eq("id", data.user.id)
          .neq("role", requested);
      }

      const destination =
        safeNext !== "/dashboard"
          ? safeNext
          : role === "client"
            ? "/dashboard/client"
            : "/dashboard/freelancer";
      return NextResponse.redirect(`${reqOrigin}${destination}`);
    }
  }

  return NextResponse.redirect(
    `${reqOrigin}/auth/login?error=${encodeURIComponent("Could not complete sign-in.")}`
  );
}
