"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Award,
  BarChart3,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flame,
  Lock,
  MessageSquare,
  Play,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Target,
  Trophy,
  X,
} from "lucide-react";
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
  dreamCareer?: string;
  learningStyle?: string;
  personaSummary?: string;
  bonusSolvedCount?: number;
}

export interface TopicProgressEntry {
  key: string;
  label: string;
  value: number;
}

export interface AchievementItem {
  id: string;
  title: string;
  desc: string;
  current: number;
  target: number;
  unit: string;
  unlocked: boolean;
  action?: "boss";
}

export type ProgressHubTab = "progress" | "achievements" | "goal";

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

export function getProgressStatus(value: number): {
  label: string;
  badgeClass: string;
  barClass: string;
} {
  const safe = Math.max(0, Math.min(100, Math.round(value)));
  if (safe >= 100) {
    return {
      label: "เชี่ยวชาญแล้ว",
      badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
      barClass: "bg-emerald-500",
    };
  }
  if (safe >= 70) {
    return {
      label: "ใกล้ครบแล้ว",
      badgeClass: "border-teal-200 bg-teal-50 text-teal-700",
      barClass: "bg-teal-500",
    };
  }
  if (safe >= 30) {
    return {
      label: "กำลังเข้าใจ",
      badgeClass: "border-blue-200 bg-blue-50 text-blue-700",
      barClass: "bg-blue-600",
    };
  }
  return {
    label: "เพิ่งเริ่ม",
    badgeClass: "border-slate-200 bg-slate-100 text-slate-600",
    barClass: "bg-blue-500",
  };
}

export interface MasteryMedalInfo {
  level: number;
  shortLabel: string;
  title: string;
  icon: string;
  masteredCount: number;
  minMastered: number;
  nextTarget: number | null;
  nextTitle: string | null;
  pillClass: string;
  cardClass: string;
  iconBgClass: string;
}

export const MASTERY_MEDAL_TIERS = [
  {
    level: 1,
    minMastered: 1,
    shortLabel: "Lv.1",
    title: "เหรียญทองแดง",
    icon: "🥉",
    pillClass: "border-orange-300 bg-orange-50 text-orange-900",
    cardClass: "border-orange-200 bg-gradient-to-br from-orange-50 via-amber-50/50 to-white",
    iconBgClass: "bg-orange-100 ring-orange-300",
  },
  {
    level: 2,
    minMastered: 2,
    shortLabel: "Lv.2",
    title: "เหรียญเงิน",
    icon: "🥈",
    pillClass: "border-sky-300 bg-sky-50 text-sky-900",
    cardClass: "border-sky-200 bg-gradient-to-br from-sky-50 via-slate-50 to-white",
    iconBgClass: "bg-sky-100 ring-sky-300",
  },
  {
    level: 3,
    minMastered: 3,
    shortLabel: "Lv.3",
    title: "เหรียญทอง",
    icon: "🥇",
    pillClass: "border-amber-400 bg-amber-50 text-amber-950",
    cardClass: "border-amber-300 bg-gradient-to-br from-amber-50 via-yellow-50/70 to-white",
    iconBgClass: "bg-amber-100 ring-amber-400",
  },
  {
    level: 4,
    minMastered: 5,
    shortLabel: "Lv.4",
    title: "เหรียญแพลทินัม",
    icon: "💎",
    pillClass: "border-indigo-300 bg-indigo-50 text-indigo-950",
    cardClass: "border-indigo-200 bg-gradient-to-br from-cyan-50 via-indigo-50/70 to-white",
    iconBgClass: "bg-indigo-100 ring-indigo-300",
  },
  {
    level: 5,
    minMastered: 7,
    shortLabel: "Lv.5 MAX",
    title: "ปรมาจารย์มงกุฎ",
    icon: "👑",
    pillClass: "border-violet-400 bg-violet-50 text-violet-950",
    cardClass: "border-violet-300 bg-gradient-to-br from-violet-50 via-amber-50/60 to-white",
    iconBgClass: "bg-violet-100 ring-violet-400",
  },
] as const;

export function getMasteryLevelMedal(masteredCount: number): MasteryMedalInfo {
  const safeCount = Math.max(0, Math.floor(masteredCount));
  let matchedIndex = -1;
  for (let i = 0; i < MASTERY_MEDAL_TIERS.length; i++) {
    if (safeCount >= MASTERY_MEDAL_TIERS[i].minMastered) {
      matchedIndex = i;
    }
  }
  if (matchedIndex < 0) {
    const first = MASTERY_MEDAL_TIERS[0];
    return {
      level: 0,
      shortLabel: "Lv.0",
      title: "ผู้เริ่มต้น",
      icon: "🌱",
      masteredCount: safeCount,
      minMastered: 0,
      nextTarget: first.minMastered,
      nextTitle: first.title,
      pillClass: "border-slate-200 bg-slate-50 text-slate-600",
      cardClass: "border-slate-200 bg-slate-50/80",
      iconBgClass: "bg-slate-100 ring-slate-200",
    };
  }
  const tier = MASTERY_MEDAL_TIERS[matchedIndex];
  const next = MASTERY_MEDAL_TIERS[matchedIndex + 1] ?? null;
  return {
    level: tier.level,
    shortLabel: tier.shortLabel,
    title: tier.title,
    icon: tier.icon,
    masteredCount: safeCount,
    minMastered: tier.minMastered,
    nextTarget: next ? next.minMastered : null,
    nextTitle: next ? next.title : null,
    pillClass: tier.pillClass,
    cardClass: tier.cardClass,
    iconBgClass: tier.iconBgClass,
  };
}

