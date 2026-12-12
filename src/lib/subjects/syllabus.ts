import type { SupabaseClient } from "@supabase/supabase-js";
import { embedText } from "@/lib/gemini/client";

export interface SyllabusUnitInput {
  id?: string;
  unit_number: number;
  title: string;
  topics: string[];
}

export async function indexSyllabusUnits(
  admin: SupabaseClient,
  subject: { id: string; code: string; name: string },
  units: { id: string; unit_number: number; title: string; topics: string[] | null }[]
) {
  await admin
    .from("document_chunks")
    .delete()
    .eq("source_type", "syllabus")
    .eq("source_id", subject.id);

  for (const unit of units) {
    const syllabusText = `Syllabus - ${subject.code} ${subject.name} | Unit ${unit.unit_number}: ${unit.title}. Topics: ${(unit.topics ?? []).join(", ")}`;
    try {
      const embedding = await embedText(syllabusText);
      await admin.from("document_chunks").insert({
        source_type: "syllabus",
        source_id: subject.id,
        subject_id: subject.id,
        unit_id: unit.id,
        content: syllabusText,
        metadata: {
          subject_name: subject.name,
          unit_number: unit.unit_number,
          unit_title: unit.title,
        },
        embedding,
      });
    } catch {
      // Non-fatal if embedding fails on creation/update
    }
  }
}
