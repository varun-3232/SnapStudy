import { createServerSupabase } from "@/lib/supabase/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireNoteTakerApi, requireVerifiedApi } from "@/lib/supabase/auth-helpers";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireVerifiedApi();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const supabase = await createServerSupabase();

  const { data: lecture, error } = await supabase
    .from("lectures")
    .select("*, subject:subjects(*), unit:syllabus_units(*), assets:lecture_assets(*)")
    .eq("id", id)
    .single();

  if (error || !lecture) {
    return Response.json({ error: "Lecture not found" }, { status: 404 });
  }

  const admin = createAdminSupabase();
  const assets = [...(lecture.assets ?? [])].sort(
    (a, b) => a.page_order - b.page_order
  );

  const assetsWithUrls = await Promise.all(
    assets.map(async (asset) => {
      const { data: signed } = await admin.storage
        .from("notes-media")
        .createSignedUrl(asset.storage_path, 3600);
      return { ...asset, signed_url: signed?.signedUrl };
    })
  );

  return Response.json({ lecture: { ...lecture, assets: assetsWithUrls } });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireNoteTakerApi();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const body = (await request.json()) as {
    title?: string;
    unit_id?: string | null;
    summary_md?: string;
    transcript_md?: string;
    lecture_date?: string;
  };

  const admin = createAdminSupabase();
  const { data, error } = await admin
    .from("lectures")
    .update({
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.unit_id !== undefined ? { unit_id: body.unit_id } : {}),
      ...(body.summary_md !== undefined ? { summary_md: body.summary_md } : {}),
      ...(body.transcript_md !== undefined ? { transcript_md: body.transcript_md } : {}),
      ...(body.lecture_date !== undefined ? { lecture_date: body.lecture_date } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  return Response.json({ lecture: data });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireNoteTakerApi();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const admin = createAdminSupabase();

  await admin
    .from("document_chunks")
    .delete()
    .eq("source_type", "lecture")
    .eq("source_id", id);

  const { error } = await admin.from("lectures").delete().eq("id", id);
  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  return Response.json({ deleted: true });
}
