import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireAdminApi } from "@/lib/supabase/auth-helpers";
import { indexSyllabusUnits, type SyllabusUnitInput } from "@/lib/subjects/syllabus";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const body = (await request.json()) as {
    code?: string;
    name?: string;
    description?: string | null;
    semester?: string | null;
    units?: SyllabusUnitInput[];
  };

  if (!body.code?.trim() || !body.name?.trim()) {
    return Response.json(
      { error: "Subject code and name are required" },
      { status: 400 }
    );
  }

  const admin = createAdminSupabase();
  const { data: subject, error: updateErr } = await admin
    .from("subjects")
    .update({
      code: body.code.trim().toUpperCase(),
      name: body.name.trim(),
      description: body.description?.trim() || null,
      semester: body.semester?.trim() || null,
    })
    .eq("id", id)
    .select("*")
    .single();

  if (updateErr || !subject) {
    return Response.json(
      { error: updateErr?.message ?? "Subject not found" },
      { status: updateErr ? 500 : 404 }
    );
  }

  if (body.units !== undefined) {
    const { data: existingUnits, error: existingErr } = await admin
      .from("syllabus_units")
      .select("id")
      .eq("subject_id", id);

    if (existingErr) {
      return Response.json({ error: existingErr.message }, { status: 500 });
    }

    const submittedUnits = body.units.filter((u) => u.title.trim());
    const submittedIds = new Set(
      submittedUnits.map((u) => u.id).filter((uid): uid is string => Boolean(uid))
    );

    const toDeleteIds = (existingUnits ?? [])
      .map((u) => u.id as string)
      .filter((uid) => !submittedIds.has(uid));

    if (toDeleteIds.length > 0) {
      const { error: delErr } = await admin
        .from("syllabus_units")
        .delete()
        .in("id", toDeleteIds);
      if (delErr) {
        return Response.json({ error: delErr.message }, { status: 500 });
      }
    }

    const syncedUnits: {
      id: string;
      unit_number: number;
      title: string;
      topics: string[] | null;
    }[] = [];

    for (const unit of submittedUnits) {
      const cleanedTopics = unit.topics.map((t) => t.trim()).filter(Boolean);
      if (unit.id) {
        const { data: updatedUnit, error: uErr } = await admin
          .from("syllabus_units")
          .update({
            unit_number: unit.unit_number,
            title: unit.title.trim(),
            topics: cleanedTopics,
          })
          .eq("id", unit.id)
          .eq("subject_id", id)
          .select("*")
          .single();

        if (uErr) {
          return Response.json({ error: uErr.message }, { status: 500 });
        }
        if (updatedUnit) syncedUnits.push(updatedUnit);
      } else {
        const { data: insertedUnit, error: iErr } = await admin
          .from("syllabus_units")
          .insert({
            subject_id: id,
            unit_number: unit.unit_number,
            title: unit.title.trim(),
            topics: cleanedTopics,
          })
          .select("*")
          .single();

        if (iErr) {
          return Response.json({ error: iErr.message }, { status: 500 });
        }
        if (insertedUnit) syncedUnits.push(insertedUnit);
      }
    }

    await indexSyllabusUnits(admin, subject, syncedUnits);
  }

  const { data: fullSubject } = await admin
    .from("subjects")
    .select("*, syllabus_units(*)")
    .eq("id", id)
    .single();

  return Response.json({ subject: fullSubject ?? subject });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const admin = createAdminSupabase();

  await admin.from("document_chunks").delete().eq("subject_id", id);

  const { error } = await admin.from("subjects").delete().eq("id", id);
  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  return Response.json({ deleted: true });
}
