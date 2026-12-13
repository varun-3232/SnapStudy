import { createClient } from "./client";
import { mapWithConcurrency } from "@/lib/async";
import { compressImageFile } from "@/lib/image-compress";
import type { UploadedFileRef } from "./storage";

export async function readJsonResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let parsed: (T & { error?: string }) | null = null;
  try {
    parsed = JSON.parse(text) as T & { error?: string };
  } catch {
    if (!res.ok) {
      const summary = text.replace(/<[^>]+>/g, " ").trim().slice(0, 180);
      throw new Error(
        `Request failed (${res.status}): ${summary || res.statusText}`
      );
    }
    throw new Error("Server returned an unexpected non-JSON response.");
  }

  if (!res.ok) {
    throw new Error(parsed?.error || `Request failed (${res.status})`);
  }

  return parsed;
}

/**
 * Compresses note/PYQ photos in the browser and uploads all files in parallel
 * directly to Supabase Storage using signed upload URLs.
 */
export async function uploadFilesDirect(
  bucket: "notes-media" | "pyq-pdfs",
  files: File[]
): Promise<UploadedFileRef[]> {
  const preparedFiles = await mapWithConcurrency(files, 4, (file) =>
    compressImageFile(file)
  );

  const urlRes = await fetch("/api/storage/upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bucket,
      files: preparedFiles.map((f) => ({
        fileName: f.name || "upload",
        mimeType: f.type || "application/octet-stream",
        size: f.size,
      })),
    }),
  });

  const { uploads } = await readJsonResponse<{
    uploads: {
      path: string;
      token: string;
      fileName: string;
      mimeType: string;
    }[];
  }>(urlRes);

  const supabase = createClient();

  return mapWithConcurrency(preparedFiles, 4, async (file, i) => {
    const target = uploads[i];
    const { error } = await supabase.storage
      .from(bucket)
      .uploadToSignedUrl(target.path, target.token, file, {
        contentType: file.type || target.mimeType,
      });

    if (error) {
      throw new Error(
        `Failed to upload "${file.name}" to storage: ${error.message}`
      );
    }

    return {
      storagePath: target.path,
      mimeType: file.type || target.mimeType,
      fileName: target.fileName,
    };
  });
}

export async function pollUntilCompleted<T extends { status?: string }>(
  statusUrl: string,
  payload: Record<string, unknown>,
  onProgress?: (elapsedSeconds: number) => void
): Promise<T> {
  const intervalMs = 1300;
  const maxAttempts = 250; // ~5.5 minutes

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await new Promise((r) => setTimeout(r, intervalMs));
    onProgress?.(Math.round((attempt * intervalMs) / 1000));

    const res = await fetch(statusUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await readJsonResponse<T>(res);
    if (data.status !== "processing") {
      return data;
    }
  }

  throw new Error(
    "AI processing is taking longer than expected. Please check Pending Drafts in a moment or try splitting the PDF."
  );
}
