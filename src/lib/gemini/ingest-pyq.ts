import type { SupabaseClient } from "@supabase/supabase-js";
import {
  GEMINI_FAST_MODEL,
  embedText,
  getGeminiClient,
  parseStructuredOutput,
} from "./client";
import { mapWithConcurrency } from "@/lib/async";
import { cleanupGeminiFiles, prepareGeminiMediaParts } from "./media";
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

export async function startPyqIngestionJob(params: {
  files: { buffer?: Buffer; base64?: string; mimeType: string; fileName?: string }[];
  subjects: (Subject & { syllabus_units?: SyllabusUnit[] })[];
  overrideSubjectId?: string | null;
  overrideYear?: number | null;
  overrideExamType?: string | null;
}) {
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

  const { parts: mediaParts, uploadedNames } = await prepareGeminiMediaParts(
    params.files
  );

  try {
    const interaction = await ai.interactions.create({
      model: GEMINI_FAST_MODEL,
      input: [{ type: "text", text: prompt }, ...mediaParts],
      background: true,
      store: true,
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

    return { interaction, geminiFileNames: uploadedNames };
  } catch (err) {
    await cleanupGeminiFiles(uploadedNames);
    throw err;
  }
}

export async function finalizePyqFromOutput(
  admin: SupabaseClient,
  params: {
    userId: string;
    subjects: (Subject & { syllabus_units?: SyllabusUnit[] })[];
    overrideSubjectId?: string | null;
    overrideYear?: number | null;
    overrideExamType?: string | null;
    primaryFile: { storagePath?: string; fileName: string; mimeType: string; buffer?: Buffer };
    extraStagingPaths?: string[];
  },
  outputText: string | null | undefined
) {
  const parsed = parseStructuredOutput<ParsedPyqPaper>(outputText);

  const matchedSubject =
    (params.overrideSubjectId
      ? params.subjects.find((s) => s.id === params.overrideSubjectId)
      : undefined) ??
    params.subjects.find(
      (s) => s.code.toLowerCase() === parsed.detected_subject_code.toLowerCase()
    ) ??
    params.subjects[0];

  const finalYear = params.overrideYear || parsed.year || new Date().getFullYear();
  const finalExamType = (params.overrideExamType || parsed.exam_type || "endsem") as
    | "midsem"
    | "endsem"
    | "quiz"
    | "other";

  const safeFileName = (params.primaryFile.fileName || "pyq.pdf").replace(
    /[^a-zA-Z0-9._-]/g,
    "_"
  );
  const storagePath = `${matchedSubject.code}/${finalYear}-${finalExamType}-${Date.now()}-${safeFileName}`;

  let moved = false;
  if (params.primaryFile.storagePath) {
    const { error: moveErr } = await admin.storage
      .from("pyq-pdfs")
      .move(params.primaryFile.storagePath, storagePath);
    moved = !moveErr;
  }
  if (!moved && params.primaryFile.buffer) {
    await admin.storage
      .from("pyq-pdfs")
      .upload(storagePath, params.primaryFile.buffer, {
        contentType: params.primaryFile.mimeType,
        upsert: true,
      });
  }

  if (params.extraStagingPaths && params.extraStagingPaths.length > 0) {
    await admin.storage.from("pyq-pdfs").remove(params.extraStagingPaths);
  }

  const { data: paper, error: paperErr } = await admin
    .from("pyq_papers")
    .insert({
      subject_id: matchedSubject.id,
      uploaded_by: params.userId,
      year: finalYear,
      exam_type: finalExamType,
      title: parsed.title || `${finalYear} ${finalExamType.toUpperCase()}`,
      storage_path: storagePath,
      status: "published",
    })
    .select("*")
    .single();

  if (paperErr || !paper) {
    throw new Error(paperErr?.message ?? "Failed to create PYQ paper record");
  }

  const unitMap = new Map<number, string>();
  for (const u of matchedSubject.syllabus_units ?? []) {
    unitMap.set(u.unit_number, u.id);
  }

  const stats = await storeAndClusterPyqQuestions({
    paperId: paper.id,
    subjectId: matchedSubject.id,
    subjectName: matchedSubject.name,
    year: finalYear,
    examType: finalExamType,
    questions: parsed.questions ?? [],
    unitMap,
  });

  return {
    paper,
    subject: {
      id: matchedSubject.id,
      code: matchedSubject.code,
      name: matchedSubject.name,
    },
    stats,
  };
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
  if (params.questions.length === 0) {
    return { totalQuestions: 0, matchedRepeated: 0, newClusters: 0 };
  }

  const admin = createAdminSupabase();

  // Compute embeddings, vector candidate lookups, and LLM match checks concurrently (batches of 5)
  const analyzed = await mapWithConcurrency(
    params.questions,
    5,
    async (q, idx) => {
      const embedding = await embedText(
        `${q.topic_tag}: ${q.raw_question_text}`
      );
      const unitId = q.unit_number
        ? params.unitMap.get(q.unit_number) ?? null
        : null;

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

      return { idx, q, embedding, unitId, matchedId };
    }
  );

  const matchedItems = analyzed.filter((item) => item.matchedId !== null);
  const unmatchedItems = analyzed.filter((item) => item.matchedId === null);

  // Batch-update matched clusters (grouping if multiple questions hit the same cluster)
  const uniqueMatchedIds = Array.from(
    new Set(matchedItems.map((item) => item.matchedId!))
  );
  if (uniqueMatchedIds.length > 0) {
    const { data: existingRows } = await admin
      .from("question_clusters")
      .select("id, frequency_count, years_appeared, avg_marks")
      .in("id", uniqueMatchedIds);

    const existingMap = new Map(
      (existingRows ?? []).map((row) => [row.id as string, row])
    );
    const groupedByCluster = new Map<string, typeof matchedItems>();
    for (const item of matchedItems) {
      const cid = item.matchedId!;
      const list = groupedByCluster.get(cid) ?? [];
      list.push(item);
      groupedByCluster.set(cid, list);
    }

    await Promise.all(
      Array.from(groupedByCluster.entries()).map(async ([cid, items]) => {
        const existing = existingMap.get(cid);
        if (!existing) return;

        let freq = Number(existing.frequency_count ?? 1);
        let avgMarks: number | null =
          existing.avg_marks != null ? Number(existing.avg_marks) : null;

        for (const item of items) {
          freq += 1;
          if (item.q.marks != null) {
            avgMarks =
              avgMarks != null
                ? Number(
                    ((avgMarks * (freq - 1) + item.q.marks) / freq).toFixed(2)
                  )
                : item.q.marks;
          }
        }

        const nextYears = Array.from(
          new Set<number>([...(existing.years_appeared ?? []), params.year])
        ).sort((a, b) => a - b);

        await admin
          .from("question_clusters")
          .update({
            frequency_count: freq,
            years_appeared: nextYears,
            avg_marks: avgMarks,
            updated_at: new Date().toISOString(),
          })
          .eq("id", cid);
      })
    );
  }

  // Batch-insert all new question clusters in one roundtrip
  const clusterIdByIdx = new Map<number, string>();
  for (const item of matchedItems) {
    clusterIdByIdx.set(item.idx, item.matchedId!);
  }

  if (unmatchedItems.length > 0) {
    const { data: createdClusters, error: clusterErr } = await admin
      .from("question_clusters")
      .insert(
        unmatchedItems.map((item) => ({
          subject_id: params.subjectId,
          unit_id: item.unitId,
          canonical_question: item.q.raw_question_text,
          topic_tag: item.q.topic_tag,
          frequency_count: 1,
          years_appeared: [params.year],
          avg_marks: item.q.marks,
          embedding: item.embedding,
        }))
      )
      .select("id");

    if (
      clusterErr ||
      !createdClusters ||
      createdClusters.length !== unmatchedItems.length
    ) {
      throw new Error(
        `Failed to create question clusters: ${clusterErr?.message ?? "mismatch"}`
      );
    }

    unmatchedItems.forEach((item, i) => {
      clusterIdByIdx.set(item.idx, createdClusters[i].id as string);
    });
  }

  // Batch-insert pyq_questions and document_chunks in parallel
  const questionRows = analyzed.map(({ idx, q }) => ({
    paper_id: params.paperId,
    cluster_id: clusterIdByIdx.get(idx)!,
    question_number: q.question_number,
    raw_question_text: q.raw_question_text,
    marks: q.marks,
    has_diagram: q.has_diagram,
  }));

  const chunkRows = analyzed.map(({ idx, q, unitId, embedding }) => ({
    source_type: "pyq" as const,
    source_id: params.paperId,
    subject_id: params.subjectId,
    unit_id: unitId,
    content: `[PYQ ${params.year} ${params.examType.toUpperCase()} - ${q.topic_tag}] Q${q.question_number}${q.marks ? ` (${q.marks} marks)` : ""}: ${q.raw_question_text}`,
    metadata: {
      subject_name: params.subjectName,
      year: params.year,
      exam_type: params.examType,
      topic_tag: q.topic_tag,
      cluster_id: clusterIdByIdx.get(idx)!,
    },
    embedding,
  }));

  await Promise.all([
    admin.from("pyq_questions").insert(questionRows),
    admin.from("document_chunks").insert(chunkRows),
  ]);

  return {
    totalQuestions: params.questions.length,
    matchedRepeated: matchedItems.length,
    newClusters: unmatchedItems.length,
  };
}
