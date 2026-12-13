import type { SupabaseClient } from "@supabase/supabase-js";

export interface UploadedFileRef {
  storagePath: string;
  mimeType: string;
  fileName: string;
}

export interface DownloadedMediaFile {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  storagePath?: string;
}

export async function downloadStagingFiles(
  admin: SupabaseClient,
  bucket: "notes-media" | "pyq-pdfs",
  userId: string,
  refs: UploadedFileRef[]
): Promise<DownloadedMediaFile[]> {
  const expectedPrefix = `staging/${userId}/`;
  for (const ref of refs) {
    if (
      !ref.storagePath ||
      !ref.storagePath.startsWith(expectedPrefix) ||
      ref.storagePath.includes("..")
    ) {
      throw new Error("Invalid uploaded file path");
    }
  }

  return Promise.all(
    refs.map(async (ref) => {
      const { data, error } = await admin.storage
        .from(bucket)
        .download(ref.storagePath);

      if (error || !data) {
        throw new Error(
          `Failed to read uploaded file "${ref.fileName}": ${error?.message ?? "not found"}`
        );
      }

      const buffer = Buffer.from(await data.arrayBuffer());
      return {
        buffer,
        mimeType: ref.mimeType || data.type || "application/octet-stream",
        fileName: ref.fileName || "upload",
        storagePath: ref.storagePath,
      };
    })
  );
}
