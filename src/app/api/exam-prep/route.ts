import { createServerSupabase } from "@/lib/supabase/server";
import { requireVerifiedApi } from "@/lib/supabase/auth-helpers";
import { fetchExamPrepData } from "@/lib/exam-prep";

export async function GET(request: Request) {
  const auth = await requireVerifiedApi();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const subjectId = searchParams.get("subjectId");

  const supabase = await createServerSupabase();
  try {
    const data = await fetchExamPrepData(supabase, subjectId);
    return Response.json(data);
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Failed to load exam prep data" },
      { status: 500 }
    );
  }
}
