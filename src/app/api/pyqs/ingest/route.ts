import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireNoteTakerApi } from "@/lib/supabase/auth-helpers";
import { parsePyqDocument, storeAndClusterPyqQuestions } from "@/lib/gemini/ingest-pyq";
import type { Subject, SyllabusUnit } from "@/types/database";

export async function POST(request: Request) {
  const auth = await requireNoteTakerApi();
  if (auth.error) return auth.error;

  const formData = await request.formData();
  const overrideSubjectId = String(formData.get("subjectId") ?? "") || null;
  const yearRaw = String(formData.get("year") ?? "");
  const overrideYear = yearRaw ? Number(yearRaw) : null;
  const overrideExamType = String(formData.get("examType") ?? "") || null;

  const files = formData
    .getAll("files")
    .filter((f): f is File => f instanceof File && f.size > 0);

  if (files.length === 0) {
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

  const encoded = await Promise.all(
    files.map(async (file) => {
      const buf = Buffer.from(await file.arrayBuffer());
      return {
        file,
        buffer: buf,
        base64: buf.toString("base64"),
        mimeType: file.type || "application/pdf",
      };
    })
  );

  const parsed = await parsePyqDocument({
    files: encoded.map((e) => ({ base64: e.base64, mimeType: e.mimeType })),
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

  const firstFile = encoded[0];
  const safeFileName = (firstFile.file.name || "pyq.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
  const storagePath = `${matchedSubject.code}/${finalYear}-${finalExamType}-${Date.now()}-${safeFileName}`;

  await admin.storage
    .from("pyq-pdfs")
    .upload(storagePath, firstFile.buffer, {
      contentType: firstFile.mimeType,
      upsert: true,
    });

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
