"use client";

import { useEffect } from "react";
import { Download, X } from "lucide-react";

export type LightboxImage = {
  src: string;
  name: string;
  messageId?: number;
};

type ChatImageLightboxProps = {
  image: LightboxImage | null;
  onClose: () => void;
  onDownload?: (image: LightboxImage) => void;
};

export function ChatImageLightbox({ image, onClose, onDownload }: ChatImageLightboxProps) {
  useEffect(() => {
    if (!image) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [image, onClose]);

  if (!image) return null;

  return (
    <div
      className="animate-modal-backdrop fixed inset-0 z-[70] flex flex-col items-center justify-center bg-slate-950/88 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`ดูรูปภาพ ${image.name}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="mb-3 flex w-full max-w-4xl items-center justify-between gap-3 text-white">
        <p className="truncate text-sm font-semibold text-white/90">{image.name || "รูปภาพในแชต"}</p>
        <div className="flex items-center gap-2">
          {onDownload && (
            <button
              type="button"
              onClick={() => onDownload(image)}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/25"
            >
              <Download className="h-3.5 w-3.5" /> ดาวน์โหลด
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
            aria-label="ปิดรูปภาพ"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={image.src}
        alt={image.name || "รูปภาพขนาดเต็ม"}
        className="animate-modal-pop max-h-[82vh] max-w-[92vw] rounded-2xl object-contain shadow-2xl ring-1 ring-white/15"
      />
    </div>
  );
}
