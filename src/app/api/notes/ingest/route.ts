import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireNoteTakerApi } from "@/lib/supabase/auth-helpers";
import { parseHandwrittenNotes } from "@/lib/gemini/ingest-notes";
import type { SyllabusUnit } from "@/types/database";

export async function POST(request: Request) {
  const auth = await requireNoteTakerApi();
  if (auth.error) return auth.error;

  const formData = await request.formData();
  const subjectId = String(formData.get("subjectId") ?? "");
  const lectureDate =
    String(formData.get("lectureDate") ?? "") ||
    new Date().toISOString().slice(0, 10);
  const files = formData
    .getAll("files")
    .filter((f): f is File => f instanceof File && f.size > 0);

  if (!subjectId || files.length === 0) {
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

  const encodedFiles = await Promise.all(
    files.map(async (file) => {
      const arrayBuf = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      return {
        file,
        buffer,
        base64: buffer.toString("base64"),
        mimeType: file.type || "image/jpeg",
        fileName: file.name || "note-page.jpg",
      };
    })
  );

  const parsed = await parseHandwrittenNotes({
    files: encodedFiles.map((f) => ({
      base64: f.base64,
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
  for (let i = 0; i < encodedFiles.length; i++) {
    const item = encodedFiles[i];
    const safeName = item.fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const storagePath = `${subject.code}/${lecture.id}/${i + 1}-${safeName}`;

    const { error: uploadErr } = await admin.storage
      .from("notes-media")
      .upload(storagePath, item.buffer, {
        contentType: item.mimeType,
        upsert: true,
      });

    if (!uploadErr) {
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
