const SKIP_COMPRESS_TYPES = new Set(["image/svg+xml", "image/gif"]);

async function decodeImage(
  file: File
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; release: () => void }> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
      release: () => bitmap.close(),
    };
  }

  const url = URL.createObjectURL(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Failed to decode image"));
    el.src = url;
  });

  return {
    width: img.naturalWidth,
    height: img.naturalHeight,
    draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
    release: () => URL.revokeObjectURL(url),
  };
}

/**
 * Compresses and resizes photo uploads in the browser to keep handwriting crisp
 * while shrinking multi-MB camera photos down to a few hundred KB.
 */
export async function compressImageFile(
  file: File,
  maxDimension = 1800,
  quality = 0.82
): Promise<File> {
  if (
    typeof window === "undefined" ||
    !file.type.startsWith("image/") ||
    SKIP_COMPRESS_TYPES.has(file.type)
  ) {
    return file;
  }

  try {
    const decoded = await decodeImage(file);
    try {
      const longestSide = Math.max(decoded.width, decoded.height);
      const scale = longestSide > maxDimension ? maxDimension / longestSide : 1;
      const targetWidth = Math.max(1, Math.round(decoded.width * scale));
      const targetHeight = Math.max(1, Math.round(decoded.height * scale));

      // Skip re-encoding if already compact and within target dimensions
      if (scale === 1 && file.size <= 350 * 1024) {
        return file;
      }

      const canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;

      // White background prevents transparent PNGs from turning black in JPEG
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, targetWidth, targetHeight);
      decoded.draw(ctx, targetWidth, targetHeight);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality)
      );
      if (!blob) return file;

      if (scale === 1 && blob.size >= file.size) {
        return file;
      }

      const baseName = file.name.replace(/\.[^.]+$/, "") || "note-page";
      return new File([blob], `${baseName}.jpg`, {
        type: "image/jpeg",
        lastModified: file.lastModified,
      });
    } finally {
      decoded.release();
    }
  } catch {
    // Gracefully keep original file if browser cannot decode format (e.g. HEIC)
    return file;
  }
}
