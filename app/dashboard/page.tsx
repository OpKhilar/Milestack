import { redirect } from "next/navigation";

import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

/** Sends the signed-in user to the dashboard matching their profile role. */
export default async function DashboardIndex() {
  if (!isSupabaseConfigured()) redirect("/auth/login");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/auth/login?next=/dashboard");

  const { data: profile } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  const role = profile?.role ?? (user.user_metadata?.role as string) ?? "freelancer";
  redirect(role === "client" ? "/dashboard/client" : "/dashboard/freelancer");
}
