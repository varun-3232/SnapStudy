import type { SupabaseClient } from "@supabase/supabase-js";
import { GEMINI_FAST_MODEL, getGeminiClient, parseStructuredOutput } from "./client";
import { cleanupGeminiFiles, prepareGeminiMediaParts } from "./media";
import type { DiagramDescription, SyllabusUnit } from "@/types/database";

export interface NoteFileInput {
  buffer?: Buffer;
  base64?: string;
  mimeType: string;
  fileName: string;
}

export interface ParsedLectureNotes {
  title: string;
  matched_unit_number: number | null;
  summary_md: string;
  transcript_md: string;
  key_formulas: string[];
  diagram_descriptions: DiagramDescription[];
}

export const TERMINAL_FAILURE_STATUSES = new Set([
  "failed",
  "cancelled",
  "incomplete",
  "budget_exceeded",
]);

export async function startHandwrittenNotesJob(params: {
  files: NoteFileInput[];
  subjectName: string;
  subjectCode: string;
  lectureDate: string;
  syllabusUnits: SyllabusUnit[];
}) {
  const ai = getGeminiClient();

  const unitGuide =
    params.syllabusUnits.length > 0
      ? params.syllabusUnits
          .map(
            (u) =>
              `Unit ${u.unit_number}: ${u.title} (Topics: ${u.topics.join(", ") || "N/A"})`
          )
          .join("\n")
      : "No syllabus units configured.";

  const prompt = `You are an expert academic assistant helping university classmates digitize handwritten lecture notes.

Subject: ${params.subjectCode} - ${params.subjectName}
Lecture Date: ${params.lectureDate}

Syllabus Units for matching:
${unitGuide}

Instructions:
1. Carefully read all uploaded handwritten note pages (or PDF) in order.
2. Produce a clean, well-structured Markdown **summary_md** tailored for an absent classmate (include: Overview, Key Concepts, Step-by-Step Examples/Derivations, and Important Takeaways).
3. Produce a faithful, cleaned-up **transcript_md** preserving the full lecture flow.
4. Format all mathematical equations, symbols, and formulas in valid LaTeX/KaTeX syntax using $...$ for inline math and $$...$$ on separate lines for block equations.
5. Extract key standalone formulas into **key_formulas** (each as a clean LaTeX string without outer $ delimiters).
6. For any hand-drawn diagrams, circuits, graphs, or flowcharts, add an entry in **diagram_descriptions** explaining what is drawn and noting the 1-indexed page_number so classmates know which original photo to inspect.
7. Pick the best **matched_unit_number** from the syllabus units above, or null if none fit.
8. Generate a concise, descriptive **title** for this lecture.`;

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
            title: { type: "string" },
            matched_unit_number: { type: ["integer", "null"] },
            summary_md: { type: "string" },
            transcript_md: { type: "string" },
            key_formulas: { type: "array", items: { type: "string" } },
            diagram_descriptions: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  page_number: { type: "integer" },
                  title: { type: "string" },
                  description: { type: "string" },
                },
                required: ["page_number", "title", "description"],
              },
            },
          },
          required: [
            "title",
            "matched_unit_number",
            "summary_md",
            "transcript_md",
            "key_formulas",
            "diagram_descriptions",
          ],
        },
      },
    });

    return { interaction, geminiFileNames: uploadedNames };
  } catch (err) {
    await cleanupGeminiFiles(uploadedNames);
    throw err;
  }
}

export async function finalizeLectureFromOutput(
  admin: SupabaseClient,
  lectureId: string,
  outputText: string | null | undefined
) {
  const parsed = parseStructuredOutput<ParsedLectureNotes>(outputText);

  const { data: existingLecture, error: lecFetchErr } = await admin
    .from("lectures")
    .select("id, subject_id")
    .eq("id", lectureId)
    .single();

  if (lecFetchErr || !existingLecture) {
    throw new Error(lecFetchErr?.message ?? "Draft lecture not found");
  }

  const { data: units } = await admin
    .from("syllabus_units")
    .select("*")
    .eq("subject_id", existingLecture.subject_id)
    .order("unit_number", { ascending: true });

  const syllabusUnits = (units as SyllabusUnit[]) ?? [];
  const matchedUnit = parsed.matched_unit_number
    ? syllabusUnits.find((u) => u.unit_number === parsed.matched_unit_number)
    : undefined;

  const { data: lecture, error: updateErr } = await admin
    .from("lectures")
    .update({
      unit_id: matchedUnit?.id ?? null,
      title: parsed.title,
      summary_md: parsed.summary_md,
      transcript_md: parsed.transcript_md,
      key_formulas: parsed.key_formulas ?? [],
      diagram_descriptions: parsed.diagram_descriptions ?? [],
      updated_at: new Date().toISOString(),
    })
    .eq("id", lectureId)
    .select("*, subject:subjects(*), unit:syllabus_units(*), assets:lecture_assets(*)")
    .single();

  if (updateErr || !lecture) {
    throw new Error(updateErr?.message ?? "Failed to update draft lecture");
  }

  const assets = [...(lecture.assets ?? [])].sort(
    (a, b) => a.page_order - b.page_order
  );
  const assetsWithUrls = await Promise.all(
    assets.map(async (asset) => {
      const { data: signed } = await admin.storage
        .from("notes-media")
        .createSignedUrl(asset.storage_path, 3600);
      return { ...asset, signed_url: signed?.signedUrl };
    })
  );

  return { ...lecture, assets: assetsWithUrls };
}
