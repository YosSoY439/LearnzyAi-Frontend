export const GRADE_LEVELS = [
  "ป.1", "ป.2", "ป.3", "ป.4", "ป.5", "ป.6",
  "ม.1", "ม.2", "ม.3", "ม.4", "ม.5", "ม.6",
  "อุดมศึกษา",
] as const;

const ALLOWED_CHAT_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const ALLOWED_CHAT_DOC_EXTENSIONS = [
  ".pdf", ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx", ".txt", ".csv",
] as const;

export function isAllowedChatImageFile(file: File): boolean {
  const mime = (file.type || "").split(";")[0].trim().toLowerCase();
  if (mime === "image/svg+xml") return false;
  if (ALLOWED_CHAT_IMAGE_MIMES.has(mime)) return true;
  if (mime && mime !== "application/octet-stream") return false;
  const name = (file.name || "").toLowerCase();
  return /\.(jpe?g|png|webp|gif)$/.test(name);
}

export function isAllowedChatDocFile(file: File): boolean {
  const name = (file.name || "").toLowerCase();
  return ALLOWED_CHAT_DOC_EXTENSIONS.some((ext) => name.endsWith(ext));
}

/**
 * Opens only safe PDF/raster-image blobs inline; forces download when requested or for other MIME types
 * to prevent same-origin HTML/SVG script execution via blob: URLs.
 */
export function openBlobSafely(blob: Blob, downloadName?: string, forceDownload = Boolean(downloadName)): void {
  const mime = (blob.type || "").split(";")[0].trim().toLowerCase();
  const safeInline = mime === "application/pdf" || ALLOWED_CHAT_IMAGE_MIMES.has(mime);
  const effectiveBlob = safeInline ? blob : new Blob([blob], { type: "application/octet-stream" });
  const url = URL.createObjectURL(effectiveBlob);
  if (forceDownload || !safeInline) {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = downloadName || "attachment";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
