"use client";

import { useEffect, useId, useState } from "react";
import { Award, CheckCircle2, Lock, Sparkles, Target, X } from "lucide-react";
import { useFeedback } from "@/components/FeedbackProvider";

export interface GoalItemData {
  id: number;
  studentName: string;
  classroomId: number | null;
  targetMajor: string;
  itemTheme: "rocket" | "crystal" | "robot" | "tree" | string;
  xp: number;
  stage: number;
  stageTitle: string;
  nextStageXp: number;
  stageProgressPercent: number;
  honestTurns: number;
  weeklyStreak: number;
  unlockedParts: string[];
  allParts: string[];
  evolved: boolean;
  notice: string;
}

const MAJOR_PRESETS = [
  "คณะวิศวกรรมศาสตร์",
  "คณะแพทยศาสตร์",
  "คณะวิทยาศาสตร์ / วิทยาการคอมพิวเตอร์",
  "คณะสถาปัตยกรรมศาสตร์",
  "คณะบริหารธุรกิจ / เศรษฐศาสตร์",
  "คณะครุศาสตร์ / ศึกษาศาสตร์",
];

const THEMES = [
  { key: "rocket", label: "จรวดสู่มหาวิทยาลัย" },
  { key: "crystal", label: "คริสตัลปัญญา" },
  { key: "robot", label: "หุ่นยนต์นักคิด" },
  { key: "tree", label: "ต้นไม้ความรู้" },
];

