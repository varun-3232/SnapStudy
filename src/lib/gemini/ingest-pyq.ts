import {
  GEMINI_CHAT_MODEL,
  GEMINI_FAST_MODEL,
  embedText,
  getGeminiClient,
  parseStructuredOutput,
} from "./client";
import { prepareGeminiMediaParts } from "./media";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Subject, SyllabusUnit } from "@/types/database";

export interface ExtractedPyqQuestion {
  question_number: string;
  raw_question_text: string;
  marks: number | null;
  unit_number: number | null;
  topic_tag: string;
  has_diagram: boolean;
}

export interface ParsedPyqPaper {
  detected_subject_code: string;
  year: number;
  exam_type: "midsem" | "endsem" | "quiz" | "other";
  title: string;
  questions: ExtractedPyqQuestion[];
}

export async function parsePyqDocument(params: {
  files: { buffer?: Buffer; base64?: string; mimeType: string; fileName?: string }[];
  subjects: (Subject & { syllabus_units?: SyllabusUnit[] })[];
  overrideSubjectId?: string | null;
  overrideYear?: number | null;
  overrideExamType?: string | null;
}): Promise<ParsedPyqPaper> {
  const ai = getGeminiClient();

  const subjectCatalog = params.subjects
    .map((s) => {
      const units = (s.syllabus_units ?? [])
        .map((u) => `Unit ${u.unit_number}: ${u.title}`)
        .join("; ");
      return `- Code: "${s.code}" | Name: "${s.name}" | Units: [${units || "None"}]`;
    })
    .join("\n");

  const prompt = `You are parsing a Previous Year Question Paper (PYQ) for a university class.

Available Subjects in this class:
${subjectCatalog}

${params.overrideSubjectId ? `User selected subject ID override; still confirm subject code from the catalog.` : ""}
${params.overrideYear ? `Year hint: ${params.overrideYear}` : ""}
${params.overrideExamType ? `Exam type hint: ${params.overrideExamType}` : ""}

Instructions:
1. Identify which subject from the catalog this question paper belongs to and return its exact **detected_subject_code**.
2. Extract the exam **year** (4-digit integer, default to ${new Date().getFullYear()} if unreadable) and **exam_type** ("midsem" | "endsem" | "quiz" | "other").
3. Generate a clean **title** (e.g., "2024 End-Sem Exam").
4. Extract every individual question (split multi-part questions like 1(a), 1(b) if they test distinct concepts, or keep together if tightly coupled).
5. Use valid LaTeX ($...$) for any math symbols/equations inside **raw_question_text**.
6. Assign each question its **marks** (or null), best matching **unit_number** from that subject's syllabus (or null), a short **topic_tag** (2-5 words, e.g., "Dijkstra Algorithm", "Normalization"), and **has_diagram** boolean.`;

  const { parts: mediaParts, cleanup } = await prepareGeminiMediaParts(params.files);

  try {
    const interaction = await ai.interactions.create({
      model: GEMINI_CHAT_MODEL,
      input: [{ type: "text", text: prompt }, ...mediaParts],
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            detected_subject_code: { type: "string" },
            year: { type: "integer" },
            exam_type: { type: "string", enum: ["midsem", "endsem", "quiz", "other"] },
            title: { type: "string" },
            questions: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  question_number: { type: "string" },
                  raw_question_text: { type: "string" },
                  marks: { type: ["number", "null"] },
                  unit_number: { type: ["integer", "null"] },
                  topic_tag: { type: "string" },
                  has_diagram: { type: "boolean" },
                },
                required: [
                  "question_number",
                  "raw_question_text",
                  "marks",
                  "unit_number",
                  "topic_tag",
                  "has_diagram",
                ],
              },
            },
          },
          required: ["detected_subject_code", "year", "exam_type", "title", "questions"],
        },
      },
    });

    return parseStructuredOutput<ParsedPyqPaper>(interaction.output_text);
  } finally {
    await cleanup();
  }
}

interface CandidateCluster {
  id: string;
  canonical_question: string;
  topic_tag: string;
  frequency_count: number;
  years_appeared: number[];
  similarity: number;
}

