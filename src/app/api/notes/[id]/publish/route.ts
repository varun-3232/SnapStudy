import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireNoteTakerApi } from "@/lib/supabase/auth-helpers";
import { chunkMarkdown, embedText } from "@/lib/gemini/client";
import type { DiagramDescription } from "@/types/database";

export const maxDuration = 60;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireNoteTakerApi();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as {
    title?: string;
    unit_id?: string | null;
    summary_md?: string;
    transcript_md?: string;
    lecture_date?: string;
  };

  const admin = createAdminSupabase();

  const { data: updated, error: updateErr } = await admin
    .from("lectures")
    .update({
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.unit_id !== undefined ? { unit_id: body.unit_id } : {}),
      ...(body.summary_md !== undefined ? { summary_md: body.summary_md } : {}),
      ...(body.transcript_md !== undefined ? { transcript_md: body.transcript_md } : {}),
      ...(body.lecture_date !== undefined ? { lecture_date: body.lecture_date } : {}),
      status: "published",
      published_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("*, subject:subjects(name, code)")
    .single();

  if (updateErr || !updated) {
    return Response.json(
      { error: updateErr?.message ?? "Lecture not found" },
      { status: 404 }
    );
  }

  // Re-index chunks cleanly
  await admin
    .from("document_chunks")
    .delete()
    .eq("source_type", "lecture")
    .eq("source_id", id);

  const diagrams = (updated.diagram_descriptions as DiagramDescription[]) ?? [];
  const diagramText =
    diagrams.length > 0
      ? "\n\nDiagrams on Handwritten Pages:\n" +
        diagrams
          .map((d) => `- Page ${d.page_number} (${d.title}): ${d.description}`)
          .join("\n")
      : "";

  const fullIndexText = `# ${updated.title} (${updated.lecture_date})\n\n## Summary\n${updated.summary_md}\n\n## Lecture Transcript\n${updated.transcript_md}${diagramText}`;
  const chunks = chunkMarkdown(fullIndexText, 1200);

  const subjectMeta = updated.subject as { name?: string; code?: string } | null;

  const embeddings = await Promise.all(chunks.map((chunk) => embedText(chunk)));
  if (embeddings.length > 0) {
    await admin.from("document_chunks").insert(
      chunks.map((chunk, i) => ({
        source_type: "lecture",
        source_id: updated.id,
        subject_id: updated.subject_id,
        unit_id: updated.unit_id,
        content: chunk,
        metadata: {
          title: updated.title,
          lecture_date: updated.lecture_date,
          subject_name: subjectMeta?.name ?? "",
          subject_code: subjectMeta?.code ?? "",
          chunk_index: i,
        },
        embedding: embeddings[i],
      }))
    );
  }

  return Response.json({ lecture: updated, indexedChunks: chunks.length });
}
