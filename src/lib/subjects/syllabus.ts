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

  if (units.length === 0) return;

  const embedded = await Promise.allSettled(
    units.map(async (unit) => {
      const syllabusText = `Syllabus - ${subject.code} ${subject.name} | Unit ${unit.unit_number}: ${unit.title}. Topics: ${(unit.topics ?? []).join(", ")}`;
      const embedding = await embedText(syllabusText);
      return {
        source_type: "syllabus" as const,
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
      };
    })
  );

  const chunkRows = embedded
    .filter(
      (res): res is PromiseFulfilledResult<{
        source_type: "syllabus";
        source_id: string;
        subject_id: string;
        unit_id: string;
        content: string;
        metadata: { subject_name: string; unit_number: number; unit_title: string };
        embedding: number[];
      }> => res.status === "fulfilled"
    )
    .map((res) => res.value);

  if (chunkRows.length > 0) {
    await admin.from("document_chunks").insert(chunkRows);
  }
}
