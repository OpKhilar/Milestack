import type { User } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";

/** Returns the authenticated Supabase user or null (cookie session). */
export async function getCurrentUser(): Promise<User | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}
