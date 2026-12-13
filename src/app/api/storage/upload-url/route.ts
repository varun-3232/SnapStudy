import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireNoteTakerApi } from "@/lib/supabase/auth-helpers";

const ALLOWED_BUCKETS = new Set(["notes-media", "pyq-pdfs"]);
const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB per file (Supabase Storage limit)

export async function POST(request: Request) {
  const auth = await requireNoteTakerApi();
  if (auth.error) return auth.error;

  const body = (await request.json().catch(() => ({}))) as {
    bucket?: string;
    files?: { fileName?: string; mimeType?: string; size?: number }[];
  };

  const bucket = body.bucket;
  if (!bucket || !ALLOWED_BUCKETS.has(bucket)) {
    return Response.json({ error: "Invalid storage bucket" }, { status: 400 });
  }

  const files = body.files ?? [];
  if (files.length === 0) {
    return Response.json(
      { error: "At least one file is required" },
      { status: 400 }
    );
  }

  for (const f of files) {
    if (typeof f.size === "number" && f.size > MAX_FILE_BYTES) {
      return Response.json(
        {
          error: `"${f.fileName ?? "File"}" exceeds the 50 MB upload limit.`,
        },
        { status: 400 }
      );
    }
  }

  const admin = createAdminSupabase();
  const timestamp = Date.now();

  const uploads = await Promise.all(
    files.map(async (f, i) => {
      const fileName = f.fileName || `upload-${i + 1}`;
      const mimeType = f.mimeType || "application/octet-stream";
      const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `staging/${auth.profile.id}/${timestamp}-${i + 1}-${safeName}`;

      const { data, error } = await admin.storage
        .from(bucket)
        .createSignedUploadUrl(path);

      if (error || !data) {
        throw new Error(error?.message ?? "Failed to create upload URL");
      }

      return {
        path: data.path,
        token: data.token,
        fileName,
        mimeType,
      };
    })
  ).catch((err) => {
    return err instanceof Error ? err : new Error("Failed to create upload URLs");
  });

  if (uploads instanceof Error) {
    return Response.json({ error: uploads.message }, { status: 500 });
  }

  return Response.json({ uploads });
}
