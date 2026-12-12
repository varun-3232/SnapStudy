import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireVerifiedPage } from "@/lib/supabase/auth-helpers";
import { NoteTakerStudio } from "@/components/NoteTakerStudio";
import type { Lecture, Subject } from "@/types/database";

export default async function StudioPage() {
  const profile = await requireVerifiedPage();
  if (profile.role !== "note_taker" && profile.role !== "admin") {
    redirect("/");
  }

  const supabase = await createServerSupabase();
  const [{ data: subjects }, { data: drafts }] = await Promise.all([
    supabase
      .from("subjects")
      .select("*, syllabus_units(*)")
      .order("code", { ascending: true }),
    supabase
      .from("lectures")
      .select("*")
      .eq("status", "draft")
      .order("created_at", { ascending: false }),
  ]);

  const sortedSubjects = ((subjects as Subject[]) ?? []).map((s) => ({
    ...s,
    syllabus_units: [...(s.syllabus_units ?? [])].sort(
      (a, b) => a.unit_number - b.unit_number
    ),
  }));

  return (
    <NoteTakerStudio
      profile={profile}
      initialSubjects={sortedSubjects}
      initialDrafts={(drafts as Lecture[]) ?? []}
    />
  );
}
