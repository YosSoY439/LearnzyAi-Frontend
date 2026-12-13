"use client";

import { AlertTriangle, BookOpen, Crown, Lock, ShieldCheck } from "lucide-react";

export interface QuotaStatusData {
  usageDate: string;
  classroomId: number;
  studentUsed: number;
  studentLimit: number;
  studentExtraApproved: number;
  parentPremiumQuota: number;
  studentPercent: number;
  classroomUsed: number;
  classroomLimit: number;
  classroomPercent: number;
  warning80: boolean;
  bonusLockedByReserve: boolean;
  reviewModeOnly: boolean;
  hasParentPremium: boolean;
  notice: string;
}

export function QuotaStatusBanner({
  quota,
  compact = false,
}: {
  quota: QuotaStatusData | null;
  compact?: boolean;
}) {
  if (!quota) return null;

  const pct = Math.min(100, Math.max(0, Math.round(quota.studentPercent)));
  const toneClass = quota.reviewModeOnly
    ? "border-rose-200 bg-rose-50/70 text-rose-900"
    : quota.bonusLockedByReserve || quota.warning80
      ? "border-amber-200 bg-amber-50/80 text-amber-950"
      : "border-slate-200 bg-slate-50 text-slate-800";

  const barClass = quota.reviewModeOnly
    ? "bg-rose-500"
    : quota.bonusLockedByReserve || quota.warning80
      ? "bg-amber-500"
      : "bg-teal-600";

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-2xl border ${toneClass} ${compact ? "px-3 py-2" : "px-3.5 py-2.5"} text-xs transition`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 font-bold">
          {quota.reviewModeOnly ? (
            <BookOpen className="h-3.5 w-3.5 shrink-0 text-rose-600" />
          ) : quota.warning80 || quota.bonusLockedByReserve ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-teal-600" />
          )}
          <span>
            โควตา AI วันนี้ {quota.studentUsed}/{quota.studentLimit} รอบ ({pct}%)
          </span>
          {quota.studentExtraApproved > 0 && (
            <span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-800">
              ครูเสริม +{quota.studentExtraApproved}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {quota.hasParentPremium && (
            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
              <Crown className="h-3 w-3 shrink-0 text-indigo-600" />
              Parent Premium
              {quota.parentPremiumQuota > 0 ? ` +${quota.parentPremiumQuota}` : ""}
            </span>
          )}
          {quota.bonusLockedByReserve && !quota.reviewModeOnly && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
              <Lock className="h-3 w-3 shrink-0" />
              สงวนโควตา 15% สุดท้ายสำหรับงานหลักก่อนโจทย์ Bonus
            </span>
          )}
          {quota.reviewModeOnly && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
              โหมดทบทวนสไลด์ (100%)
            </span>
          )}
        </div>
      </div>

      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200/80">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barClass}`}
          style={{ width: `${pct}%` }}
        />
      </div>

      {!compact && (
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-90">
          <span>
            {quota.reviewModeOnly
              ? "โควตาแชต AI วันนี้ครบแล้ว — ระบบแสดงสรุปหัวข้อจากสไลด์ครูให้ทบทวน และยังส่งงานที่ได้รับมอบหมายได้ตามปกติ"
              : quota.notice || (quota.warning80
                  ? "ใช้โควตาเกิน 80% แล้ว แนะนำใช้เฉพาะคำถามสำคัญของบทเรียน"
                  : "ใช้งานโควตาได้ตามปกติ")}
          </span>
          <span className="text-[10px] font-semibold text-slate-500">
            ทั้งห้อง {quota.classroomUsed}/{quota.classroomLimit} ({Math.round(quota.classroomPercent)}%)
          </span>
        </div>
      )}

      {compact && (quota.reviewModeOnly || quota.warning80 || quota.notice) && (
        <p className="mt-1 text-[11px] leading-4 opacity-90">
          {quota.reviewModeOnly
            ? "โควตา AI วันนี้เต็ม 100% แล้ว: เปิดโหมดทบทวนสไลด์ครูอัตโนมัติ (ยังส่งงานได้ปกติ)"
            : quota.notice || "ใกล้ถึงขีดจำกัดโควตา AI ประจำวันแล้ว (≥80%)"}
        </p>
      )}
    </div>
  );
}