async function verifyClusterMatch(
  newQuestion: string,
  candidates: CandidateCluster[]
): Promise<string | null> {
  if (candidates.length === 0) return null;

  const ai = getGeminiClient();
  const candidateList = candidates
    .map((c, idx) => `${idx + 1}. [id=${c.id}] ${c.canonical_question}`)
    .join("\n");

  const interaction = await ai.interactions.create({
    model: GEMINI_FAST_MODEL,
    input: `Determine if this new exam question asks essentially the SAME core question/concept as any existing question cluster below (even if worded differently).

New Question: "${newQuestion}"

Existing Clusters:
${candidateList}

Return matched_cluster_id as the matching cluster's id if it is genuinely the same repeated exam question, or null if it is a distinct question.`,
    store: false,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          matched_cluster_id: { type: ["string", "null"] },
        },
        required: ["matched_cluster_id"],
      },
    },
  });

  const parsed = parseStructuredOutput<{ matched_cluster_id: string | null }>(
    interaction.output_text
  );

  if (
    parsed.matched_cluster_id &&
    candidates.some((c) => c.id === parsed.matched_cluster_id)
  ) {
    return parsed.matched_cluster_id;
  }
  return null;
}

export async function storeAndClusterPyqQuestions(params: {
  paperId: string;
  subjectId: string;
  subjectName: string;
  year: number;
  examType: string;
  questions: ExtractedPyqQuestion[];
  unitMap: Map<number, string>;
}): Promise<{ totalQuestions: number; matchedRepeated: number; newClusters: number }> {
  const admin = createAdminSupabase();
  let matchedRepeated = 0;
  let newClusters = 0;

  for (const q of params.questions) {
    const embedding = await embedText(`${q.topic_tag}: ${q.raw_question_text}`);
    const unitId = q.unit_number ? params.unitMap.get(q.unit_number) ?? null : null;

    const { data: candidates } = await admin.rpc("match_question_clusters", {
      query_embedding: embedding,
      filter_subject_id: params.subjectId,
      match_threshold: 0.78,
      match_count: 3,
    });

    const matchedId = await verifyClusterMatch(
      q.raw_question_text,
      (candidates as CandidateCluster[]) ?? []
    );

    let clusterId: string;

    if (matchedId) {
      matchedRepeated += 1;
      clusterId = matchedId;

      const { data: existing } = await admin
        .from("question_clusters")
        .select("frequency_count, years_appeared, avg_marks")
        .eq("id", matchedId)
        .single();

      if (existing) {
        const nextFreq = (existing.frequency_count ?? 1) + 1;
        const yearsSet = new Set<number>([
          ...(existing.years_appeared ?? []),
          params.year,
        ]);
        const nextYears = Array.from(yearsSet).sort((a, b) => a - b);

        let nextAvgMarks = existing.avg_marks;
        if (q.marks != null) {
          nextAvgMarks =
            existing.avg_marks != null
              ? Number(
                  (
                    (Number(existing.avg_marks) * (nextFreq - 1) + q.marks) /
                    nextFreq
                  ).toFixed(2)
                )
              : q.marks;
        }

        await admin
          .from("question_clusters")
          .update({
            frequency_count: nextFreq,
            years_appeared: nextYears,
            avg_marks: nextAvgMarks,
            updated_at: new Date().toISOString(),
          })
          .eq("id", matchedId);
      }
    } else {
      newClusters += 1;
      const { data: createdCluster, error: clusterErr } = await admin
        .from("question_clusters")
        .insert({
          subject_id: params.subjectId,
          unit_id: unitId,
          canonical_question: q.raw_question_text,
          topic_tag: q.topic_tag,
          frequency_count: 1,
          years_appeared: [params.year],
          avg_marks: q.marks,
          embedding,
        })
        .select("id")
        .single();

      if (clusterErr || !createdCluster) {
        throw new Error(`Failed to create question cluster: ${clusterErr?.message}`);
      }
      clusterId = createdCluster.id;
    }

    await admin.from("pyq_questions").insert({
      paper_id: params.paperId,
      cluster_id: clusterId,
      question_number: q.question_number,
      raw_question_text: q.raw_question_text,
      marks: q.marks,
      has_diagram: q.has_diagram,
    });

    await admin.from("document_chunks").insert({
      source_type: "pyq",
      source_id: params.paperId,
      subject_id: params.subjectId,
      unit_id: unitId,
      content: `[PYQ ${params.year} ${params.examType.toUpperCase()} - ${q.topic_tag}] Q${q.question_number}${q.marks ? ` (${q.marks} marks)` : ""}: ${q.raw_question_text}`,
      metadata: {
        subject_name: params.subjectName,
        year: params.year,
        exam_type: params.examType,
        topic_tag: q.topic_tag,
        cluster_id: clusterId,
      },
      embedding,
    });
  }

  return {
    totalQuestions: params.questions.length,
    matchedRepeated,
    newClusters,
  };
}
