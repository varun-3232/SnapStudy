import { getGeminiClient } from "./client";

export interface RawMediaFile {
  buffer?: Buffer;
  base64?: string;
  mimeType: string;
  fileName?: string;
}

export type GeminiMediaPart =
  | {
      type: "document";
      mime_type: string;
      data?: string;
      uri?: string;
    }
  | {
      type: "image";
      mime_type: string;
      data?: string;
      uri?: string;
    };

const INLINE_TOTAL_LIMIT_BYTES = 3_500_000;

export async function cleanupGeminiFiles(names: string[] | undefined) {
  if (!names || names.length === 0) return;
  const ai = getGeminiClient();
  await Promise.allSettled(names.map((name) => ai.files.delete({ name })));
}

/**
 * Prepares multimodal parts for Gemini Interactions API.
 * Small payloads are sent inline; larger files are uploaded in parallel via
 * the Gemini Files API so large PDFs and multi-page photos skip inline limits.
 */
export async function prepareGeminiMediaParts(files: RawMediaFile[]): Promise<{
  parts: GeminiMediaPart[];
  uploadedNames: string[];
  cleanup: () => Promise<void>;
}> {
  const ai = getGeminiClient();
  const resolvedBuffers = files.map((f) => {
    const buffer =
      f.buffer ?? (f.base64 ? Buffer.from(f.base64, "base64") : Buffer.alloc(0));
    return {
      buffer,
      mimeType: f.mimeType,
      fileName: f.fileName ?? "document",
    };
  });

  const totalBytes = resolvedBuffers.reduce(
    (sum, item) => sum + item.buffer.byteLength,
    0
  );

  if (totalBytes <= INLINE_TOTAL_LIMIT_BYTES) {
    const parts: GeminiMediaPart[] = resolvedBuffers.map((item) => ({
      type: item.mimeType === "application/pdf" ? "document" : "image",
      data: item.buffer.toString("base64"),
      mime_type: item.mimeType,
    }));
    return { parts, uploadedNames: [], cleanup: async () => {} };
  }

  const uploadedNames: string[] = [];

  try {
    const parts = await Promise.all(
      resolvedBuffers.map(async (item): Promise<GeminiMediaPart> => {
        const blob = new Blob([new Uint8Array(item.buffer)], {
          type: item.mimeType,
        });
        let uploaded = await ai.files.upload({
          file: blob,
          config: {
            mimeType: item.mimeType,
            displayName: item.fileName,
          },
        });

        if (uploaded.name) {
          const geminiFileName = uploaded.name;
          uploadedNames.push(geminiFileName);
          while (uploaded.state === "PROCESSING") {
            await new Promise((r) => setTimeout(r, 1200));
            uploaded = await ai.files.get({ name: geminiFileName });
          }
        }

        if (uploaded.state === "FAILED" || !uploaded.uri) {
          throw new Error(
            `Gemini failed to process "${item.fileName}". Please try a smaller or re-exported PDF.`
          );
        }

        return {
          type: item.mimeType === "application/pdf" ? "document" : "image",
          uri: uploaded.uri,
          mime_type: item.mimeType,
        };
      })
    );

    return {
      parts,
      uploadedNames,
      cleanup: () => cleanupGeminiFiles(uploadedNames),
    };
  } catch (err) {
    await cleanupGeminiFiles(uploadedNames);
    throw err;
  }
}
