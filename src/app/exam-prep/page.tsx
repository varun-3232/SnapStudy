import { createServerSupabase } from "@/lib/supabase/server";
import { requireVerifiedPage } from "@/lib/supabase/auth-helpers";
import { ExamPrepDashboard } from "@/components/ExamPrepDashboard";
import type { Subject } from "@/types/database";

export default async function ExamPrepPage() {
  const profile = await requireVerifiedPage();
  const supabase = await createServerSupabase();

  const { data: subjects } = await supabase
    .from("subjects")
    .select("*, syllabus_units(*)")
    .order("code", { ascending: true });

  return (
    <ExamPrepDashboard
      profile={profile}
      subjects={(subjects as Subject[]) ?? []}
    />
  );
}
