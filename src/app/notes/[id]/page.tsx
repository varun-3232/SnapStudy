import { notFound } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireVerifiedPage } from "@/lib/supabase/auth-helpers";
import { LectureDetailView } from "@/components/LectureDetailView";
import type { Lecture, LectureAssetWithUrl } from "@/types/database";

export default async function LectureDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const profile = await requireVerifiedPage();
  const { id } = await params;
  const supabase = await createServerSupabase();

  const { data: lecture, error } = await supabase
    .from("lectures")
    .select("*, subject:subjects(*), unit:syllabus_units(*), assets:lecture_assets(*)")
    .eq("id", id)
    .single();

  if (error || !lecture) {
    notFound();
  }

  const admin = createAdminSupabase();
  const sortedAssets = ([...(lecture.assets ?? [])] as LectureAssetWithUrl[]).sort(
    (a, b) => a.page_order - b.page_order
  );

  const assetsWithUrls = await Promise.all(
    sortedAssets.map(async (asset) => {
      const { data: signed } = await admin.storage
        .from("notes-media")
        .createSignedUrl(asset.storage_path, 3600);
      return { ...asset, signed_url: signed?.signedUrl };
    })
  );

  return (
    <LectureDetailView
      profile={profile}
      lecture={{ ...(lecture as Lecture), assets: assetsWithUrls }}
    />
  );
}
