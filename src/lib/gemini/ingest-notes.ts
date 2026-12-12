import { GEMINI_CHAT_MODEL, getGeminiClient, parseStructuredOutput } from "./client";
import type { DiagramDescription, SyllabusUnit } from "@/types/database";

export interface NoteFileInput {
  base64: string;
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

export async function parseHandwrittenNotes(params: {
  files: NoteFileInput[];
  subjectName: string;
  subjectCode: string;
  lectureDate: string;
  syllabusUnits: SyllabusUnit[];
}): Promise<ParsedLectureNotes> {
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

  const mediaParts = params.files.map((file) => {
    if (file.mimeType === "application/pdf") {
      return {
        type: "document" as const,
        data: file.base64,
        mime_type: "application/pdf" as const,
      };
    }
    return {
      type: "image" as const,
      data: file.base64,
      mime_type: file.mimeType,
    };
  });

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

  return parseStructuredOutput<ParsedLectureNotes>(interaction.output_text);
}