export function GoalItemArtwork({ theme, stage, size = 120 }: { theme: string; stage: number; size?: number }) {
  const activeStage = Math.max(1, Math.min(5, stage));
  const uid = useId();
  const treeAuraId = `treeAura-${uid}`;
  const crysGradId = `crysGrad-${uid}`;
  const rocketBodyId = `rocketBody-${uid}`;

  if (theme === "tree") {
    return (
      <svg width={size} height={size} viewBox="0 0 120 120" className="drop-shadow-sm" aria-label={`ไอเทมต้นไม้ความรู้ ขั้นที่ ${activeStage}`}>
        <defs>
          <radialGradient id={treeAuraId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#34d399" stopOpacity={activeStage >= 5 ? "0.45" : "0.18"} />
            <stop offset="100%" stopColor="#34d399" stopOpacity="0" />
          </radialGradient>
        </defs>
        {activeStage >= 4 && <circle cx="60" cy="58" r="52" fill={`url(#${treeAuraId})`} />}
        <ellipse cx="60" cy="102" rx="34" ry="8" fill="#cbd5e1" />
        <path d="M54 100 L56 68 L64 68 L66 100 Z" fill="#92400e" />
        {activeStage >= 2 && <path d="M58 76 L40 62 M62 72 L80 58" stroke="#92400e" strokeWidth="5" strokeLinecap="round" />}
        <circle cx="60" cy="56" r={activeStage >= 3 ? 24 : 15} fill="#10b981" />
        {activeStage >= 3 && (
          <>
            <circle cx="40" cy="58" r="15" fill="#059669" />
            <circle cx="80" cy="58" r="15" fill="#059669" />
          </>
        )}
        {activeStage >= 4 && <circle cx="60" cy="36" r="16" fill="#34d399" />}
        {activeStage >= 5 && (
          <>
            <circle cx="46" cy="46" r="4" fill="#fbbf24" />
            <circle cx="74" cy="48" r="4" fill="#fbbf24" />
            <circle cx="60" cy="28" r="5" fill="#fde047" />
          </>
        )}
      </svg>
    );
  }

  if (theme === "crystal") {
    return (
      <svg width={size} height={size} viewBox="0 0 120 120" className="drop-shadow-sm" aria-label={`ไอเทมคริสตัลปัญญา ขั้นที่ ${activeStage}`}>
        <defs>
          <linearGradient id={crysGradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#6366f1" />
          </linearGradient>
        </defs>
        {activeStage >= 4 && <circle cx="60" cy="60" r="48" fill="#e0e7ff" opacity="0.7" />}
        <ellipse cx="60" cy="103" rx="30" ry="7" fill="#cbd5e1" />
        <polygon points="60,24 80,62 60,96 40,62" fill={`url(#${crysGradId})`} />
        {activeStage >= 2 && <polygon points="60,24 80,62 60,62" fill="#818cf8" opacity="0.85" />}
        {activeStage >= 3 && (
          <>
            <polygon points="36,48 44,68 32,82 24,64" fill="#38bdf8" />
            <polygon points="84,48 96,64 88,82 76,68" fill="#6366f1" />
          </>
        )}
        {activeStage >= 4 && <ellipse cx="60" cy="62" rx="44" ry="12" fill="none" stroke="#a78bfa" strokeWidth="2.5" strokeDasharray="6 4" />}
        {activeStage >= 5 && <polygon points="60,8 65,20 77,20 67,27 71,38 60,31 49,38 53,27 43,20 55,20" fill="#fbbf24" />}
      </svg>
    );
  }

  if (theme === "robot") {
    return (
      <svg width={size} height={size} viewBox="0 0 120 120" className="drop-shadow-sm" aria-label={`ไอเทมหุ่นยนต์นักคิด ขั้นที่ ${activeStage}`}>
        {activeStage >= 5 && <circle cx="60" cy="60" r="52" fill="#ede9fe" />}
        <rect x="40" y="76" width="40" height="24" rx="8" fill="#6366f1" />
        {activeStage >= 2 && (
          <>
            <rect x="34" y="34" width="52" height="38" rx="14" fill="#4f46e5" />
            <rect x="44" y="45" width="32" height="16" rx="6" fill="#0f172a" />
            <circle cx="53" cy="53" r="3.5" fill="#38bdf8" />
            <circle cx="67" cy="53" r="3.5" fill="#38bdf8" />
          </>
        )}
        {activeStage >= 3 && (
          <>
            <rect x="20" y="78" width="14" height="18" rx="6" fill="#818cf8" />
            <rect x="86" y="78" width="14" height="18" rx="6" fill="#818cf8" />
          </>
        )}
        {activeStage >= 4 && (
          <>
            <line x1="60" y1="34" x2="60" y2="18" stroke="#6366f1" strokeWidth="4" strokeLinecap="round" />
            <circle cx="60" cy="15" r="6" fill="#f59e0b" />
          </>
        )}
        {activeStage >= 5 && <circle cx="60" cy="88" r="6" fill="#34d399" />}
      </svg>
    );
  }

  // Default: rocket (ประกอบร่างทีละชิ้นตาม Stage 1 -> 5)
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" className="drop-shadow-sm" aria-label={`ไอเทมจรวดสู่มหาวิทยาลัย ขั้นที่ ${activeStage}`}>
      <defs>
        <linearGradient id={rocketBodyId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#6366f1" />
          <stop offset="100%" stopColor="#4338ca" />
        </linearGradient>
      </defs>
      {activeStage >= 5 && <circle cx="60" cy="58" r="52" fill="#eef2ff" />}
      {/* Stage 1: Base / Blueprint core */}
      <rect x="48" y="64" width="24" height="24" rx="6" fill={activeStage >= 2 ? `url(#${rocketBodyId})` : "#94a3b8"} />
      {/* Stage 2: Nose Cone + Window */}
      {activeStage >= 2 && (
        <>
          <path d="M48 66 Q48 32 60 20 Q72 32 72 66 Z" fill={`url(#${rocketBodyId})`} />
          <circle cx="60" cy="48" r="7" fill="#38bdf8" stroke="#ffffff" strokeWidth="2.5" />
        </>
      )}
      {/* Stage 3: Analysis Wings */}
      {activeStage >= 3 && (
        <>
          <path d="M48 68 L30 88 L48 86 Z" fill="#ec4899" />
          <path d="M72 68 L90 88 L72 86 Z" fill="#ec4899" />
        </>
      )}
      {/* Stage 4: Integrity Thruster Flame */}
      {activeStage >= 4 && (
        <path d="M52 90 Q60 112 68 90 Q60 100 52 90 Z" fill="#f59e0b" />
      )}
      {/* Stage 5: Mastery Crown Stars */}
      {activeStage >= 5 && (
        <>
          <circle cx="28" cy="30" r="4" fill="#fbbf24" />
          <circle cx="92" cy="34" r="3.5" fill="#38bdf8" />
          <circle cx="88" cy="20" r="2.5" fill="#a855f7" />
          <circle cx="34" cy="18" r="2.5" fill="#34d399" />
        </>
      )}
    </svg>
  );
}

export function GoalItemModal({
  item,
  onClose,
  onSave,
}: {
  item: GoalItemData;
  onClose: () => void;
  onSave: (targetMajor: string, itemTheme: string) => Promise<void>;
}) {
  const [major, setMajor] = useState(item.targetMajor);
  const [theme, setTheme] = useState(item.itemTheme || "rocket");
  const [saving, setSaving] = useState(false);
  const feedback = useFeedback();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(major.trim() || item.targetMajor, theme);
      onClose();
    } catch (cause) {
      feedback.error(cause instanceof Error ? cause.message : "บันทึกเป้าหมายไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section role="dialog" aria-modal="true" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
              <Award className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-bold text-slate-900">ไอเทมเป้าหมายประจำตัวสู่มหาวิทยาลัย</h2>
              <p className="text-xs text-slate-500">วิวัฒนาการและประกอบร่างสมบูรณ์จากการคิดแก้โจทย์ด้วยตนเอง</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="ปิด">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-5 flex flex-col items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-5 sm:flex-row">
          <div className="flex h-32 w-32 shrink-0 items-center justify-center rounded-2xl bg-white shadow-xs ring-1 ring-slate-100">
            <GoalItemArtwork theme={theme} stage={item.stage} size={112} />
          </div>
          <div className="min-w-0 flex-1 text-center sm:text-left">
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-0.5 text-xs font-semibold text-white">
              <Sparkles className="h-3 w-3" /> {item.stageTitle}
            </span>
            <p className="mt-2 flex items-center justify-center gap-1.5 text-sm font-semibold text-slate-800 sm:justify-start">
              <Target className="h-4 w-4 text-amber-600" /> เป้าหมาย: {major || item.targetMajor}
            </p>
            <div className="mt-3">
              <div className="mb-1 flex justify-between text-xs text-slate-600">
                <span>พลังการคิดเอง: <strong>{item.xp} XP</strong></span>
                <span>{item.stage >= 5 ? "ร่างสมบูรณ์แล้ว!" : `ขั้นถัดไป ${item.nextStageXp} XP`}</span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-slate-200/80">
                <div
                  className="h-full rounded-full bg-blue-600 transition-all duration-700"
                  style={{ width: `${item.stageProgressPercent}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">
                รอบที่คิดตอบเองสำเร็จ: {item.honestTurns} ครั้ง (การวางข้อความจะไม่เพิ่ม XP)
              </p>
            </div>
          </div>
        </div>

        <div className="mb-5">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">ชิ้นส่วนที่ประกอบร่างแล้ว ({item.unlockedParts.length}/{item.allParts.length})</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {item.allParts.map((part, idx) => {
              const unlocked = Array.isArray(item.unlockedParts)
                ? item.unlockedParts.includes(part)
                : idx < item.stage;
              return (
                <div
                  key={part}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
                    unlocked ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-slate-200 bg-slate-50 text-slate-400"
                  }`}
                >
                  {unlocked ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> : <Lock className="h-3.5 w-3.5 shrink-0" />}
                  <span className="font-medium">{part}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-3 border-t border-slate-100 pt-4">
          <label className="block text-sm font-medium text-slate-700">
            คณะ/สาขาเป้าหมายในการศึกษาต่อ
            <input
              value={major}
              onChange={(e) => setMajor(e.target.value)}
              maxLength={120}
              placeholder="เช่น คณะวิศวกรรมศาสตร์ มหาวิทยาลัยแม่โจ้"
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-400"
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {MAJOR_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setMajor(preset)}
                className="rounded-full border border-slate-200 px-2.5 py-1 text-[11px] text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
              >
                {preset}
              </button>
            ))}
          </div>

          <div>
            <p className="mb-1.5 text-sm font-medium text-slate-700">รูปแบบไอเทมประจำตัว</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {THEMES.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTheme(t.key)}
                  className={`flex flex-col items-center rounded-xl border p-2 text-xs transition ${
                    theme === t.key ? "border-indigo-500 bg-indigo-50 font-semibold text-indigo-800" : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <GoalItemArtwork theme={t.key} stage={item.stage} size={44} />
                  <span className="mt-1 text-center">{t.label}</span>
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? "กำลังบันทึก…" : "บันทึกเป้าหมายและไอเทม"}
          </button>
        </div>
      </section>
    </div>
  );
}
