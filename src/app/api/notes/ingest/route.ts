import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireNoteTakerApi } from "@/lib/supabase/auth-helpers";
import { parseHandwrittenNotes } from "@/lib/gemini/ingest-notes";
import {
  downloadStagingFiles,
  type DownloadedMediaFile,
  type UploadedFileRef,
} from "@/lib/supabase/storage";
import type { SyllabusUnit } from "@/types/database";

export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await requireNoteTakerApi();
  if (auth.error) return auth.error;

  const contentType = request.headers.get("content-type") ?? "";
  let subjectId = "";
  let lectureDate = new Date().toISOString().slice(0, 10);
  let uploadedRefs: UploadedFileRef[] = [];
  let formFiles: File[] = [];

  if (contentType.includes("application/json")) {
    const body = (await request.json().catch(() => ({}))) as {
      subjectId?: string;
      lectureDate?: string;
      uploadedFiles?: UploadedFileRef[];
    };
    subjectId = String(body.subjectId ?? "");
    lectureDate = String(body.lectureDate ?? "") || lectureDate;
    uploadedRefs = body.uploadedFiles ?? [];
  } else {
    const formData = await request.formData();
    subjectId = String(formData.get("subjectId") ?? "");
    lectureDate = String(formData.get("lectureDate") ?? "") || lectureDate;
    formFiles = formData
      .getAll("files")
      .filter((f): f is File => f instanceof File && f.size > 0);
  }

  if (!subjectId || (uploadedRefs.length === 0 && formFiles.length === 0)) {
    return Response.json(
      { error: "Subject and at least one image or PDF file are required" },
      { status: 400 }
    );
  }

  const admin = createAdminSupabase();
  const { data: subject, error: subjErr } = await admin
    .from("subjects")
    .select("*, syllabus_units(*)")
    .eq("id", subjectId)
    .single();

  if (subjErr || !subject) {
    return Response.json({ error: "Subject not found" }, { status: 404 });
  }

  const syllabusUnits = ((subject.syllabus_units as SyllabusUnit[]) ?? []).sort(
    (a, b) => a.unit_number - b.unit_number
  );

  let mediaFiles: DownloadedMediaFile[];
  try {
    mediaFiles =
      uploadedRefs.length > 0
        ? await downloadStagingFiles(
            admin,
            "notes-media",
            auth.profile.id,
            uploadedRefs
          )
        : await Promise.all(
            formFiles.map(async (file) => ({
              buffer: Buffer.from(await file.arrayBuffer()),
              mimeType: file.type || "image/jpeg",
              fileName: file.name || "note-page.jpg",
            }))
          );
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Failed to load uploaded files" },
      { status: 400 }
    );
  }

  const parsed = await parseHandwrittenNotes({
    files: mediaFiles.map((f) => ({
      buffer: f.buffer,
      mimeType: f.mimeType,
      fileName: f.fileName,
    })),
    subjectName: subject.name,
    subjectCode: subject.code,
    lectureDate,
    syllabusUnits,
  });

  const matchedUnit = parsed.matched_unit_number
    ? syllabusUnits.find((u) => u.unit_number === parsed.matched_unit_number)
    : undefined;

  const { data: lecture, error: lecErr } = await admin
    .from("lectures")
    .insert({
      subject_id: subject.id,
      unit_id: matchedUnit?.id ?? null,
      uploaded_by: auth.profile.id,
      lecture_date: lectureDate,
      title: parsed.title,
      summary_md: parsed.summary_md,
      transcript_md: parsed.transcript_md,
      key_formulas: parsed.key_formulas ?? [],
      diagram_descriptions: parsed.diagram_descriptions ?? [],
      status: "draft",
    })
    .select("*")
    .single();

  if (lecErr || !lecture) {
    return Response.json(
      { error: lecErr?.message ?? "Failed to create draft lecture" },
      { status: 500 }
    );
  }

  const uploadedAssets = [];
  for (let i = 0; i < mediaFiles.length; i++) {
    const item = mediaFiles[i];
    const safeName = item.fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const storagePath = `${subject.code}/${lecture.id}/${i + 1}-${safeName}`;

    let storedOk = false;
    if (item.storagePath) {
      const { error: moveErr } = await admin.storage
        .from("notes-media")
        .move(item.storagePath, storagePath);
      storedOk = !moveErr;
    }
    if (!storedOk) {
      const { error: uploadErr } = await admin.storage
        .from("notes-media")
        .upload(storagePath, item.buffer, {
          contentType: item.mimeType,
          upsert: true,
        });
      storedOk = !uploadErr;
    }

    if (storedOk) {
      const { data: asset } = await admin
        .from("lecture_assets")
        .insert({
          lecture_id: lecture.id,
          storage_path: storagePath,
          mime_type: item.mimeType,
          file_name: item.fileName,
          page_order: i + 1,
        })
        .select("*")
        .single();

      if (asset) {
        const { data: signed } = await admin.storage
          .from("notes-media")
          .createSignedUrl(storagePath, 3600);
        uploadedAssets.push({ ...asset, signed_url: signed?.signedUrl });
      }
    }
  }

  return Response.json(
    {
      lecture: {
        ...lecture,
        subject,
        unit: matchedUnit ?? null,
        assets: uploadedAssets,
      },
    },
    { status: 201 }
  );
}
