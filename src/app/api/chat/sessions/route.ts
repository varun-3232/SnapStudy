import { createServerSupabase } from "@/lib/supabase/server";
import { requireVerifiedApi } from "@/lib/supabase/auth-helpers";

export async function GET() {
  const auth = await requireVerifiedApi();
  if (auth.error) return auth.error;

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("chat_sessions")
    .select("*")
    .eq("user_id", auth.profile.id)
    .order("updated_at", { ascending: false })
    .limit(40);

  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  return Response.json({ sessions: data ?? [] });
}

export async function POST(request: Request) {
  const auth = await requireVerifiedApi();
  if (auth.error) return auth.error;

  const body = (await request.json().catch(() => ({}))) as {
    subjectId?: string | null;
    title?: string;
  };

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("chat_sessions")
    .insert({
      user_id: auth.profile.id,
      subject_id: body.subjectId || null,
      title: body.title?.trim() || "New Study Chat",
    })
    .select("*")
    .single();

  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  return Response.json({ session: data }, { status: 201 });
}

export async function DELETE(request: Request) {
  const auth = await requireVerifiedApi();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const sessionId = searchParams.get("sessionId");
  if (!sessionId) {
    return Response.json({ error: "sessionId required" }, { status: 400 });
  }

  const supabase = await createServerSupabase();
  const { error } = await supabase
    .from("chat_sessions")
    .delete()
    .eq("id", sessionId)
    .eq("user_id", auth.profile.id);

  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  return Response.json({ deleted: true });
}
