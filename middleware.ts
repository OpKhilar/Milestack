import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const AUTH_ROUTES = ["/auth/login", "/auth/signup"];

/**
 * 1. Refreshes the Supabase auth session cookies on every request so Server
 *    Actions and Route Handlers always have a valid session under RLS.
 * 2. Protects /dashboard/* and /projects/* (the contract generator) —
 *    unauthenticated users are redirected to login, and authenticated users
 *    are bounced off the auth pages to their dashboard. /contract/* is public.
 */
export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Without Supabase env there is no session to check; pages render their own
  // setup notices instead.
  if (!url || !anonKey) return response;

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  // IMPORTANT: getUser() revalidates the JWT; do not remove.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname, search } = request.nextUrl;
  // /contract/* stays public (clients fund without an account).
  // /admin/* is operator-only — the layout re-checks the ADMIN_EMAILS
  // allowlist server-side; this redirect just keeps anon traffic out early.
  const isProtected =
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/projects") ||
    pathname.startsWith("/admin");
  const isAuthRoute = AUTH_ROUTES.some((r) => pathname.startsWith(r));

  // Signed out and heading somewhere private -> login, preserving the target.
  if (!user && isProtected) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/auth/login";
    loginUrl.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(loginUrl);
  }

  // Signed in and on an auth page -> skip straight to the right dashboard.
  if (user && isAuthRoute) {
    const role = user.user_metadata?.role as string | undefined;
    const dashboardUrl = request.nextUrl.clone();
    dashboardUrl.pathname =
      role === "client" ? "/dashboard/client" : "/dashboard/freelancer";
    dashboardUrl.search = "";
    return NextResponse.redirect(dashboardUrl);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
