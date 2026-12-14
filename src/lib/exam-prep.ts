import type { SupabaseClient } from "@supabase/supabase-js";
import type { QuestionCluster } from "@/types/database";

export interface HighYieldUnit {
  unit_id: string;
  unit_number: number;
  title: string;
  appearances: number;
  totalMarks: number;
}

export interface PyqPaperItem {
  id: string;
  year: number;
  exam_type: string;
  title: string;
  subject?: { id: string; code: string; name: string };
}

export interface ExamPrepData {
  clusters: QuestionCluster[];
  papers: PyqPaperItem[];
  highYieldUnits: HighYieldUnit[];
}

export async function fetchExamPrepData(
  supabase: SupabaseClient,
  subjectId?: string | null
): Promise<ExamPrepData> {
  let clustersQuery = supabase
    .from("question_clusters")
    .select(
      `
      *,
      unit:syllabus_units(id, unit_number, title),
      examples:pyq_questions(
        id,
        raw_question_text,
        marks,
        question_number,
        paper:pyq_papers(year, exam_type)
      )
    `
    )
    .order("frequency_count", { ascending: false })
    .order("updated_at", { ascending: false });

  if (subjectId) {
    clustersQuery = clustersQuery.eq("subject_id", subjectId);
  }

  let papersQuery = supabase
    .from("pyq_papers")
    .select("*, subject:subjects(id, code, name)")
    .order("year", { ascending: false });

  if (subjectId) {
    papersQuery = papersQuery.eq("subject_id", subjectId);
  }

  const [{ data: clusters, error: cErr }, { data: papers, error: pErr }] =
    await Promise.all([clustersQuery, papersQuery]);

  if (cErr || pErr) {
    throw new Error(
      cErr?.message ?? pErr?.message ?? "Failed to load exam prep data"
    );
  }

  const normalizedClusters = (clusters ?? []).map((c) => ({
    ...c,
    examples: (c.examples ?? []).map(
      (ex: {
        id: string;
        raw_question_text: string;
        marks: number | null;
        question_number: string;
        paper?: { year?: number; exam_type?: string } | null;
      }) => ({
        id: ex.id,
        raw_question_text: ex.raw_question_text,
        marks: ex.marks,
        question_number: ex.question_number,
        year: ex.paper?.year ?? 0,
        exam_type: ex.paper?.exam_type ?? "endsem",
      })
    ),
  })) as QuestionCluster[];

  const unitStatsMap = new Map<string, HighYieldUnit>();
  for (const cluster of normalizedClusters) {
    const unit = cluster.unit as {
      id: string;
      unit_number: number;
      title: string;
    } | null;
    if (!unit) continue;
    const prev = unitStatsMap.get(unit.id) ?? {
      unit_id: unit.id,
      unit_number: unit.unit_number,
      title: unit.title,
      appearances: 0,
      totalMarks: 0,
    };
    prev.appearances += cluster.frequency_count ?? 1;
    prev.totalMarks +=
      Number(cluster.avg_marks ?? 0) * (cluster.frequency_count ?? 1);
    unitStatsMap.set(unit.id, prev);
  }

  const highYieldUnits = Array.from(unitStatsMap.values()).sort(
    (a, b) => b.appearances - a.appearances
  );

  return {
    clusters: normalizedClusters,
    papers: (papers as PyqPaperItem[]) ?? [],
    highYieldUnits,
  };
}
