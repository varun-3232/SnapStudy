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

  if (!body.bucket || !ALLOWED_BUCKETS.has(body.bucket)) {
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
  const uploads: {
    path: string;
    token: string;
    fileName: string;
    mimeType: string;
  }[] = [];

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const fileName = f.fileName || `upload-${i + 1}`;
    const mimeType = f.mimeType || "application/octet-stream";
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `staging/${auth.profile.id}/${timestamp}-${i + 1}-${safeName}`;

    const { data, error } = await admin.storage
      .from(body.bucket)
      .createSignedUploadUrl(path);

    if (error || !data) {
      return Response.json(
        { error: error?.message ?? "Failed to create upload URL" },
        { status: 500 }
      );
    }

    uploads.push({
      path: data.path,
      token: data.token,
      fileName,
      mimeType,
    });
  }

  return Response.json({ uploads });
}
