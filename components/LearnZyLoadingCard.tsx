"use client";

import { useEffect, useState } from "react";
import { LearnZyMascotAvatar, LearnZyMascotFull } from "@/components/LearnZyMascot";

export function LearnZyLoadingCard({
  title = "กำลังโหลดข้อมูล…",
  subtitle = "กำลังเชื่อมต่อเซิร์ฟเวอร์และเตรียมข้อมูลให้คุณ",
  compact = false,
}: {
  title?: string;
  subtitle?: string;
  compact?: boolean;
}) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsedSeconds((sec) => sec + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const isSlowWake = elapsedSeconds >= 5;
  const helperText = isSlowWake
    ? `เซิร์ฟเวอร์กำลังตื่นขึ้นจากโหมดพักเครื่อง รอสักครู่นะครับ (${elapsedSeconds} วิ)`
    : subtitle;

  if (compact) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="animate-card-rise rounded-2xl border border-blue-200 bg-blue-50/70 p-3.5 text-left"
      >
        <div className="flex items-center gap-3">
          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
            <span className="absolute inset-0 rounded-full bg-blue-400/25 animate-ping" aria-hidden="true" />
            <LearnZyMascotAvatar size={36} className="relative animate-mascot-float" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-extrabold text-blue-950">{title}</p>
            <p className="mt-0.5 text-[11px] leading-4 text-blue-800/80">{helperText}</p>
          </div>
        </div>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-blue-100">
          <div className="loading-bar-slide h-full w-2/5 rounded-full bg-blue-600" />
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="cosmo-card animate-card-rise w-full max-w-md rounded-3xl p-6 text-center sm:p-8"
    >
      <div className="relative mx-auto flex h-24 w-24 items-center justify-center">
        <span
          className="absolute h-20 w-20 rounded-full bg-blue-400/20 animate-ping"
          style={{ animationDuration: "2.2s" }}
          aria-hidden="true"
        />
        <span
          className="absolute h-24 w-24 rounded-full border-2 border-dashed border-blue-300/60 animate-spin"
          style={{ animationDuration: "9s" }}
          aria-hidden="true"
        />
        <LearnZyMascotFull size={74} className="relative animate-mascot-float drop-shadow-sm" />
      </div>

      <h2 className="mt-4 text-base font-extrabold text-slate-900">{title}</h2>
      <p className="mt-1.5 text-xs leading-5 text-slate-500">{helperText}</p>

      <div className="mx-auto mt-4 h-2 max-w-[240px] overflow-hidden rounded-full bg-slate-100">
        <div className="loading-bar-slide h-full w-2/5 rounded-full bg-blue-600" />
      </div>

      <div className="mt-3.5 inline-flex items-center gap-1.5" aria-hidden="true">
        <span className="h-2 w-2 animate-bounce rounded-full bg-blue-500" />
        <span className="h-2 w-2 animate-bounce rounded-full bg-teal-500 [animation-delay:140ms]" />
        <span className="h-2 w-2 animate-bounce rounded-full bg-amber-400 [animation-delay:280ms]" />
      </div>
    </div>
  );
}
