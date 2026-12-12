import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireNoteTakerApi } from "@/lib/supabase/auth-helpers";
import { TERMINAL_FAILURE_STATUSES } from "@/lib/gemini/ingest-notes";
import {
  finalizePyqFromOutput,
  startPyqIngestionJob,
} from "@/lib/gemini/ingest-pyq";
import { cleanupGeminiFiles } from "@/lib/gemini/media";
import {
  downloadStagingFiles,
  type DownloadedMediaFile,
  type UploadedFileRef,
} from "@/lib/supabase/storage";
import type { Subject, SyllabusUnit } from "@/types/database";

export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await requireNoteTakerApi();
  if (auth.error) return auth.error;

  const contentType = request.headers.get("content-type") ?? "";
  let overrideSubjectId: string | null = null;
  let overrideYear: number | null = null;
  let overrideExamType: string | null = null;
  let uploadedRefs: UploadedFileRef[] = [];
  let formFiles: File[] = [];

  if (contentType.includes("application/json")) {
    const body = (await request.json().catch(() => ({}))) as {
      subjectId?: string | null;
      year?: string | number | null;
      examType?: string | null;
      uploadedFiles?: UploadedFileRef[];
    };
    overrideSubjectId = body.subjectId ? String(body.subjectId) : null;
    overrideYear = body.year ? Number(body.year) : null;
    overrideExamType = body.examType ? String(body.examType) : null;
    uploadedRefs = body.uploadedFiles ?? [];
  } else {
    const formData = await request.formData();
    overrideSubjectId = String(formData.get("subjectId") ?? "") || null;
    const yearRaw = String(formData.get("year") ?? "");
    overrideYear = yearRaw ? Number(yearRaw) : null;
    overrideExamType = String(formData.get("examType") ?? "") || null;
    formFiles = formData
      .getAll("files")
      .filter((f): f is File => f instanceof File && f.size > 0);
  }

  if (uploadedRefs.length === 0 && formFiles.length === 0) {
    return Response.json(
      { error: "Please upload at least one PYQ PDF or image" },
      { status: 400 }
    );
  }

  const admin = createAdminSupabase();
  const { data: subjectsData, error: subjErr } = await admin
    .from("subjects")
    .select("*, syllabus_units(*)");

  if (subjErr || !subjectsData || subjectsData.length === 0) {
    return Response.json(
      { error: "Configure at least one subject in Studio before uploading PYQs" },
      { status: 400 }
    );
  }

  const subjects = subjectsData as (Subject & { syllabus_units?: SyllabusUnit[] })[];

  let mediaFiles: DownloadedMediaFile[];
  try {
    mediaFiles =
      uploadedRefs.length > 0
        ? await downloadStagingFiles(
            admin,
            "pyq-pdfs",
            auth.profile.id,
            uploadedRefs
          )
        : await Promise.all(
            formFiles.map(async (file) => ({
              buffer: Buffer.from(await file.arrayBuffer()),
              mimeType: file.type || "application/pdf",
              fileName: file.name || "pyq.pdf",
            }))
          );
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Failed to load uploaded files" },
      { status: 400 }
    );
  }

  const { interaction, geminiFileNames } = await startPyqIngestionJob({
    files: mediaFiles.map((e) => ({
      buffer: e.buffer,
      mimeType: e.mimeType,
      fileName: e.fileName,
    })),
    subjects,
    overrideSubjectId,
    overrideYear,
    overrideExamType,
  });

  if (interaction.status === "completed") {
    try {
      const result = await finalizePyqFromOutput(
        admin,
        {
          userId: auth.profile.id,
          subjects,
          overrideSubjectId,
          overrideYear,
          overrideExamType,
          primaryFile: mediaFiles[0],
          extraStagingPaths: mediaFiles
            .slice(1)
            .map((f) => f.storagePath)
            .filter((p): p is string => Boolean(p)),
        },
        interaction.output_text
      );
      return Response.json({ status: "completed", ...result }, { status: 201 });
    } finally {
      await cleanupGeminiFiles(geminiFileNames);
    }
  }

  if (TERMINAL_FAILURE_STATUSES.has(interaction.status ?? "")) {
    await cleanupGeminiFiles(geminiFileNames);
    return Response.json(
      { error: `Gemini PYQ processing failed (${interaction.status})` },
      { status: 500 }
    );
  }

  return Response.json(
    {
      status: "processing",
      interactionId: interaction.id,
      uploadedFiles: uploadedRefs,
      overrideSubjectId,
      overrideYear,
      overrideExamType,
      geminiFileNames,
    },
    { status: 202 }
  );
}
