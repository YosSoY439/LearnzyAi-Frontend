function ensureImageExtension(file: File): File {
  if (/\.(jpe?g|png|webp|gif)$/i.test(file.name || "")) return file;
  const ext = file.type === "image/png" ? ".png"
    : file.type === "image/webp" ? ".webp"
    : file.type === "image/gif" ? ".gif"
    : ".jpg";
  const baseName = (file.name || "photo").replace(/\.[^.]+$/, "") || "photo";
  return new File([file], `${baseName}${ext}`, { type: file.type || "image/jpeg" });
}

export async function optimizeChatImageFile(file: File, maxDimension = 1600, quality = 0.85): Promise<{ file: File; previewUrl: string }> {
  const normalizedFile = ensureImageExtension(file);
  const rawPreview = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => resolve("");
    reader.readAsDataURL(normalizedFile);
  });
  if (!rawPreview) {
    throw new Error("ไม่สามารถอ่านไฟล์รูปภาพนี้ได้");
  }
  if (normalizedFile.type === "image/gif") {
    return { file: normalizedFile, previewUrl: rawPreview };
  }
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => {
      let width = img.width;
      let height = img.height;
      const needsResize = width > maxDimension || height > maxDimension;
      const needsCompress = normalizedFile.size > 1_200_000;
      if (!needsResize && !needsCompress) {
        resolve({ file: normalizedFile, previewUrl: rawPreview });
        return;
      }
      if (needsResize) {
        const scale = maxDimension / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve({ file: normalizedFile, previewUrl: rawPreview });
        return;
      }
      // Fill white background before JPEG encode so transparent PNGs do not turn black.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve({ file: normalizedFile, previewUrl: rawPreview });
            return;
          }
          const baseName = normalizedFile.name.replace(/\.[^.]+$/, "") || "photo";
          const optimizedFile = new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
          const reader = new FileReader();
          reader.onload = () => resolve({
            file: optimizedFile,
            previewUrl: typeof reader.result === "string" ? reader.result : rawPreview,
          });
          reader.onerror = () => resolve({ file: optimizedFile, previewUrl: rawPreview });
          reader.readAsDataURL(blob);
        },
        "image/jpeg",
        quality,
      );
    };
    img.onerror = () => reject(new Error("ไฟล์นี้ไม่ใช่รูปภาพที่รองรับหรือไฟล์เสียหาย"));
    img.src = rawPreview;
  });
}

export function formatChatTime(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
}
