import { createServerSupabase } from "@/lib/supabase/server";
import { requireVerifiedPage } from "@/lib/supabase/auth-helpers";
import { fetchExamPrepData } from "@/lib/exam-prep";
import { ExamPrepDashboard } from "@/components/ExamPrepDashboard";
import type { Subject } from "@/types/database";

export default async function ExamPrepPage() {
  const profile = await requireVerifiedPage();
  const supabase = await createServerSupabase();

  const { data: subjectsData } = await supabase
    .from("subjects")
    .select("*, syllabus_units(*)")
    .order("code", { ascending: true });

  const subjects = (subjectsData as Subject[]) ?? [];
  const defaultSubjectId = subjects[0]?.id ?? "";
  const initialData = await fetchExamPrepData(supabase, defaultSubjectId);

  return (
    <ExamPrepDashboard
      profile={profile}
      subjects={subjects}
      initialSubjectId={defaultSubjectId}
      initialData={initialData}
    />
  );
}
