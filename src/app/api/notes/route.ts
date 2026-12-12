import { createServerSupabase } from "@/lib/supabase/server";
import { requireVerifiedApi } from "@/lib/supabase/auth-helpers";

export async function GET(request: Request) {
  const auth = await requireVerifiedApi();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const subjectId = searchParams.get("subjectId");
  const unitId = searchParams.get("unitId");
  const status = searchParams.get("status");

  const supabase = await createServerSupabase();
  let query = supabase
    .from("lectures")
    .select("*, subject:subjects(id, code, name), unit:syllabus_units(id, unit_number, title)")
    .order("lecture_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (subjectId) {
    query = query.eq("subject_id", subjectId);
  }
  if (unitId) {
    query = query.eq("unit_id", unitId);
  }

  const isModerator =
    auth.profile.role === "note_taker" || auth.profile.role === "admin";
  if (isModerator && status) {
    query = query.eq("status", status);
  } else if (!isModerator) {
    query = query.eq("status", "published");
  }

  const { data, error } = await query;
  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  return Response.json({ lectures: data ?? [] });
}
