"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  Atom, BookOpen, Calculator, Code2, Compass, Cpu, Feather, FlaskConical,
  Globe, GraduationCap, Lightbulb, Magnet, Pencil, Send, Sigma, Sparkles, Terminal,
} from "lucide-react";
import {
  BACKDROP_SUBJECT_EVENT,
  BackdropSubject,
  STUDY_CELEBRATE_EVENT,
  triggerStudyCelebration,
} from "@/lib/backdropEvents";

type TimeMood = "morning" | "afternoon" | "evening" | "night";

function computeTimeMood(): TimeMood {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "evening";
  return "night";
}

interface StickerSlot {
  id: string;
  side: "left" | "right";
  topPercent: number;
  offsetPx: number;
  rotateDeg: number;
  floatDelaySec: number;
  bgClass: string;
  borderClass: string;
  iconColorClass: string;
}

const STICKER_SLOTS: StickerSlot[] = [
  { id: "s1", side: "left", topPercent: 14, offsetPx: 26, rotateDeg: -10, floatDelaySec: 0, bgClass: "bg-sky-50", borderClass: "border-sky-200", iconColorClass: "text-blue-600" },
  { id: "s2", side: "left", topPercent: 48, offsetPx: 18, rotateDeg: 8, floatDelaySec: 1.4, bgClass: "bg-amber-50", borderClass: "border-amber-200", iconColorClass: "text-amber-600" },
  { id: "s3", side: "left", topPercent: 78, offsetPx: 30, rotateDeg: -6, floatDelaySec: 2.6, bgClass: "bg-emerald-50", borderClass: "border-emerald-200", iconColorClass: "text-teal-600" },
  { id: "s4", side: "right", topPercent: 16, offsetPx: 26, rotateDeg: 10, floatDelaySec: 0.8, bgClass: "bg-rose-50", borderClass: "border-rose-200", iconColorClass: "text-rose-500" },
  { id: "s5", side: "right", topPercent: 45, offsetPx: 18, rotateDeg: -8, floatDelaySec: 2.1, bgClass: "bg-teal-50", borderClass: "border-teal-200", iconColorClass: "text-teal-700" },
  { id: "s6", side: "right", topPercent: 70, offsetPx: 32, rotateDeg: 7, floatDelaySec: 3.1, bgClass: "bg-blue-50", borderClass: "border-blue-200", iconColorClass: "text-blue-700" },
];

const SUBJECT_ICONS: Record<BackdropSubject, Array<typeof BookOpen>> = {
  general: [BookOpen, Lightbulb, Atom, Pencil, GraduationCap, Send],
  math: [Sigma, Compass, Calculator, Sparkles, BookOpen, Lightbulb],
  science: [Atom, FlaskConical, Magnet, Lightbulb, Globe, Sparkles],
  language: [BookOpen, Feather, Globe, Pencil, GraduationCap, Send],
  computing: [Code2, Cpu, Terminal, Lightbulb, Sparkles, Send],
};

const PATTERN_BY_SUBJECT: Record<BackdropSubject, string> = {
  general: "/patterns/doodle-general.svg",
  math: "/patterns/doodle-math.svg",
  science: "/patterns/doodle-science.svg",
  language: "/patterns/doodle-language.svg",
  computing: "/patterns/doodle-computing.svg",
};

interface ConfettiPiece {
  id: number;
  leftPercent: number;
  delayMs: number;
  durationMs: number;
  driftPx: number;
  rotateDeg: number;
  color: string;
  shape: "rect" | "circle" | "diamond";
}

const CONFETTI_COLORS = ["#2563EB", "#0D9488", "#F59E0B", "#F43F5E", "#10B981"];

