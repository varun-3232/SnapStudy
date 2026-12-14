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

    const toUpdate = submittedUnits.filter((u) => Boolean(u.id));
    const toInsert = submittedUnits.filter((u) => !u.id);

    const syncRes = await Promise.all([
      Promise.all(
        toUpdate.map(async (unit) => {
          const cleanedTopics = unit.topics.map((t) => t.trim()).filter(Boolean);
          const { data: updatedUnit, error: uErr } = await admin
            .from("syllabus_units")
            .update({
              unit_number: unit.unit_number,
              title: unit.title.trim(),
              topics: cleanedTopics,
            })
            .eq("id", unit.id!)
            .eq("subject_id", id)
            .select("*")
            .single();
          if (uErr) throw new Error(uErr.message);
          return updatedUnit;
        })
      ),
      toInsert.length > 0
        ? admin
            .from("syllabus_units")
            .insert(
              toInsert.map((unit) => ({
                subject_id: id,
                unit_number: unit.unit_number,
                title: unit.title.trim(),
                topics: unit.topics.map((t) => t.trim()).filter(Boolean),
              }))
            )
            .select("*")
        : Promise.resolve({ data: [], error: null }),
    ]).catch((err) =>
      err instanceof Error ? err : new Error("Failed to sync units")
    );

    if (syncRes instanceof Error) {
      return Response.json({ error: syncRes.message }, { status: 500 });
    }
    const [updatedResults, insertedResult] = syncRes;
    if (insertedResult.error) {
      return Response.json(
        { error: insertedResult.error.message },
        { status: 500 }
      );
    }

    const syncedUnits = [
      ...updatedResults.filter(Boolean),
      ...(insertedResult.data ?? []),
    ] as {
      id: string;
      unit_number: number;
      title: string;
      topics: string[] | null;
    }[];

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
