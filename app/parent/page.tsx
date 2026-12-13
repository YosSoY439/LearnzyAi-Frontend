"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Award,
  BookOpen,
  Briefcase,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Crown,
  Link2,
  Loader2,
  LogOut,
  Plus,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from "lucide-react";
import { apiErrorMessage, readJsonSafe } from "@/lib/apiError";
import { API_URL, authFetch, AuthUser, clearAuthSession, getAuthToken, getStoredUser } from "@/lib/auth";
import { LearnZyLoadingCard } from "@/components/LearnZyLoadingCard";
import { LearnZyMascotAvatar } from "@/components/LearnZyMascot";
import { QuotaStatusBanner, QuotaStatusData } from "@/components/QuotaStatusBanner";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useFeedback } from "@/components/FeedbackProvider";

const PDPA_52_NOTICE =
  "เพื่อคุ้มครองความเป็นส่วนตัวตาม พ.ร.บ. PDPA ผู้ปกครองดูได้เฉพาะผลสรุปพัฒนาการและคะแนนงาน ไม่สามารถเปิดดูข้อความแชตส่วนตัวของนักเรียนได้";

interface ParentAssignmentSummary {
  assignmentId?: number;
  id?: number;
  title: string;
  status?: string;
  score?: number | null;
  maxScore?: number;
  dueAt?: string | null;
}

interface ParentClassroomSummary {
  classroomId: number;
  subjectName: string;
  roomName?: string;
  gradeLevel?: string;
  progress?: number | Record<string, number>;
  overallProgressPercent?: number;
  selfSolvedCount?: number;
  hintRequestCount?: number;
  activeMinutes?: number;
  weaknessSummary?: string;
  dreamCareer?: string;
  learningStyle?: string;
  xp?: number;
  stage?: number;
  stageTitle?: string;
  bonusSolvedCount?: number;
  assignments?: ParentAssignmentSummary[];
  quotaStatus?: QuotaStatusData | null;
}

interface ParentChildItem {
  studentId: number;
  studentName: string;
  gradeLevel?: string;
  parentPremiumActive?: boolean;
  premiumDailyQuota?: number;
  classrooms?: ParentClassroomSummary[];
}

function normalizeProgressPercent(value: number | Record<string, number> | undefined, fallback?: number): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, Math.min(100, Math.round(value)));
  }
  if (value && typeof value === "object") {
    const nums = Object.values(value).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    if (nums.length > 0) {
      return Math.max(0, Math.min(100, Math.round(nums.reduce((a, b) => a + b, 0) / nums.length)));
    }
  }
  if (typeof fallback === "number" && Number.isFinite(fallback)) {
    return Math.max(0, Math.min(100, Math.round(fallback)));
  }
  return 0;
}

function formatDueAt(value?: string | null): string {
  if (!value) return "ไม่กำหนดส่ง";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" });
}

function renderAssignmentBadge(item: ParentAssignmentSummary) {
  const status = (item.status || "MISSING").toUpperCase();
  if (status === "GRADED") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
        ตรวจแล้ว {item.score ?? 0}/{item.maxScore ?? 100}
      </span>
    );
  }
  if (status === "LATE") {
    return (
      <span className="inline-flex rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
        ส่งช้า
      </span>
    );
  }
  if (status === "SUBMITTED") {
    return (
      <span className="inline-flex rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-blue-700">
        ส่งแล้ว (รอตรวจ)
      </span>
    );
  }
  return (
    <span className="inline-flex rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
      ยังไม่ส่ง
    </span>
  );
}

