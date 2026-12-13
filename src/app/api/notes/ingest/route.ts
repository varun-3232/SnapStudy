import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireNoteTakerApi } from "@/lib/supabase/auth-helpers";
import {
  finalizeLectureFromOutput,
  startHandwrittenNotesJob,
  TERMINAL_FAILURE_STATUSES,
} from "@/lib/gemini/ingest-notes";
import { cleanupGeminiFiles } from "@/lib/gemini/media";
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

  // Create the draft lecture & store original pages up front so background Gemini job
  // never causes a Vercel 504 timeout on large PDFs.
  const { data: lecture, error: lecErr } = await admin
    .from("lectures")
    .insert({
      subject_id: subject.id,
      uploaded_by: auth.profile.id,
      lecture_date: lectureDate,
      title: "Processing handwritten notes...",
      summary_md: "",
      transcript_md: "",
      key_formulas: [],
      diagram_descriptions: [],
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

  const movedAssets = await Promise.all(
    mediaFiles.map(async (item, i) => {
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

      if (!storedOk) return null;
      return {
        lecture_id: lecture.id,
        storage_path: storagePath,
        mime_type: item.mimeType,
        file_name: item.fileName,
        page_order: i + 1,
      };
    })
  );

  const assetRows = movedAssets.filter(
    (row): row is NonNullable<typeof row> => row !== null
  );
  if (assetRows.length > 0) {
    await admin.from("lecture_assets").insert(assetRows);
  }

  try {
    const { interaction, geminiFileNames } = await startHandwrittenNotesJob({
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

    if (interaction.status === "completed") {
      try {
        const finalized = await finalizeLectureFromOutput(
          admin,
          lecture.id,
          interaction.output_text
        );
        return Response.json(
          { status: "completed", lecture: finalized },
          { status: 201 }
        );
      } finally {
        await cleanupGeminiFiles(geminiFileNames);
      }
    }

    if (TERMINAL_FAILURE_STATUSES.has(interaction.status ?? "")) {
      await cleanupGeminiFiles(geminiFileNames);
      await admin.from("lectures").delete().eq("id", lecture.id);
      return Response.json(
        { error: `Gemini processing ${interaction.status}` },
        { status: 500 }
      );
    }

    return Response.json(
      {
        status: "processing",
        interactionId: interaction.id,
        lectureId: lecture.id,
        geminiFileNames,
      },
      { status: 202 }
    );
  } catch (err) {
    await admin.from("lectures").delete().eq("id", lecture.id);
    return Response.json(
      { error: err instanceof Error ? err.message : "Failed to start AI processing" },
      { status: 500 }
    );
  }
}
