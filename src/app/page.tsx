import { createServerSupabase } from "@/lib/supabase/server";
import { requireVerifiedPage } from "@/lib/supabase/auth-helpers";
import { ChatWorkspace } from "@/components/ChatWorkspace";
import type { ChatSession, Subject } from "@/types/database";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ prompt?: string; subjectId?: string }>;
}) {
  const profile = await requireVerifiedPage();
  const params = await searchParams;
  const supabase = await createServerSupabase();

  const [{ data: subjects }, { data: sessions }] = await Promise.all([
    supabase
      .from("subjects")
      .select("*, syllabus_units(*)")
      .order("code", { ascending: true }),
    supabase
      .from("chat_sessions")
      .select("*")
      .eq("user_id", profile.id)
      .order("updated_at", { ascending: false })
      .limit(30),
  ]);

  return (
    <ChatWorkspace
      profile={profile}
      subjects={(subjects as Subject[]) ?? []}
      initialSessions={(sessions as ChatSession[]) ?? []}
      initialPrompt={params.prompt ?? ""}
      initialSubjectId={params.subjectId ?? ""}
    />
  );
}
