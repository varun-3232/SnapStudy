import { createServerSupabase } from "@/lib/supabase/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireAdminApi, requireVerifiedApi } from "@/lib/supabase/auth-helpers";
import { indexSyllabusUnits, type SyllabusUnitInput } from "@/lib/subjects/syllabus";

export async function GET() {
  const auth = await requireVerifiedApi();
  if (auth.error) return auth.error;

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("subjects")
    .select("*, syllabus_units(*)")
    .order("code", { ascending: true });

  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  const sorted = (data ?? []).map((s) => ({
    ...s,
    syllabus_units: [...(s.syllabus_units ?? [])].sort(
      (a, b) => a.unit_number - b.unit_number
    ),
  }));

  return Response.json({ subjects: sorted });
}

export async function POST(request: Request) {
  const auth = await requireAdminApi();
  if (auth.error) return auth.error;

  const body = (await request.json()) as {
    code: string;
    name: string;
    description?: string;
    semester?: string;
    units?: SyllabusUnitInput[];
  };

  if (!body.code?.trim() || !body.name?.trim()) {
    return Response.json(
      { error: "Subject code and name are required" },
      { status: 400 }
    );
  }

  const admin = createAdminSupabase();
  const { data: subject, error: subjectErr } = await admin
    .from("subjects")
    .insert({
      code: body.code.trim().toUpperCase(),
      name: body.name.trim(),
      description: body.description?.trim() || null,
      semester: body.semester?.trim() || null,
      created_by: auth.profile.id,
    })
    .select("*")
    .single();

  if (subjectErr || !subject) {
    return Response.json(
      { error: subjectErr?.message ?? "Failed to create subject" },
      { status: 500 }
    );
  }

  const units = body.units ?? [];
  if (units.length > 0) {
    const { data: insertedUnits, error: unitErr } = await admin
      .from("syllabus_units")
      .insert(
        units.map((u) => ({
          subject_id: subject.id,
          unit_number: u.unit_number,
          title: u.title.trim(),
          topics: u.topics.map((t) => t.trim()).filter(Boolean),
        }))
      )
      .select("*");

    if (unitErr) {
      return Response.json(
        { error: unitErr.message },
        { status: 500 }
      );
    }

    if (insertedUnits) {
      await indexSyllabusUnits(admin, subject, insertedUnits);
    }
  }

  return Response.json({ subject }, { status: 201 });
}
