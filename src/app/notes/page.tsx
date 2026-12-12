import { createServerSupabase } from "@/lib/supabase/server";
import { requireVerifiedPage } from "@/lib/supabase/auth-helpers";
import { NotesBrowser } from "@/components/NotesBrowser";
import type { Lecture, Subject } from "@/types/database";

export default async function NotesPage() {
  const profile = await requireVerifiedPage();
  const supabase = await createServerSupabase();

  const isModerator =
    profile.role === "note_taker" || profile.role === "admin";

  let lecturesQuery = supabase
    .from("lectures")
    .select("*, subject:subjects(*), unit:syllabus_units(*)")
    .order("lecture_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (!isModerator) {
    lecturesQuery = lecturesQuery.eq("status", "published");
  }

  const [{ data: subjects }, { data: lectures }] = await Promise.all([
    supabase
      .from("subjects")
      .select("*, syllabus_units(*)")
      .order("code", { ascending: true }),
    lecturesQuery,
  ]);

  const sortedSubjects = ((subjects as Subject[]) ?? []).map((s) => ({
    ...s,
    syllabus_units: [...(s.syllabus_units ?? [])].sort(
      (a, b) => a.unit_number - b.unit_number
    ),
  }));

  return (
    <NotesBrowser
      profile={profile}
      subjects={sortedSubjects}
      initialLectures={(lectures as Lecture[]) ?? []}
    />
  );
}
