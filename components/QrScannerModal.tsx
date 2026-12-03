"use client";

import { ChangeEvent, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Camera, Image as ImageIcon, QrCode, X } from "lucide-react";

export function extractJoinCodeFromQr(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    const param = (url.searchParams.get("code") || "").trim().toUpperCase();
    if (/^[A-Z0-9]{4,12}$/.test(param)) return param;
  } catch {
    // not a URL — check raw code below
  }
  const match = text.match(/[?&]code=([A-Za-z0-9]{4,12})/i);
  if (match) return match[1].toUpperCase();
  const clean = text.toUpperCase();
  if (/^[A-Z0-9]{4,12}$/.test(clean)) return clean;
  return null;
}

export function QrScannerModal({
  onDetected,
  onClose,
}: {
  onDetected: (joinCode: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const onDetectedRef = useRef(onDetected);
  const [cameraState, setCameraState] = useState<"starting" | "ready" | "error">("starting");
  const [cameraError, setCameraError] = useState("");

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let active = true;
    let rafId = 0;
    let stream: MediaStream | null = null;
    let lastScanAt = 0;

    const stopStream = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
      }
    };

    const tick = (now: number) => {
      if (!active) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState >= video.HAVE_ENOUGH_DATA && now - lastScanAt >= 180) {
        lastScanAt = now;
        const w = video.videoWidth;
        const h = video.videoHeight;
        if (w > 0 && h > 0) {
          const maxDim = 640;
          const scale = Math.min(1, maxDim / Math.max(w, h));
          const cw = Math.round(w * scale);
          const ch = Math.round(h * scale);
          if (canvas.width !== cw || canvas.height !== ch) {
            canvas.width = cw;
            canvas.height = ch;
          }
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, cw, ch);
            const imageData = ctx.getImageData(0, 0, cw, ch);
            const found = jsQR(imageData.data, cw, ch, { inversionAttempts: "dontInvert" });
            if (found?.data) {
              const code = extractJoinCodeFromQr(found.data);
              if (code) {
                active = false;
                stopStream();
                onDetectedRef.current(code);
                return;
              }
            }
          }
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const startCamera = async () => {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setCameraState("error");
        setCameraError("เบราว์เซอร์นี้ไม่รองรับการเปิดกล้องสด — ใช้ปุ่มเลือกรูป QR ด้านล่างแทนได้ครับ");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (!active) {
          stopStream();
          return;
        }
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }
        setCameraState("ready");
        rafId = window.requestAnimationFrame(tick);
      } catch {
        if (!active) return;
        setCameraState("error");
        setCameraError("ไม่สามารถเปิดกล้องได้ (อาจยังไม่อนุญาตสิทธิ์กล้อง) — กดปุ่มเลือกรูป QR จากเครื่องแทนได้ครับ");
      }
    };

    void startCamera();
    return () => {
      active = false;
      stopStream();
    };
  }, []);

  const handleDecodeFromImage = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const src = typeof reader.result === "string" ? reader.result : "";
      if (!src) return;
      const img = new window.Image();
      img.onload = () => {
        const maxDim = 1000;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h);
        const found = jsQR(data.data, w, h, { inversionAttempts: "attemptBoth" });
        const code = found?.data ? extractJoinCodeFromQr(found.data) : null;
        if (code) {
          onDetectedRef.current(code);
        } else {
          setCameraError("ไม่พบรหัสห้องเรียน Learnzy ในรูปภาพนี้ กรุณาลองถ่ายให้ชัดขึ้น");
        }
      };
      img.onerror = () => setCameraError("ไม่สามารถอ่านไฟล์รูปภาพนี้ได้");
      img.src = src;
    };
    reader.onerror = () => setCameraError("ไม่สามารถอ่านไฟล์รูปภาพนี้ได้");
    reader.readAsDataURL(file);
  };

  return (
    <div
      className="animate-modal-backdrop fixed inset-0 z-[95] flex items-end justify-center bg-slate-950/75 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="สแกน QR Code เข้าห้องเรียน"
        className="animate-modal-pop w-full max-w-md overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
              <QrCode className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">สแกน QR เข้าห้องเรียน</h2>
              <p className="text-[11px] text-slate-500">หันกล้องไปที่ QR Code หน้าจอคุณครู</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-500 hover:bg-slate-100"
            aria-label="ปิดกล้องสแกน QR"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-slate-950">
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-full w-full object-cover"
            />
            <canvas ref={canvasRef} className="hidden" />

            {/* กรอบเล็ง QR */}
            {cameraState === "ready" && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-52 w-52 rounded-2xl border-2 border-white/85 shadow-[0_0_0_9999px_rgba(15,23,42,0.42)]" />
              </div>
            )}

            {cameraState === "starting" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900/80 text-white">
                <Camera className="h-8 w-8 animate-pulse text-sky-400" />
                <p className="text-xs font-semibold">กำลังเปิดกล้อง…</p>
              </div>
            )}

            {cameraState === "error" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900/90 px-6 text-center text-white">
                <Camera className="h-8 w-8 text-amber-400" />
                <p className="text-xs leading-5 text-slate-200">{cameraError}</p>
              </div>
            )}
          </div>

          {cameraError && cameraState === "ready" && (
            <p className="mt-2 text-center text-xs font-semibold text-rose-600">{cameraError}</p>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleDecodeFromImage}
            className="hidden"
          />

          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
            >
              <ImageIcon className="h-4 w-4 text-blue-600" />
              เลือกรูป QR จากเครื่อง
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              ปิด
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
