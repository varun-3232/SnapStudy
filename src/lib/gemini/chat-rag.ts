import { GEMINI_CHAT_MODEL, embedText, getGeminiClient } from "./client";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { ChatCitation } from "@/types/database";

interface MatchedChunk {
  id: string;
  source_type: "lecture" | "pyq" | "syllabus";
  source_id: string;
  subject_id: string;
  unit_id: string | null;
  content: string;
  metadata: Record<string, unknown>;
  similarity: number;
}

interface TopCluster {
  id: string;
  canonical_question: string;
  topic_tag: string;
  frequency_count: number;
  years_appeared: number[];
  avg_marks: number | null;
}

export async function buildRagContext(params: {
  query: string;
  subjectId?: string | null;
}) {
  const admin = createAdminSupabase();
  const queryEmbedding = await embedText(params.query);

  const { data: chunks } = await admin.rpc("match_document_chunks", {
    query_embedding: queryEmbedding,
    filter_subject_id: params.subjectId || null,
    match_count: 8,
  });

  const matchedChunks = (chunks as MatchedChunk[]) ?? [];

  let clustersQuery = admin
    .from("question_clusters")
    .select(
      "id, canonical_question, topic_tag, frequency_count, years_appeared, avg_marks"
    )
    .order("frequency_count", { ascending: false })
    .limit(12);

  if (params.subjectId) {
    clustersQuery = clustersQuery.eq("subject_id", params.subjectId);
  }

  const { data: topClusters } = await clustersQuery;
  const clusters = (topClusters as TopCluster[]) ?? [];

  const citations: ChatCitation[] = [];
  const contextBlocks: string[] = [];

  matchedChunks.forEach((chunk, idx) => {
    const citeIndex = idx + 1;
    const meta = chunk.metadata ?? {};
    const subjectName = String(meta.subject_name ?? "Class Material");

    let label = `Source ${citeIndex}`;
    let dateOrYear = "";

    if (chunk.source_type === "lecture") {
      dateOrYear = String(meta.lecture_date ?? "");
      const title = String(meta.title ?? "Lecture Note");
      label = `Note: ${title}${dateOrYear ? ` (${dateOrYear})` : ""}`;
    } else if (chunk.source_type === "pyq") {
      dateOrYear = String(meta.year ?? "");
      const examType = String(meta.exam_type ?? "PYQ").toUpperCase();
      label = `PYQ: ${dateOrYear} ${examType}`;
    } else {
      label = `Syllabus: ${subjectName}`;
    }

    citations.push({
      index: citeIndex,
      source_type: chunk.source_type,
      source_id: chunk.source_id,
      label,
      snippet: chunk.content.slice(0, 220),
      subject_name: subjectName,
      date_or_year: dateOrYear,
    });

    contextBlocks.push(`[${citeIndex}] (${label})\n${chunk.content}`);
  });

  const pyqSummaryBlock =
    clusters.length > 0
      ? clusters
          .map(
            (c, i) =>
              `${i + 1}. [${c.topic_tag}] (Asked ${c.frequency_count}x in years: ${c.years_appeared.join(", ")}${c.avg_marks ? `, ~${c.avg_marks} marks` : ""}) — ${c.canonical_question}`
          )
          .join("\n")
      : "No PYQ papers uploaded yet for this filter.";

  return {
    citations,
    retrievedContextText:
      contextBlocks.length > 0
        ? contextBlocks.join("\n\n---\n\n")
        : "No matching class notes or PYQ chunks were found.",
    pyqFrequencyText: pyqSummaryBlock,
  };
}

export async function streamExamPrepChat(params: {
  history: { role: "user" | "assistant"; content_md: string }[];
  userMessage: string;
  subjectLabel: string;
  retrievedContextText: string;
  pyqFrequencyText: string;
}) {
  const ai = getGeminiClient();

  const systemInstruction = `You are ClassMind AI, a Claude-inspired study assistant built for a college class.
Active Subject Scope: ${params.subjectLabel}

CORE GROUNDING RULES:
1. Prioritize the retrieved Class Notes and PYQ context provided in the prompt.
2. Whenever you use information from a retrieved source, cite it inline like [1], [2], etc., matching the numbered sources provided.
3. If the student asks about exam preparation, important topics, or repeated questions, use the PYQ Frequency Leaderboard data to highlight exact repeat counts and years appeared.
4. MISSING NOTES RULE: If a concept or PYQ topic is NOT covered in the uploaded Class Notes context, you MUST explicitly include a clear notice such as:
   > **Note:** This topic wasn't found in the uploaded class notes — here is a general exam-ready explanation:
   before giving a concise, accurate explanation. Never pretend general knowledge came from the professor's notes.
5. Format equations cleanly using LaTeX ($...$ inline, $$...$$ block) and keep explanations crisp, structured, and exam-focused.`;

  const historyDigest =
    params.history.length > 0
      ? params.history
          .slice(-6)
          .map((m) => `${m.role === "user" ? "Student" : "Assistant"}: ${m.content_md}`)
          .join("\n\n")
      : "None";

  const fullPrompt = `### Recent Conversation
${historyDigest}

### Retrieved Class Notes & PYQ Excerpts
${params.retrievedContextText}

### PYQ Frequency Leaderboard (Most Repeated Questions)
${params.pyqFrequencyText}

### Current Student Question
${params.userMessage}`;

  return ai.interactions.create({
    model: GEMINI_CHAT_MODEL,
    system_instruction: systemInstruction,
    input: fullPrompt,
    store: false,
    stream: true,
  });
}