export function StudyBackdrop() {
  const pathname = usePathname() || "/";
  const isNarrowLogin = pathname.startsWith("/login");
  const [subject, setSubject] = useState<BackdropSubject>("general");
  const [poppedSticker, setPoppedSticker] = useState<string | null>(null);
  const [confetti, setConfetti] = useState<ConfettiPiece[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);
  const stickerRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const confettiIdRef = useRef(1);

  // 1. โทนกระดาษตามช่วงเวลาของวัน (อัปเดต data-time-mood บน <html>)
  useEffect(() => {
    const syncMood = () => {
      document.documentElement.dataset.timeMood = computeTimeMood();
    };
    syncMood();
    const timer = window.setInterval(syncMood, 10 * 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // 2. รับสัญญาณเปลี่ยนลายตามรายวิชาที่เรียน + ยิงพลุกระดาษตอนคิดเองสำเร็จ
  const stickerPopTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const timers = new Set<number>();
    const onSubject = (event: Event) => {
      const detail = (event as CustomEvent<BackdropSubject>).detail;
      if (detail) setSubject(detail);
    };
    const onCelebrate = (event: Event) => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const intensity = (event as CustomEvent<{ intensity?: "small" | "big" }>).detail?.intensity || "small";
      const count = intensity === "big" ? 48 : 24;
      const batch: ConfettiPiece[] = Array.from({ length: count }, (_, idx) => {
        const id = confettiIdRef.current++;
        const shapes: ConfettiPiece["shape"][] = ["rect", "circle", "diamond"];
        return {
          id,
          leftPercent: 8 + Math.random() * 84,
          delayMs: Math.round((idx / count) * 420 + Math.random() * 140),
          durationMs: 1500 + Math.round(Math.random() * 900),
          driftPx: Math.round((Math.random() - 0.5) * 140),
          rotateDeg: Math.round(180 + Math.random() * 540),
          color: CONFETTI_COLORS[idx % CONFETTI_COLORS.length],
          shape: shapes[idx % shapes.length],
        };
      });
      const ids = new Set(batch.map((p) => p.id));
      setConfetti((prev) => [...prev.slice(-30), ...batch]);
      const clearTimer = window.setTimeout(() => {
        timers.delete(clearTimer);
        setConfetti((prev) => prev.filter((p) => !ids.has(p.id)));
      }, 3100);
      timers.add(clearTimer);
    };

    window.addEventListener(BACKDROP_SUBJECT_EVENT, onSubject);
    window.addEventListener(STUDY_CELEBRATE_EVENT, onCelebrate);
    return () => {
      window.removeEventListener(BACKDROP_SUBJECT_EVENT, onSubject);
      window.removeEventListener(STUDY_CELEBRATE_EVENT, onCelebrate);
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
      if (stickerPopTimerRef.current !== null) {
        window.clearTimeout(stickerPopTimerRef.current);
      }
    };
  }, []);

  // 3. Mouse Spotlight + Parallax + Magnetic Sticker Repel (batched reads before writes to avoid layout thrashing)
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let rafId = 0;
    let latestX = -400;
    let latestY = -400;
    let inside = false;

    const updateFrame = () => {
      rafId = 0;
      const el = containerRef.current;
      if (!el) return;

      const vw = Math.max(window.innerWidth, 1);
      const vh = Math.max(window.innerHeight, 1);
      const nx = inside ? (latestX / vw - 0.5) * 2 : 0;
      const ny = inside ? (latestY / vh - 0.5) * 2 : 0;

      // Batch all DOM reads (offsetParent + getBoundingClientRect) BEFORE any style writes.
      const stickerTargets: Array<{ btn: HTMLButtonElement; mx: string; my: string }> = [];
      for (const btn of stickerRefs.current) {
        if (!btn || btn.offsetParent === null) continue;
        if (!inside) {
          stickerTargets.push({ btn, mx: "0px", my: "0px" });
          continue;
        }
        const rect = btn.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = cx - latestX;
        const dy = cy - latestY;
        const dist = Math.hypot(dx, dy);
        const radius = 165;
        if (dist > 0 && dist < radius) {
          const force = (1 - dist / radius) * 22;
          stickerTargets.push({
            btn,
            mx: `${((dx / dist) * force).toFixed(1)}px`,
            my: `${((dy / dist) * force).toFixed(1)}px`,
          });
        } else {
          stickerTargets.push({ btn, mx: "0px", my: "0px" });
        }
      }

      el.style.setProperty("--spot-x", `${latestX}px`);
      el.style.setProperty("--spot-y", `${latestY}px`);
      el.style.setProperty("--spot-opacity", inside ? "1" : "0");
      el.style.setProperty("--px", `${(-nx * 9).toFixed(2)}px`);
      el.style.setProperty("--py", `${(-ny * 9).toFixed(2)}px`);
      for (const item of stickerTargets) {
        item.btn.style.setProperty("--mag-x", item.mx);
        item.btn.style.setProperty("--mag-y", item.my);
      }
    };

    const schedule = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateFrame);
    };

    const onPointerMove = (event: PointerEvent) => {
      latestX = event.clientX;
      latestY = event.clientY;
      inside = true;
      schedule();
    };
    const onPointerLeave = () => {
      inside = false;
      schedule();
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const patternUrl = PATTERN_BY_SUBJECT[subject];
  const icons = SUBJECT_ICONS[subject];

  return (
    <>
      {/* เลเยอร์พื้นหลัง Study Doodle + Ambient Drift + Mouse Spotlight + Parallax */}
      <div
        ref={containerRef}
        aria-hidden="true"
        className="study-backdrop-root pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div
          className="study-doodle-base absolute -inset-8 transition-[background-image] duration-500"
          style={{ backgroundImage: `url("${patternUrl}")` }}
        />
        <div
          className="study-doodle-spotlight absolute -inset-8 transition-[background-image,opacity] duration-300"
          style={{ backgroundImage: `url("${patternUrl}")` }}
        />
      </div>

      {/* สติกเกอร์การเรียนขอบจอด้านนอก (ลอยนุ่ม ๆ + หลบเมาส์แบบแม่เหล็ก + กดเด้งเล่นได้) */}
      <div
        className={`pointer-events-none fixed inset-0 z-0 hidden overflow-hidden ${isNarrowLogin ? "xl:block" : "2xl:block"}`}
        aria-hidden="true"
      >
        {STICKER_SLOTS.map((slot, index) => {
          const IconComponent = icons[index % icons.length];
          const isPopped = poppedSticker === slot.id;
          return (
            <button
              key={slot.id}
              ref={(el) => { stickerRefs.current[index] = el; }}
              type="button"
              tabIndex={-1}
              onClick={() => {
                setPoppedSticker(slot.id);
                triggerStudyCelebration("small");
                if (stickerPopTimerRef.current !== null) {
                  window.clearTimeout(stickerPopTimerRef.current);
                }
                stickerPopTimerRef.current = window.setTimeout(() => {
                  stickerPopTimerRef.current = null;
                  setPoppedSticker((cur) => (cur === slot.id ? null : cur));
                }, 460);
              }}
              style={{
                top: `${slot.topPercent}%`,
                ...(slot.side === "left" ? { left: `${slot.offsetPx}px` } : { right: `${slot.offsetPx}px` }),
                ["--sticker-rot" as string]: `${slot.rotateDeg}deg`,
                ["--float-delay" as string]: `${slot.floatDelaySec}s`,
              }}
              className={`study-floating-sticker pointer-events-auto fixed flex h-12 w-12 cursor-pointer items-center justify-center rounded-2xl border-2 ${slot.bgClass} ${slot.borderClass} ${slot.iconColorClass} shadow-sm transition-shadow hover:shadow-md ${
                isPopped ? "study-sticker-pop" : ""
              }`}
              title="สติกเกอร์ห้องเรียน LearnZy"
            >
              <IconComponent className="h-5 w-5" />
            </button>
          );
        })}
      </div>

      {/* เลเยอร์กระดาษโปรยฉลอง (สีพื้นเรียบ 4 สีของแบรนด์) */}
      {confetti.length > 0 && (
        <div className="pointer-events-none fixed inset-0 z-[95] overflow-hidden" aria-hidden="true">
          {confetti.map((piece) => (
            <span
              key={piece.id}
              className="study-confetti-piece fixed -top-4"
              style={{
                left: `${piece.leftPercent}%`,
                backgroundColor: piece.color,
                width: piece.shape === "circle" ? "8px" : "9px",
                height: piece.shape === "rect" ? "13px" : "9px",
                borderRadius: piece.shape === "circle" ? "9999px" : "2px",
                animationDelay: `${piece.delayMs}ms`,
                animationDuration: `${piece.durationMs}ms`,
                ["--confetti-drift" as string]: `${piece.driftPx}px`,
                ["--confetti-rot" as string]: `${piece.rotateDeg}deg`,
                ...(piece.shape === "diamond" ? { clipPath: "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)" } : {}),
              }}
            />
          ))}
        </div>
      )}
    </>
  );
}
