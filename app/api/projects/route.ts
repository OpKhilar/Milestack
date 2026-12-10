import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { NOT_CONFIGURED_ERROR, isSupabaseConfigured } from "@/lib/supabase/env";
import type { Project } from "@/lib/types";

/**
 * GET /api/projects — list projects the authenticated user belongs to.
 * RLS is the final gate; the session comes from auth cookies.
 */
export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: NOT_CONFIGURED_ERROR }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("projects")
    .select("*, milestones(*)")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ projects: data as Project[] });
}

/** POST /api/projects — create a project as the signed-in freelancer. */
export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: NOT_CONFIGURED_ERROR }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const totalAmount = Number(body?.totalAmount);

  if (title.length < 3) {
    return NextResponse.json(
      { error: "Title must be at least 3 characters." },
      { status: 400 }
    );
  }
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
    return NextResponse.json(
      { error: "totalAmount must be greater than 0." },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("projects")
    .insert({
      title,
      description: typeof body?.description === "string" ? body.description : null,
      client_email:
        typeof body?.clientEmail === "string"
          ? body.clientEmail.trim().toLowerCase()
          : null,
      total_amount: totalAmount,
      freelancer_id: user.id,
      status: "draft",
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ project: data as Project }, { status: 201 });
}
