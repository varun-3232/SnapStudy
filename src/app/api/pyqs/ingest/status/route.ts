import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireNoteTakerApi } from "@/lib/supabase/auth-helpers";
import { getGeminiClient } from "@/lib/gemini/client";
import { TERMINAL_FAILURE_STATUSES } from "@/lib/gemini/ingest-notes";
import { finalizePyqFromOutput } from "@/lib/gemini/ingest-pyq";
import { cleanupGeminiFiles } from "@/lib/gemini/media";
import type { UploadedFileRef } from "@/lib/supabase/storage";
import type { Subject, SyllabusUnit } from "@/types/database";

export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await requireNoteTakerApi();
  if (auth.error) return auth.error;

  const body = (await request.json().catch(() => ({}))) as {
    interactionId?: string;
    uploadedFiles?: UploadedFileRef[];
    overrideSubjectId?: string | null;
    overrideYear?: number | null;
    overrideExamType?: string | null;
    geminiFileNames?: string[];
  };

  if (!body.interactionId || !body.uploadedFiles?.length) {
    return Response.json(
      { error: "Missing interactionId or uploadedFiles" },
      { status: 400 }
    );
  }

  const expectedPrefix = `staging/${auth.profile.id}/`;
  for (const ref of body.uploadedFiles) {
    if (
      !ref.storagePath ||
      !ref.storagePath.startsWith(expectedPrefix) ||
      ref.storagePath.includes("..")
    ) {
      return Response.json(
        { error: "Invalid uploaded file path" },
        { status: 400 }
      );
    }
  }

  const ai = getGeminiClient();
  const interaction = await ai.interactions.get(body.interactionId);

  if (interaction.status === "completed") {
    const admin = createAdminSupabase();
    try {
      const { data: subjectsData, error: subjErr } = await admin
        .from("subjects")
        .select("*, syllabus_units(*)");

      if (subjErr || !subjectsData || subjectsData.length === 0) {
        throw new Error("No subjects configured");
      }

      const subjects = subjectsData as (Subject & {
        syllabus_units?: SyllabusUnit[];
      })[];

      const result = await finalizePyqFromOutput(
        admin,
        {
          userId: auth.profile.id,
          subjects,
          overrideSubjectId: body.overrideSubjectId ?? null,
          overrideYear: body.overrideYear ?? null,
          overrideExamType: body.overrideExamType ?? null,
          primaryFile: body.uploadedFiles[0],
          extraStagingPaths: body.uploadedFiles
            .slice(1)
            .map((f) => f.storagePath),
        },
        interaction.output_text
      );

      return Response.json({ status: "completed", ...result });
    } finally {
      await cleanupGeminiFiles(body.geminiFileNames);
    }
  }

  if (TERMINAL_FAILURE_STATUSES.has(interaction.status ?? "")) {
    await cleanupGeminiFiles(body.geminiFileNames);
    return Response.json(
      { error: `Gemini PYQ processing failed (${interaction.status})` },
      { status: 500 }
    );
  }

  return Response.json({ status: "processing" });
}