export default function ParentDashboardPage() {
  const router = useRouter();
  const feedback = useFeedback();

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [parentName, setParentName] = useState("");
  const [pdpaNotice, setPdpaNotice] = useState(PDPA_52_NOTICE);
  const [children, setChildren] = useState<ParentChildItem[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  // Link child form
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [inviteCode, setInviteCode] = useState("");
  const [pdpaConsent, setPdpaConsent] = useState(false);
  const [linking, setLinking] = useState(false);

  // Premium toggle busy state
  const [togglingPremiumId, setTogglingPremiumId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      const stored = getStoredUser();
      const token = getAuthToken();
      if (!stored || !token || String(stored.role) !== "PARENT") {
        router.replace("/login");
        return;
      }
      setAuthUser(stored);
      setParentName(stored.displayName || "ผู้ปกครอง");
      setAuthChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [router]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch(`${API_URL}/parent/dashboard`);
      if (res.status === 401 || res.status === 403) {
        router.replace("/login");
        return;
      }
      const data = await readJsonSafe<{
        parentName?: string;
        pdpaNotice?: string;
        children?: ParentChildItem[];
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "โหลดข้อมูลผู้ปกครองไม่สำเร็จ");

      if (data.parentName) setParentName(data.parentName);
      if (data.pdpaNotice) setPdpaNotice(data.pdpaNotice);
      const list = Array.isArray(data.children) ? data.children : [];
      setChildren(list);
      setSelectedStudentId((prev) => {
        if (prev && list.some((c) => c.studentId === prev)) return prev;
        return list[0]?.studentId ?? null;
      });
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "โหลดแดชบอร์ดผู้ปกครองไม่สำเร็จ", API_URL));
    } finally {
      setLoading(false);
    }
  }, [feedback, router]);

  useEffect(() => {
    if (!authChecked) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadDashboard();
    });
    return () => {
      cancelled = true;
    };
  }, [authChecked, loadDashboard]);

  const handleLinkChild = async (event: FormEvent) => {
    event.preventDefault();
    if (linking) return;
    const cleanCode = inviteCode.trim().toUpperCase();
    if (!cleanCode) {
      feedback.warning("กรุณากรอกรหัสเชื่อมบัญชีนักเรียน (เช่น LZP-XXXXXX)");
      return;
    }
    if (!pdpaConsent) {
      feedback.warning("กรุณายอมรับเงื่อนไขความยินยอมตาม พ.ร.บ. PDPA ก่อนเชื่อมบัญชี");
      return;
    }

    setLinking(true);
    try {
      const res = await authFetch(`${API_URL}/parent/link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inviteCode: cleanCode,
          pdpaConsent: true,
        }),
      });
      const data = await readJsonSafe<{ message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "เชื่อมบัญชีบุตรหลานไม่สำเร็จ");
      feedback.success("เชื่อมบัญชีบุตรหลานเรียบร้อยแล้ว");
      setInviteCode("");
      setPdpaConsent(false);
      setShowLinkForm(false);
      await loadDashboard();
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "เชื่อมบัญชีบุตรหลานไม่สำเร็จ", API_URL));
    } finally {
      setLinking(false);
    }
  };

  const handleTogglePremium = async (child: ParentChildItem) => {
    if (togglingPremiumId !== null) return;
    const nextActive = !Boolean(child.parentPremiumActive);
    setTogglingPremiumId(child.studentId);
    try {
      const res = await authFetch(`${API_URL}/parent/premium/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: child.studentId,
          active: nextActive,
        }),
      });
      const data = await readJsonSafe<{ message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "อัปเดตสิทธิ์ Parent Premium ไม่สำเร็จ");
      feedback.success(
        nextActive
          ? `เปิดโควตาส่วนตัว Parent Premium ให้ ${child.studentName} แล้ว`
          : `ปิดสิทธิ์ Parent Premium ของ ${child.studentName} แล้ว`,
      );
      await loadDashboard();
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "อัปเดตสิทธิ์ Parent Premium ไม่สำเร็จ", API_URL));
    } finally {
      setTogglingPremiumId(null);
    }
  };

  if (!authChecked) {
    return (
      <main className="flex min-h-screen items-center justify-center p-4">
        <LearnZyLoadingCard title="กำลังตรวจสอบสิทธิ์บัญชีผู้ปกครอง…" />
      </main>
    );
  }

  const activeChild = children.find((c) => c.studentId === selectedStudentId) ?? children[0] ?? null;

  return (
    <main className="min-h-screen px-2.5 py-3 pb-16 sm:px-6 sm:py-7">
      <div className="mx-auto max-w-6xl space-y-4">
        {/* Header */}
        <header className="cosmo-header-glass flex flex-col gap-3 rounded-2xl px-4 py-3 text-white sm:rounded-3xl sm:px-7 sm:py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <LearnZyMascotAvatar size={42} className="shrink-0" />
            <div className="min-w-0">
              <h1 className="truncate text-base font-extrabold tracking-tight sm:text-xl">
                แดชบอร์ดผู้ปกครอง LearnZy
              </h1>
              <p className="truncate text-[11px] text-indigo-100 sm:text-xs">
                สวัสดีคุณ {parentName || authUser?.displayName} · ติดตามพัฒนาการและงานของบุตรหลาน
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setShowLinkForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/40 bg-emerald-500/20 px-3.5 py-1.5 text-xs font-bold text-emerald-100 transition hover:bg-emerald-500/30"
            >
              <Plus className="h-3.5 w-3.5" /> เชื่อมบุตรหลานเพิ่ม
            </button>
            <button
              type="button"
              onClick={() => {
                clearAuthSession();
                router.replace("/login");
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              <LogOut className="h-3.5 w-3.5" /> ออกจากระบบ
            </button>
          </div>
        </header>

        {/* Prominent PDPA 5.2 Notice */}
        <section
          role="note"
          className="rounded-2xl border border-indigo-200 bg-indigo-50/80 px-4 py-3 text-xs text-indigo-950 shadow-xs"
        >
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
            <div>
              <p className="font-extrabold">คุ้มครองความเป็นส่วนตัวตาม พ.ร.บ. PDPA (มาตรา 5.2)</p>
              <p className="mt-0.5 leading-5">{pdpaNotice || PDPA_52_NOTICE}</p>
            </div>
          </div>
        </section>

        {/* Link Child Form (shown when no children linked OR toggled via button) */}
        {(showLinkForm || (!loading && children.length === 0)) && (
          <section className="cosmo-card rounded-3xl p-4 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 sm:text-base">
                <Link2 className="h-4 w-4 text-teal-600" />
                เชื่อมบัญชีบุตรหลานด้วยรหัสเชิญ
              </h2>
              {children.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowLinkForm(false)}
                  className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100"
                  aria-label="ปิดฟอร์มเชื่อมบัญชี"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              ขอรหัสเชิญรูปแบบ <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-bold">LZP-XXXXXX</code>{" "}
              จากหน้าแอปของนักเรียน (เมนู &ldquo;เชื่อมบัญชีผู้ปกครอง&rdquo;)
            </p>

            <form onSubmit={handleLinkChild} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">รหัสเชื่อมบัญชีนักเรียน *</label>
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="LZP-XXXXXX"
                  maxLength={16}
                  required
                  className="w-full max-w-xs rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-mono text-sm font-bold tracking-wider text-slate-900"
                />
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={pdpaConsent}
                  onChange={(e) => setPdpaConsent(e.target.checked)}
                  className="mt-0.5 accent-teal-600"
                />
                <span>
                  ข้าพเจ้ายินยอมให้ระบบเชื่อมโยงข้อมูลสรุปพัฒนาการ คะแนนงาน และโควตาการเรียนรู้ของบุตรหลานตาม พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล (PDPA) โดยรับทราบว่าไม่สามารถเข้าถึงข้อความแชตส่วนตัวของนักเรียนได้
                </span>
              </label>

              <button
                type="submit"
                disabled={linking}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {linking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserCheck className="h-3.5 w-3.5" />}
                ยืนยันเชื่อมบัญชีบุตรหลาน
              </button>
            </form>
          </section>
        )}

        {loading ? (
          <div className="flex justify-center py-8">
            <LearnZyLoadingCard title="กำลังโหลดพัฒนาการของบุตรหลาน…" />
          </div>
        ) : children.length === 0 ? (
          <section className="cosmo-card rounded-3xl p-8 text-center">
            <p className="text-sm font-bold text-slate-800">ยังไม่มีบัญชีบุตรหลานที่เชื่อมต่อ</p>
            <p className="mt-1 text-xs text-slate-500">
              กรุณากรอกรหัส LZP-XXXXXX ด้านบนเพื่อเริ่มติดตามพัฒนาการการเรียน
            </p>
          </section>
        ) : (
          <>
            {/* Linked Children Tabs */}
            <div className="flex flex-wrap gap-2">
              {children.map((child) => {
                const isSelected = activeChild?.studentId === child.studentId;
                return (
                  <button
                    key={child.studentId}
                    type="button"
                    onClick={() => setSelectedStudentId(child.studentId)}
                    className={`inline-flex items-center gap-2 rounded-2xl border px-4 py-2 text-xs font-extrabold transition ${
                      isSelected
                        ? "border-teal-600 bg-teal-600 text-white shadow-xs"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <UserCheck className="h-4 w-4" />
                    <span>{child.studentName}</span>
                    {child.gradeLevel && <span className="opacity-80">({child.gradeLevel})</span>}
                    {child.parentPremiumActive && (
                      <Crown className="h-3.5 w-3.5 text-amber-300" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Active Child Detail */}
            {activeChild && (
              <div className="space-y-4">
                {/* Parent Premium Card */}
                <section className="cosmo-card rounded-3xl p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700">
                        <Crown className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-sm font-extrabold text-slate-900">
                            Parent Premium (99–149 บาท/เดือน)
                          </h2>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              activeChild.parentPremiumActive
                                ? "bg-indigo-600 text-white"
                                : "border border-slate-200 bg-slate-100 text-slate-600"
                            }`}
                          >
                            {activeChild.parentPremiumActive
                              ? `เปิดใช้งานอยู่ (+${activeChild.premiumDailyQuota ?? 30} รอบส่วนตัว/วัน)`
                              : "ยังไม่ได้เปิดใช้งาน"}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                          เพิ่มโควตา AI ส่วนตัวให้น้อง {activeChild.studentName} โดยไม่ถูกจำกัดรวมกับโควตาห้องเรียน
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={togglingPremiumId === activeChild.studentId}
                      onClick={() => void handleTogglePremium(activeChild)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition disabled:opacity-50 ${
                        activeChild.parentPremiumActive
                          ? "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                          : "bg-indigo-600 text-white hover:bg-indigo-700"
                      }`}
                    >
                      {togglingPremiumId === activeChild.studentId && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      {activeChild.parentPremiumActive ? "ปิด Parent Premium" : "เปิดโควตาส่วนตัว Parent Premium"}
                    </button>
                  </div>
                </section>

                {/* Classroom / Subject Cards */}
                {(!activeChild.classrooms || activeChild.classrooms.length === 0) ? (
                  <section className="cosmo-card rounded-3xl p-6 text-center text-xs text-slate-500">
                    น้อง {activeChild.studentName} ยังไม่ได้เข้าร่วมห้องเรียนใด ๆ
                  </section>
                ) : (
                  activeChild.classrooms.map((room) => {
                    const pct = normalizeProgressPercent(room.progress, room.overallProgressPercent);
                    const assignments = Array.isArray(room.assignments) ? room.assignments : [];

                    return (
                      <section key={room.classroomId} className="cosmo-card space-y-4 rounded-3xl p-4 sm:p-6">
                        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                          <div>
                            <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                              <BookOpen className="h-5 w-5 text-teal-600" />
                              {room.subjectName}
                            </h3>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {room.roomName || `ห้องเรียน #${room.classroomId}`}
                              {room.gradeLevel ? ` · ${room.gradeLevel}` : ""}
                            </p>
                          </div>
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-extrabold text-emerald-800">
                            ความเข้าใจรวม {pct}%
                          </span>
                        </div>

                        {/* Subject Progress + Metrics */}
                        <div className="grid gap-3 sm:grid-cols-4">
                          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3">
                            <p className="text-[11px] font-bold text-emerald-800">ความคืบหน้า</p>
                            <p className="mt-1 text-lg font-extrabold text-emerald-950">{pct}%</p>
                            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-emerald-200/70">
                              <div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                          <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-3">
                            <p className="text-[11px] font-bold text-blue-800">คิดแก้โจทย์เอง</p>
                            <p className="mt-1 flex items-center gap-1 text-lg font-extrabold text-blue-950">
                              <CheckCircle2 className="h-4 w-4 text-blue-600" />
                              {room.selfSolvedCount ?? 0} ข้อ
                            </p>
                          </div>
                          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3">
                            <p className="text-[11px] font-bold text-amber-800">ขอคำใบ้</p>
                            <p className="mt-1 text-lg font-extrabold text-amber-950">{room.hintRequestCount ?? 0} ครั้ง</p>
                          </div>
                          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                            <p className="text-[11px] font-bold text-slate-600">เวลาเรียนรู้สะสม</p>
                            <p className="mt-1 flex items-center gap-1 text-lg font-extrabold text-slate-900">
                              <Clock3 className="h-4 w-4 text-slate-500" />
                              {room.activeMinutes ?? 0} นาที
                            </p>
                          </div>
                        </div>

                        {/* Quota banner */}
                        {room.quotaStatus && <QuotaStatusBanner quota={room.quotaStatus} />}

                        {/* Career Persona & Bonus XP + Weakness summary */}
                        <div className="grid gap-3 md:grid-cols-2">
                          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-3.5 text-xs">
                            <p className="flex items-center gap-1.5 font-extrabold text-indigo-950">
                              <Briefcase className="h-4 w-4 text-indigo-600" />
                              เป้าหมายอาชีพ &amp; Bonus XP
                            </p>
                            <div className="mt-2 space-y-1 text-slate-700">
                              <p>
                                <strong>อาชีพในฝัน:</strong> {room.dreamCareer || "ยังไม่ได้ตั้งค่า"}
                              </p>
                              <p>
                                <strong>สไตล์การเรียน:</strong> {room.learningStyle || "ยังไม่ได้ระบุ"}
                              </p>
                              <div className="flex flex-wrap gap-2 pt-1">
                                <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-blue-800">
                                  <Award className="h-3 w-3" /> {room.xp ?? 0} XP (ขั้น {room.stage ?? 1}/5)
                                </span>
                                <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-teal-800">
                                  <Sparkles className="h-3 w-3" /> โจทย์ Bonus {room.bonusSolvedCount ?? 0} ข้อ
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-3.5 text-xs">
                            <p className="font-extrabold text-amber-950">สรุปจุดที่ควรเสริม (จากระบบวิเคราะห์)</p>
                            <p className="mt-2 whitespace-pre-wrap leading-5 text-slate-700">
                              {room.weaknessSummary?.trim() || "ยังไม่มีจุดอ่อนที่ต้องกังวลเป็นพิเศษในขณะนี้"}
                            </p>
                          </div>
                        </div>

                        {/* Assignments table */}
                        <div>
                          <h4 className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
                            <ClipboardList className="h-4 w-4 text-teal-600" />
                            งานที่ได้รับมอบหมาย &amp; คะแนน ({assignments.length} งาน)
                          </h4>
                          {assignments.length === 0 ? (
                            <p className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center text-xs text-slate-500">
                              ยังไม่มีงานที่มอบหมายในวิชานี้
                            </p>
                          ) : (
                            <div className="overflow-x-auto rounded-2xl border border-slate-200">
                              <table className="w-full text-left text-xs">
                                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-600">
                                  <tr>
                                    <th className="px-3 py-2">ชื่องาน</th>
                                    <th className="px-3 py-2">กำหนดส่ง</th>
                                    <th className="px-3 py-2">สถานะ / คะแนน</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 bg-white">
                                  {assignments.map((assign, idx) => (
                                    <tr key={assign.assignmentId ?? assign.id ?? idx}>
                                      <td className="px-3 py-2.5 font-bold text-slate-900">{assign.title}</td>
                                      <td className="px-3 py-2.5 text-[11px] text-slate-500">
                                        {formatDueAt(assign.dueAt)}
                                      </td>
                                      <td className="px-3 py-2.5">{renderAssignmentBadge(assign)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      </section>
                    );
                  })
                )}
              </div>
            )}
          </>
        )}

        <footer className="pt-2 text-center text-[11px] text-slate-500">
          <Link href="/login" className="hover:underline">
            สลับบัญชีผู้ใช้งาน
          </Link>
        </footer>
      </div>
    </main>
  );
}