export function MasteryLevelCard({
  masteredCount,
  masteredTopicLabels = [],
  otherRoomsMasteredCount = 0,
  compact = false,
}: {
  masteredCount: number;
  masteredTopicLabels?: string[];
  otherRoomsMasteredCount?: number;
  compact?: boolean;
}) {
  const medal = getMasteryLevelMedal(masteredCount);
  const currentRoomCount = Math.max(0, medal.masteredCount - Math.max(0, otherRoomsMasteredCount));
  const remaining = medal.nextTarget !== null ? Math.max(1, medal.nextTarget - medal.masteredCount) : 0;

  return (
    <div className={`rounded-2xl border p-3.5 ${medal.cardClass}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-2xl ring-2 ${medal.iconBgClass}`}>
            <span aria-hidden="true">{medal.icon}</span>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${medal.pillClass}`}>
                {medal.shortLabel}
              </span>
              <span className="truncate text-sm font-extrabold text-slate-900">{medal.title}</span>
            </div>
            <p className="mt-0.5 text-[11px] font-medium text-slate-600">
              พิชิตบทเรียนครบ 100% แล้ว{" "}
              <strong className="font-extrabold text-slate-900">{medal.masteredCount}</strong> บท
              {otherRoomsMasteredCount > 0 && (
                <span className="ml-1 text-[10px] text-slate-500">
                  (ห้องนี้ {currentRoomCount} + วิชาอื่น {otherRoomsMasteredCount})
                </span>
              )}
            </p>
          </div>
        </div>
        <span className="shrink-0 text-right text-[10px] font-bold text-slate-500">
          {medal.nextTitle ? (
            <>
              อีก {remaining} บท
              <br />
              → {medal.nextTitle}
            </>
          ) : (
            <span className="text-violet-700">ระดับสูงสุดแล้ว!</span>
          )}
        </span>
      </div>

      {/* 5-tier medal roadmap */}
      <div className={`mt-2.5 grid grid-cols-5 gap-1.5 ${compact ? "" : "pt-0.5"}`}>
        {MASTERY_MEDAL_TIERS.map((tier) => {
          const unlocked = medal.masteredCount >= tier.minMastered;
          const isCurrent = medal.level === tier.level;
          return (
            <div
              key={tier.level}
              title={`${tier.shortLabel} · ${tier.title} (ครบ 100% ${tier.minMastered} บท)`}
              className={`flex flex-col items-center rounded-xl border px-1 py-1.5 text-center transition ${
                isCurrent
                  ? `${tier.pillClass} ring-1 ring-amber-400 shadow-xs`
                  : unlocked
                    ? "border-emerald-200 bg-white text-slate-800"
                    : "border-slate-200/80 bg-white/60 text-slate-400 opacity-65"
              }`}
            >
              <span className={`text-base leading-none ${unlocked ? "" : "grayscale"}`} aria-hidden="true">
                {tier.icon}
              </span>
              <span className="mt-1 text-[9px] font-extrabold leading-none">{tier.shortLabel}</span>
            </div>
          );
        })}
      </div>

      {masteredTopicLabels.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1 border-t border-slate-200/70 pt-2">
          <span className="text-[10px] font-bold text-slate-500">บท 100%:</span>
          {masteredTopicLabels.map((label) => (
            <span
              key={label}
              className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800"
            >
              ✓ {label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function buildAchievements(input: {
  selfSolvedCount: number;
  honestTurns?: number;
  bestCombo: number;
  defeatedBossCount: number;
  maxTopicProgress: number;
  goalStage?: number;
}): AchievementItem[] {
  const honestCount = Math.max(0, input.selfSolvedCount, input.honestTurns ?? 0);
  const combo = Math.max(0, input.bestCombo);
  const bossWins = Math.max(0, input.defeatedBossCount);
  const maxPct = Math.max(0, Math.min(100, Math.round(input.maxTopicProgress)));
  const hasGoal = typeof input.goalStage === "number" && input.goalStage > 0;
  const stage = Math.max(0, input.goalStage ?? 0);

  return [
    {
      id: "first-step",
      title: "ก้าวแรกนักคิด",
      desc: "คิดและตอบคำถามด้วยตนเองสำเร็จ 1 ข้อ",
      current: Math.min(honestCount, 1),
      target: 1,
      unit: "ข้อ",
      unlocked: honestCount >= 1,
    },
    {
      id: "honest",
      title: "นักคิดไม่พึ่งเฉลย",
      desc: "คิดแก้โจทย์ด้วยตนเองสำเร็จครบ 3 ข้อ",
      current: Math.min(honestCount, 3),
      target: 3,
      unit: "ข้อ",
      unlocked: honestCount >= 3,
    },
    {
      id: "combo",
      title: "ไฟคอมโบ 3 รวด",
      desc: "ตอบถูกติดต่อกัน 3 ข้อขึ้นไป",
      current: Math.min(combo, 3),
      target: 3,
      unit: "x",
      unlocked: combo >= 3,
    },
    {
      id: "boss",
      title: "ผู้ปราบบอสประจำบท",
      desc: "ชนะท้าดวลบอสครบ 3 ข้ออย่างน้อย 1 ครั้ง",
      current: Math.min(bossWins, 1),
      target: 1,
      unit: "ครั้ง",
      unlocked: bossWins >= 1,
      action: "boss",
    },
    {
      id: "mastery",
      title: "พิชิตบทแรก 100%",
      desc: "ทำความเข้าใจบทเรียนใดก็ได้เต็ม 100%",
      current: maxPct,
      target: 100,
      unit: "%",
      unlocked: maxPct >= 100,
    },
    hasGoal
      ? {
          id: "goal-stage",
          title: "อัปเกรดไอเทมขั้น 3",
          desc: "สะสม XP จากการคิดเองจนไอเทมถึงขั้นที่ 3",
          current: Math.min(stage, 3),
          target: 3,
          unit: "ขั้น",
          unlocked: stage >= 3,
        }
      : {
          id: "deep-thinker",
          title: "นักคิดตัวจริง",
          desc: "คิดแก้โจทย์ด้วยตนเองสะสมครบ 10 ข้อ",
          current: Math.min(honestCount, 10),
          target: 10,
          unit: "ข้อ",
          unlocked: honestCount >= 10,
        },
  ];
}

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
      <rect x="48" y="64" width="24" height="24" rx="6" fill={activeStage >= 2 ? `url(#${rocketBodyId})` : "#94a3b8"} />
      {activeStage >= 2 && (
        <>
          <path d="M48 66 Q48 32 60 20 Q72 32 72 66 Z" fill={`url(#${rocketBodyId})`} />
          <circle cx="60" cy="48" r="7" fill="#38bdf8" stroke="#ffffff" strokeWidth="2.5" />
        </>
      )}
      {activeStage >= 3 && (
        <>
          <path d="M48 68 L30 88 L48 86 Z" fill="#ec4899" />
          <path d="M72 68 L90 88 L72 86 Z" fill="#ec4899" />
        </>
      )}
      {activeStage >= 4 && (
        <path d="M52 90 Q60 112 68 90 Q60 100 52 90 Z" fill="#f59e0b" />
      )}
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

export function ProgressHubModal({
  initialTab = "progress",
  topics,
  achievements,
  goalItem,
  otherRoomsMasteredCount = 0,
  comboStreak,
  bestCombo,
  selfSolvedCount,
  bossActive,
  canChat,
  onClose,
  onSaveGoalItem,
  onPracticeTopic,
  onStartBoss,
  onOpenPersonaChat,
}: {
  initialTab?: ProgressHubTab;
  topics: TopicProgressEntry[];
  achievements: AchievementItem[];
  goalItem: GoalItemData | null;
  otherRoomsMasteredCount?: number;
  comboStreak: number;
  bestCombo: number;
  selfSolvedCount: number;
  bossActive: boolean;
  canChat: boolean;
  onClose: () => void;
  onSaveGoalItem?: (
    targetMajor: string,
    itemTheme: string,
    extras?: { dreamCareer?: string; learningStyle?: string; personaSummary?: string },
  ) => Promise<void>;
  onPracticeTopic?: (topicLabel: string) => void;
  onStartBoss?: () => void;
  onOpenPersonaChat?: () => void;
}) {
  const safeInitialTab: ProgressHubTab = initialTab === "goal" && !goalItem ? "progress" : initialTab;
  const [activeTab, setActiveTab] = useState<ProgressHubTab>(safeInitialTab);
  const [major, setMajor] = useState(goalItem?.targetMajor || "");
  const [theme, setTheme] = useState(goalItem?.itemTheme || "rocket");
  const [dreamCareer, setDreamCareer] = useState(goalItem?.dreamCareer || "");
  const [learningStyle, setLearningStyle] = useState(goalItem?.learningStyle || "");
  const [showGoalEditor, setShowGoalEditor] = useState(false);
  const [saving, setSaving] = useState(false);
  const feedback = useFeedback();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const unlockedCount = achievements.filter((a) => a.unlocked).length;
  const masteredTopics = topics.filter((t) => t.value >= 100).length;
  const avgProgress = topics.length > 0
    ? Math.round(topics.reduce((sum, t) => sum + t.value, 0) / topics.length)
    : 0;
  const honestCount = Math.max(selfSolvedCount, goalItem?.honestTurns ?? 0);

  const handleSaveGoal = async () => {
    if (!goalItem || !onSaveGoalItem) return;
    setSaving(true);
    try {
      await onSaveGoalItem(major.trim() || goalItem.targetMajor, theme, {
        dreamCareer: dreamCareer.trim(),
        learningStyle: learningStyle.trim(),
        personaSummary: goalItem.personaSummary,
      });
      setShowGoalEditor(false);
    } catch (cause) {
      feedback.error(cause instanceof Error ? cause.message : "บันทึกเป้าหมายไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-4"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="progress-hub-title"
        className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-h-[88dvh] sm:rounded-3xl"
      >
        {/* Header + Summary Strip */}
        <div className="shrink-0 border-b border-slate-100 px-4 pb-3 pt-4 sm:px-6 sm:pt-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <Trophy className="h-5 w-5" />
              </div>
              <div>
                <h2 id="progress-hub-title" className="text-base font-extrabold text-slate-900">
                  ความคืบหน้า & ความสำเร็จ
                </h2>
                <p className="text-[11px] text-slate-500">
                  ติดตามบทเรียน เหรียญตรา และไอเทมเป้าหมายในที่เดียว
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100"
              aria-label="ปิด"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* 3 Glanceable KPI Chips */}
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-2.5 py-2 text-center">
              <p className="text-[10px] font-bold text-emerald-800">เข้าใจเฉลี่ย</p>
              <p className="mt-0.5 text-sm font-extrabold text-emerald-900">
                {avgProgress}%
                {topics.length > 0 && (
                  <span className="ml-1 text-[10px] font-semibold text-emerald-700">
                    ({masteredTopics}/{topics.length} บท)
                  </span>
                )}
              </p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-center">
              <p className="text-[10px] font-bold text-amber-800">ความสำเร็จ</p>
              <p className="mt-0.5 text-sm font-extrabold text-amber-900">
                {unlockedCount}/{achievements.length} เหรียญ
              </p>
            </div>
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-2.5 py-2 text-center">
              <p className="text-[10px] font-bold text-blue-800">
                {goalItem ? `ไอเทม ขั้น ${goalItem.stage}/5` : "คิดแก้โจทย์เอง"}
              </p>
              <p className="mt-0.5 text-sm font-extrabold text-blue-900">
                {goalItem ? `${goalItem.xp} XP` : `${honestCount} ข้อ`}
              </p>
            </div>
          </div>

          {/* Tabs */}
          <div className={`mt-3 grid rounded-xl bg-slate-100 p-1 ${goalItem ? "grid-cols-3" : "grid-cols-2"}`}>
            <button
              type="button"
              onClick={() => setActiveTab("progress")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-bold transition ${
                activeTab === "progress" ? "bg-white text-blue-700 shadow-xs" : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              ความคืบหน้า
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("achievements")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-bold transition ${
                activeTab === "achievements" ? "bg-white text-amber-700 shadow-xs" : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <Trophy className="h-3.5 w-3.5" />
              เหรียญตรา ({unlockedCount}/{achievements.length})
            </button>
            {goalItem && (
              <button
                type="button"
                onClick={() => setActiveTab("goal")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-bold transition ${
                  activeTab === "goal" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-500 hover:text-slate-700"
                }`}
              >
                <Award className="h-3.5 w-3.5" />
                ไอเทมเป้าหมาย
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Tab Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6">
          {activeTab === "progress" && (
            <div className="space-y-3">
              {/* Mini stat pills */}
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  คิดตอบเองสำเร็จ {honestCount} ข้อ
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-900">
                  <Flame className="h-3.5 w-3.5 text-amber-600" />
                  คอมโบปัจจุบัน {comboStreak}x (สูงสุด {bestCombo}x)
                </span>
              </div>

              {topics.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-8 text-center">
                  <p className="text-sm font-bold text-slate-700">ยังไม่มีความคืบหน้าในห้องเรียนนี้</p>
                  <p className="mt-1 text-xs text-slate-500">
                    เริ่มถามหรือตอบคำถามกับพี่ LZ แล้วระบบจะแยกความเข้าใจของแต่ละหัวข้อให้อัตโนมัติ
                  </p>
                  {canChat && (
                    <button
                      type="button"
                      onClick={onClose}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-blue-700"
                    >
                      <Play className="h-3.5 w-3.5" />
                      กลับไปเริ่มคุยกับพี่ LZ
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {topics.map((topic) => {
                    const status = getProgressStatus(topic.value);
                    return (
                      <article key={topic.key} className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="truncate text-sm font-bold text-slate-900">{topic.label}</h3>
                            <span className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${status.badgeClass}`}>
                              {status.label}
                            </span>
                          </div>
                          <span className="shrink-0 text-base font-extrabold text-slate-900">{topic.value}%</span>
                        </div>
                        <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${status.barClass}`}
                            style={{ width: `${topic.value}%` }}
                          />
                        </div>
                        {canChat && (onPracticeTopic || (topic.value >= 60 && onStartBoss && !bossActive)) && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            {onPracticeTopic && (
                              <button
                                type="button"
                                onClick={() => {
                                  onPracticeTopic(topic.label);
                                  onClose();
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-700 transition hover:bg-blue-100"
                              >
                                <Play className="h-3 w-3" />
                                {topic.value >= 100 ? "ทบทวนหัวข้อนี้" : "เรียนต่อหัวข้อนี้"}
                              </button>
                            )}
                            {topic.value >= 60 && onStartBoss && !bossActive && (
                              <button
                                type="button"
                                onClick={() => {
                                  onStartBoss();
                                  onClose();
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-500 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-rose-600"
                              >
                                <Swords className="h-3 w-3" />
                                ท้าดวลบอส
                              </button>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}

              <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] leading-5 text-slate-500">
                ความคืบหน้าเพิ่มขึ้นเมื่ออธิบายหรือตอบคำถามถูกต้องด้วยตนเอง และลดลงหากตอบคลาดเคลื่อน (การขอคำใบ้หรือให้สรุปจะไม่เพิ่มคะแนน)
              </p>
            </div>
          )}

          {activeTab === "achievements" && (
            <div className="space-y-3">
              <MasteryLevelCard
                masteredCount={masteredTopics + Math.max(0, otherRoomsMasteredCount)}
                otherRoomsMasteredCount={otherRoomsMasteredCount}
                masteredTopicLabels={topics.filter((t) => t.value >= 100).map((t) => t.label)}
              />

              <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
                <div className="flex items-center justify-between text-xs font-bold text-amber-950">
                  <span>ปลดล็อกเหรียญตราแล้ว</span>
                  <span>{unlockedCount} / {achievements.length} เหรียญ</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-amber-200/70">
                  <div
                    className="h-full rounded-full bg-amber-500 transition-all duration-500"
                    style={{ width: `${achievements.length > 0 ? Math.round((unlockedCount / achievements.length) * 100) : 0}%` }}
                  />
                </div>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {achievements.map((badge) => {
                  const pct = badge.target > 0 ? Math.min(100, Math.round((badge.current / badge.target) * 100)) : 0;
                  return (
                    <div
                      key={badge.id}
                      className={`flex flex-col justify-between rounded-2xl border p-3.5 transition ${
                        badge.unlocked
                          ? "border-emerald-300 bg-emerald-50/40 shadow-xs"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm ${
                                badge.unlocked ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-400"
                              }`}
                            >
                              {badge.unlocked ? "🏅" : <Lock className="h-3.5 w-3.5" />}
                            </span>
                            <h3 className="text-xs font-extrabold text-slate-900">{badge.title}</h3>
                          </div>
                          {badge.unlocked && (
                            <span className="shrink-0 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              สำเร็จ
                            </span>
                          )}
                        </div>
                        <p className="mt-2 text-[11px] leading-4 text-slate-600">{badge.desc}</p>
                      </div>

                      <div className="mt-3">
                        <div className="mb-1 flex items-center justify-between text-[10px] font-bold">
                          <span className={badge.unlocked ? "text-emerald-700" : "text-slate-500"}>
                            {badge.unlocked
                              ? "ปลดล็อกเรียบร้อย"
                              : `ความคืบหน้า ${badge.current}/${badge.target}${badge.unit === "%" || badge.unit === "x" ? badge.unit : ` ${badge.unit}`}`}
                          </span>
                          <span className="text-slate-500">{pct}%</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${badge.unlocked ? "bg-emerald-500" : "bg-amber-400"}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        {!badge.unlocked && badge.action === "boss" && canChat && onStartBoss && !bossActive && (
                          <button
                            type="button"
                            onClick={() => {
                              onStartBoss();
                              onClose();
                            }}
                            className="mt-2.5 inline-flex items-center gap-1 rounded-lg bg-rose-500 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-rose-600"
                          >
                            <Swords className="h-3 w-3" />
                            ท้าดวลบอสเลย
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === "goal" && goalItem && (
            <div className="space-y-4">
              <div className="flex flex-col items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:flex-row">
                <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-2xl bg-white shadow-xs ring-1 ring-slate-100">
                  <GoalItemArtwork theme={showGoalEditor ? theme : goalItem.itemTheme} stage={goalItem.stage} size={100} />
                </div>
                <div className="min-w-0 flex-1 text-center sm:text-left">
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-0.5 text-xs font-semibold text-white">
                    <Sparkles className="h-3 w-3" /> {goalItem.stageTitle}
                  </span>
                  <p className="mt-2 flex items-center justify-center gap-1.5 text-sm font-bold text-slate-800 sm:justify-start">
                    <Target className="h-4 w-4 shrink-0 text-amber-600" />
                    <span className="truncate">{showGoalEditor ? (major || goalItem.targetMajor) : goalItem.targetMajor}</span>
                  </p>
                  <div className="mt-3">
                    <div className="mb-1 flex justify-between text-xs text-slate-600">
                      <span>พลังการคิดเอง: <strong>{goalItem.xp} XP</strong></span>
                      <span>{goalItem.stage >= 5 ? "ร่างสมบูรณ์แล้ว!" : `ขั้นถัดไป ${goalItem.nextStageXp} XP`}</span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-slate-200/80">
                      <div
                        className="h-full rounded-full bg-blue-600 transition-all duration-700"
                        style={{ width: `${goalItem.stageProgressPercent}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      รอบที่คิดตอบเองสำเร็จ: {goalItem.honestTurns} ครั้ง (การวางข้อความจะไม่เพิ่ม XP)
                    </p>
                    <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
                      <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold text-teal-800">
                        <Sparkles className="h-3 w-3" />
                        โจทย์ Bonus สายอาชีพที่พิชิตแล้ว {goalItem.bonusSolvedCount ?? 0} ข้อ
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1 text-xs">
                    <p className="flex items-center gap-1.5 font-bold text-indigo-950">
                      <Briefcase className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                      <span>อาชีพในฝัน: {goalItem.dreamCareer || "ยังไม่ได้ตั้งค่า"}</span>
                    </p>
                    <p className="text-slate-600">
                      สไตล์การเรียนที่ชอบ: <span className="font-semibold text-slate-800">{goalItem.learningStyle || "ยังไม่ได้ระบุ"}</span>
                    </p>
                    {goalItem.personaSummary && (
                      <p className="text-[11px] text-slate-500">{goalItem.personaSummary}</p>
                    )}
                  </div>
                  {onOpenPersonaChat && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPersonaChat();
                      }}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-indigo-700"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      คุยกับพี่ LZ ตั้งค่าอาชีพ
                    </button>
                  )}
                </div>
                <p className="mt-2 text-[11px] font-medium text-slate-500">
                  แต้ม XP ใช้สะท้อนความตั้งใจฝึกฝน ไม่นำไปตัดเกรด
                </p>
              </div>

              {(() => {
                const allParts = Array.isArray(goalItem.allParts) ? goalItem.allParts : [];
                const unlockedParts = Array.isArray(goalItem.unlockedParts) ? goalItem.unlockedParts : [];
                return (
              <div>
                <h3 className="mb-2 text-xs font-bold text-slate-600">
                  ชิ้นส่วนที่ประกอบร่างแล้ว ({unlockedParts.length}/{allParts.length})
                </h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {allParts.map((part, idx) => {
                    const unlocked = unlockedParts.length > 0
                      ? unlockedParts.includes(part)
                      : idx < goalItem.stage;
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
                );
              })()}

              {/* Collapsible goal/theme editor so viewing stays clutter-free */}
              {onSaveGoalItem && (
                <div className="rounded-2xl border border-slate-200 bg-white">
                  <button
                    type="button"
                    onClick={() => {
                      setShowGoalEditor((open) => {
                        if (!open) {
                          setMajor(goalItem.targetMajor || "");
                          setTheme(goalItem.itemTheme || "rocket");
                          setDreamCareer(goalItem.dreamCareer || "");
                          setLearningStyle(goalItem.learningStyle || "");
                        }
                        return !open;
                      });
                    }}
                    className="flex w-full items-center justify-between px-4 py-3 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                  >
                    <span className="inline-flex items-center gap-2">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-600" />
                      ปรับแต่งคณะเป้าหมาย / เปลี่ยนรูปแบบไอเทม
                    </span>
                    {showGoalEditor ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
                  </button>

                  {showGoalEditor && (
                    <div className="space-y-3 border-t border-slate-100 p-4">
                      <label className="block text-xs font-bold text-slate-700">
                        คณะ/สาขาเป้าหมายในการศึกษาต่อ
                        <input
                          value={major}
                          onChange={(e) => setMajor(e.target.value)}
                          maxLength={120}
                          placeholder="เช่น คณะวิศวกรรมศาสตร์ มหาวิทยาลัยแม่โจ้"
                          className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-base outline-none focus:border-indigo-400 sm:text-sm"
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

                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="block text-xs font-bold text-slate-700">
                          อาชีพในฝัน
                          <input
                            value={dreamCareer}
                            onChange={(e) => setDreamCareer(e.target.value)}
                            maxLength={120}
                            placeholder="เช่น แพทย์, นักพัฒนาเกม, วิศวกร AI"
                            className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-base outline-none focus:border-indigo-400 sm:text-sm"
                          />
                        </label>
                        <label className="block text-xs font-bold text-slate-700">
                          สไตล์การเรียนที่ชอบ
                          <input
                            value={learningStyle}
                            onChange={(e) => setLearningStyle(e.target.value)}
                            maxLength={160}
                            placeholder="เช่น อธิบายสั้นกระชับ, ยกตัวอย่างเห็นภาพ"
                            className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-base outline-none focus:border-indigo-400 sm:text-sm"
                          />
                        </label>
                      </div>

                      <div>
                        <p className="mb-1.5 text-xs font-bold text-slate-700">รูปแบบไอเทมประจำตัว</p>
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
                              <GoalItemArtwork theme={t.key} stage={goalItem.stage} size={44} />
                              <span className="mt-1 text-center">{t.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleSaveGoal()}
                        className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        {saving ? "กำลังบันทึก…" : "บันทึกเป้าหมายและไอเทม"}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

const INITIAL_STUDENT_SUGGESTIONS = [
  "อยากเป็นแพทย์ / สายสุขภาพ",
  "อยากเป็นนักพัฒนาเกม / วิศวกร AI",
  "อยากเป็นเจ้าของธุรกิจ / สถาปนิก",
  "ยังไม่แน่ใจ แต่อยากเก่งวิชานี้",
];

function buildInitialStudentPersonaMessage(subjectName: string): PersonaChatMessage {
  return {
    role: "assistant",
    content: `สวัสดีครับ! พี่ LZ ขอชวนคุยถาม-ตอบสั้น ๆ 3 คำถาม เพื่อรู้จักบุคลิกและสไตล์การเรียนของคุณ จะได้ปรับการสอนวิชา${subjectName} ให้เข้ามือที่สุด — ตอนนี้คุณสนใจเรื่องไหน หรือโตขึ้นอยากทำอาชีพอะไรครับ?`,
  };
}

interface PersonaChatMessage {
  role: "user" | "assistant";
  content: string;
}

export function CareerPersonaModal({
  classroomId,
  subjectName,
  goalItem,
  apiUrl,
  authFetch,
  onClose,
  onSaved,
}: {
  classroomId: number | null;
  subjectName: string;
  goalItem: GoalItemData | null;
  apiUrl: string;
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onClose: () => void;
  onSaved: (updated: GoalItemData, startBonus?: boolean) => void;
}) {
  const [messages, setMessages] = useState<PersonaChatMessage[]>(() => [
    buildInitialStudentPersonaMessage(subjectName),
  ]);
  const [suggestedReplies, setSuggestedReplies] = useState<string[]>(INITIAL_STUDENT_SUGGESTIONS);
  const [traits, setTraits] = useState<string[]>([]);
  const [step, setStep] = useState<number>(1);
  const [totalSteps, setTotalSteps] = useState<number>(3);
  const [chatInput, setChatInput] = useState("");
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [dreamCareer, setDreamCareer] = useState(goalItem?.dreamCareer || "");
  const [learningStyle, setLearningStyle] = useState(goalItem?.learningStyle || "");
  const [personaSummary, setPersonaSummary] = useState(goalItem?.personaSummary || "");
  const [readyToSave, setReadyToSave] = useState(Boolean(goalItem?.personaSummary || goalItem?.dreamCareer));
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const resetInterview = () => {
    setMessages([buildInitialStudentPersonaMessage(subjectName)]);
    setSuggestedReplies(INITIAL_STUDENT_SUGGESTIONS);
    setTraits([]);
    setDreamCareer("");
    setLearningStyle("");
    setPersonaSummary("");
    setStep(1);
    setTotalSteps(3);
    setReadyToSave(false);
    setErrorMsg("");
    setChatInput("");
  };

  const sendPersonaTurn = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending || !classroomId) return;
    const nextMessages: PersonaChatMessage[] = [...messages, { role: "user", content: trimmed }];
    setMessages(nextMessages);
    setChatInput("");
    setErrorMsg("");
    setSending(true);
    try {
      const res = await authFetch(`${apiUrl}/student/goal-item/persona-chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classroomId, messages: nextMessages }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        reply?: string;
        dreamCareer?: string;
        learningStyle?: string;
        personaSummary?: string;
        traits?: string[];
        suggestedReplies?: string[];
        step?: number;
        totalSteps?: number;
        readyToSave?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.message || data.error || "ไม่สามารถคุยกับพี่ LZ ได้ในขณะนี้");
      }
      if (data.reply) {
        setMessages((cur) => [...cur, { role: "assistant", content: data.reply! }]);
      }
      if (typeof data.dreamCareer === "string" && data.dreamCareer.trim()) {
        setDreamCareer(data.dreamCareer.trim());
      }
      if (typeof data.learningStyle === "string" && data.learningStyle.trim()) {
        setLearningStyle(data.learningStyle.trim());
      }
      if (typeof data.personaSummary === "string" && data.personaSummary.trim()) {
        setPersonaSummary(data.personaSummary.trim());
      }
      if (Array.isArray(data.traits)) {
        setTraits(data.traits.filter((t): t is string => typeof t === "string" && t.trim().length > 0));
      }
      if (Array.isArray(data.suggestedReplies)) {
        setSuggestedReplies(data.suggestedReplies.filter((s): s is string => typeof s === "string" && s.trim().length > 0));
      } else {
        setSuggestedReplies([]);
      }
      if (typeof data.step === "number" && data.step > 0) setStep(data.step);
      if (typeof data.totalSteps === "number" && data.totalSteps > 0) setTotalSteps(data.totalSteps);
      if (typeof data.readyToSave === "boolean") {
        setReadyToSave(data.readyToSave);
      }
    } catch (cause) {
      setMessages(messages);
      setErrorMsg(cause instanceof Error ? cause.message : "เกิดข้อผิดพลาดในการสนทนา");
    } finally {
      setSending(false);
    }
  };

  const canSaveAnyPersona = Boolean(dreamCareer.trim() || personaSummary.trim() || learningStyle.trim());
  const canStartBonus = Boolean(dreamCareer.trim() || personaSummary.trim());

  const handleSavePersona = async (startBonus: boolean) => {
    if (!classroomId || saving || !canSaveAnyPersona) return;
    setSaving(true);
    setErrorMsg("");
    try {
      const res = await authFetch(`${apiUrl}/student/goal-item`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentName: goalItem?.studentName || "",
          classroomId,
          targetMajor: goalItem?.targetMajor || "",
          itemTheme: goalItem?.itemTheme || "rocket",
          dreamCareer: dreamCareer.trim(),
          learningStyle: learningStyle.trim(),
          personaSummary: personaSummary.trim(),
        }),
      });
      const updated = (await res.json().catch(() => ({}))) as GoalItemData & { message?: string; error?: string };
      if (!res.ok) {
        throw new Error(updated.message || updated.error || "บันทึก Persona ไม่สำเร็จ");
      }
      onSaved(updated as GoalItemData, startBonus);
    } catch (cause) {
      setErrorMsg(cause instanceof Error ? cause.message : "บันทึก Persona ไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="career-persona-title"
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-h-[88dvh] sm:rounded-3xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <Briefcase className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="career-persona-title" className="text-base font-extrabold text-slate-900">
                  สัมภาษณ์สร้าง Persona บุคลิกผู้เรียน
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    readyToSave
                      ? "bg-teal-100 text-teal-800"
                      : "bg-indigo-100 text-indigo-800"
                  }`}
                >
                  {readyToSave ? "พร้อมบันทึก Persona" : `คำถามที่ ${step}/${totalSteps}`}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                คุยถาม-ตอบกับพี่ LZ เพื่อเก็บตัวตน สไตล์ที่ชอบ และอาชีพในฝันให้ตรงใจคุณ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100"
            aria-label="ปิด"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3.5 sm:px-6">
          {/* Interactive Q&A chat thread */}
          <div className="max-h-56 space-y-2.5 overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            {messages.map((msg, idx) => (
              <div key={idx} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                    msg.role === "user"
                      ? "bg-indigo-600 text-white"
                      : "border border-slate-200 bg-white text-slate-800"
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            ))}
            {sending && (
              <div className="flex justify-start">
                <span className="rounded-2xl border border-slate-200 bg-white px-3.5 py-2 text-[11px] text-slate-500">
                  พี่ LZ กำลังทำความรู้จักและสรุป Persona…
                </span>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Dynamic quick-answer pills matching the current question */}
          {suggestedReplies.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-slate-600">เลือกตอบด่วน (หรือพิมพ์คำตอบของคุณด้านล่าง):</p>
              <div className="flex flex-wrap gap-1.5">
                {suggestedReplies.map((pill) => (
                  <button
                    key={pill}
                    type="button"
                    disabled={sending || !classroomId}
                    onClick={() => void sendPersonaTurn(pill)}
                    className="rounded-full border border-indigo-200 bg-indigo-50/80 px-3 py-1.5 text-left text-[11px] font-semibold text-indigo-900 transition hover:border-indigo-400 hover:bg-indigo-100 disabled:opacity-50"
                  >
                    {pill}
                  </button>
                ))}
              </div>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendPersonaTurn(chatInput);
            }}
            className="flex items-center gap-2"
          >
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              maxLength={300}
              placeholder="พิมพ์ตอบบอกตัวตน อาชีพที่สนใจ หรือสไตล์ที่ชอบ..."
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-base text-slate-900 outline-none focus:border-indigo-400 sm:text-xs"
            />
            <button
              type="submit"
              disabled={sending || !chatInput.trim() || !classroomId}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white transition hover:bg-indigo-700 disabled:opacity-45"
              aria-label="ส่งข้อความ"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>

          {errorMsg && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {errorMsg}
            </p>
          )}

          {/* Live editable preview card */}
          <div className={`space-y-2.5 rounded-2xl border p-3.5 ${readyToSave ? "border-teal-300 bg-teal-50/50" : "border-slate-200 bg-white"}`}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-extrabold text-slate-800">สรุปบุคลิก & Persona ของฉัน (แก้ไขได้ทันที)</p>
              {readyToSave && (
                <span className="rounded-full bg-teal-600 px-2 py-0.5 text-[10px] font-bold text-white">
                  พร้อมบันทึก
                </span>
              )}
            </div>
            {traits.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {traits.map((trait) => (
                  <span
                    key={trait}
                    className="rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800"
                  >
                    #{trait}
                  </span>
                ))}
              </div>
            )}
            <label className="block text-[11px] font-bold text-slate-600">
              สรุปบุคลิก &amp; Persona ประจำตัว (พี่ LZ จะใช้ปรับน้ำเสียงและโจทย์ทุกโหมด)
              <textarea
                value={personaSummary}
                onChange={(e) => setPersonaSummary(e.target.value)}
                rows={2}
                maxLength={300}
                placeholder="ตอบคำถามด้านบนแล้วพี่ LZ จะสรุปบุคลิกและสไตล์ของคุณให้โดยอัตโนมัติ หรือพิมพ์ปรับเองได้"
                className="mt-1 w-full resize-none rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-base font-normal text-slate-900 outline-none focus:border-teal-500 sm:text-xs"
              />
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block text-[11px] font-bold text-slate-600">
                อาชีพในฝัน / สายที่สนใจ
                <input
                  value={dreamCareer}
                  onChange={(e) => setDreamCareer(e.target.value)}
                  maxLength={120}
                  placeholder="เช่น แพทย์, นักพัฒนาเกม"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-base font-normal text-slate-900 outline-none focus:border-teal-500 sm:text-xs"
                />
              </label>
              <label className="block text-[11px] font-bold text-slate-600">
                สไตล์การอธิบายที่ชอบ
                <input
                  value={learningStyle}
                  onChange={(e) => setLearningStyle(e.target.value)}
                  maxLength={160}
                  placeholder="เช่น ยกตัวอย่างเห็นภาพ"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-base font-normal text-slate-900 outline-none focus:border-teal-500 sm:text-xs"
                />
              </label>
            </div>
            <p className="text-[11px] text-slate-500">
              แต้ม XP ใช้สะท้อนความตั้งใจฝึกฝน ไม่นำไปตัดเกรด
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
          <button
            type="button"
            disabled={sending || saving}
            onClick={resetInterview}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-45"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            เริ่มคุยใหม่
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving || !canSaveAnyPersona || !classroomId}
              onClick={() => void handleSavePersona(false)}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-45"
            >
              บันทึก Persona
            </button>
            <button
              type="button"
              disabled={saving || !canStartBonus || !classroomId}
              onClick={() => void handleSavePersona(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-45"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {saving ? "กำลังบันทึก…" : "บันทึก & เริ่มโจทย์ Bonus"}
            </button>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
