import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireNoteTakerApi } from "@/lib/supabase/auth-helpers";
import { parsePyqDocument, storeAndClusterPyqQuestions } from "@/lib/gemini/ingest-pyq";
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

  const parsed = await parsePyqDocument({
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

  const matchedSubject =
    (overrideSubjectId ? subjects.find((s) => s.id === overrideSubjectId) : undefined) ??
    subjects.find(
      (s) => s.code.toLowerCase() === parsed.detected_subject_code.toLowerCase()
    ) ??
    subjects[0];

  const finalYear = overrideYear || parsed.year || new Date().getFullYear();
  const finalExamType = (overrideExamType || parsed.exam_type || "endsem") as
    | "midsem"
    | "endsem"
    | "quiz"
    | "other";

  const firstFile = mediaFiles[0];
  const safeFileName = (firstFile.fileName || "pyq.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
  const storagePath = `${matchedSubject.code}/${finalYear}-${finalExamType}-${Date.now()}-${safeFileName}`;

  let moved = false;
  if (firstFile.storagePath) {
    const { error: moveErr } = await admin.storage
      .from("pyq-pdfs")
      .move(firstFile.storagePath, storagePath);
    moved = !moveErr;
  }
  if (!moved) {
    await admin.storage
      .from("pyq-pdfs")
      .upload(storagePath, firstFile.buffer, {
        contentType: firstFile.mimeType,
        upsert: true,
      });
  }

  // Clean up any extra staging files beyond the primary stored file
  const extraStagingPaths = mediaFiles
    .slice(1)
    .map((f) => f.storagePath)
    .filter((p): p is string => Boolean(p));
  if (extraStagingPaths.length > 0) {
    await admin.storage.from("pyq-pdfs").remove(extraStagingPaths);
  }

  const { data: paper, error: paperErr } = await admin
    .from("pyq_papers")
    .insert({
      subject_id: matchedSubject.id,
      uploaded_by: auth.profile.id,
      year: finalYear,
      exam_type: finalExamType,
      title: parsed.title || `${finalYear} ${finalExamType.toUpperCase()}`,
      storage_path: storagePath,
      status: "published",
    })
    .select("*")
    .single();

  if (paperErr || !paper) {
    return Response.json(
      { error: paperErr?.message ?? "Failed to create PYQ paper record" },
      { status: 500 }
    );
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

  return Response.json(
    {
      paper,
      subject: { id: matchedSubject.id, code: matchedSubject.code, name: matchedSubject.name },
      stats,
    },
    { status: 201 }
  );
}
