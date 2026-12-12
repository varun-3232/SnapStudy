import { createServerSupabase } from "@/lib/supabase/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { resolveEmailRole } from "@/lib/supabase/auth-helpers";

export async function POST(request: Request) {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as { inviteCode?: string };
  const provided = (body.inviteCode ?? "").trim();
  const expected = (process.env.CLASS_INVITE_CODE ?? "").trim();

  if (!expected) {
    return Response.json(
      { error: "CLASS_INVITE_CODE is not configured on the server" },
      { status: 500 }
    );
  }

  if (provided !== expected) {
    return Response.json({ error: "Invalid class invite code" }, { status: 403 });
  }

  const admin = createAdminSupabase();
  const assigned = await resolveEmailRole(admin, user.email ?? "");

  const { data: updated, error } = await admin
    .from("profiles")
    .update({
      is_verified: true,
      ...(assigned ? { role: assigned.role } : {}),
    })
    .eq("id", user.id)
    .select("*")
    .single();

  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  return Response.json({ profile: updated });
}
