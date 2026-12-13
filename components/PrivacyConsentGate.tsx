"use client";

import { ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDown,
  CheckCircle2,
  GraduationCap,
  Lock,
  LogOut,
  Printer,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { LearnZyMascotAvatar } from "@/components/LearnZyMascot";
import {
  AUTH_CHANGE_EVENT,
  clearAuthSession,
  formatNameWithPrefix,
  getStoredUser,
  UserRole,
} from "@/lib/auth";

const CONSENT_STORAGE_PREFIX = "learnzy-pdpa-consent-v2";
const CONSENT_VERSION = "2.0";
const CONSENT_CHANGE_EVENT = "learnzy-consent-changed";
const OPEN_POLICY_EVENT = "learnzy-open-privacy-policy";

type PolicyAudience = "student" | "teacher";

const memoryAcceptedKeys = new Set<string>();

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function consentKeyFor(userId: number, role: UserRole): string {
  return `${CONSENT_STORAGE_PREFIX}:${userId}:${role}`;
}

/**
 * คืนค่า string คงที่สำหรับ useSyncExternalStore เพื่อหลีกเลี่ยง re-render ซ้ำ:
 * - "ssr"
 * - "guest"
 * - "accepted|<id>|<role>|<displayName>"
 * - "pending|<id>|<role>|<displayName>"
 */
function readConsentSnapshot(): string {
  if (typeof window === "undefined") return "ssr";
  const user = getStoredUser();
  if (!user || !user.id) return "guest";

  const displayName = user.role === "STUDENT"
    ? (user.displayName || user.username || "นักเรียน")
    : formatNameWithPrefix(user, user.displayName || "ครูผู้สอน");

  const key = consentKeyFor(user.id, user.role);
  if (memoryAcceptedKeys.has(key)) {
    return `accepted|${user.id}|${user.role}|${displayName}`;
  }
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as { version?: string; acceptedAt?: string; role?: string };
      if (parsed.version === CONSENT_VERSION && Boolean(parsed.acceptedAt) && parsed.role === user.role) {
        return `accepted|${user.id}|${user.role}|${displayName}`;
      }
    }
  } catch {
    // treat corrupt storage as pending
  }
  return `pending|${user.id}|${user.role}|${displayName}`;
}

function subscribeConsent(callback: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onChange = () => callback();
  const onStorage = () => {
    memoryAcceptedKeys.clear();
    callback();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CONSENT_CHANGE_EVENT, onChange);
  window.addEventListener(AUTH_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CONSENT_CHANGE_EVENT, onChange);
    window.removeEventListener(AUTH_CHANGE_EVENT, onChange);
  };
}

export function openPrivacyPolicyModal() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_POLICY_EVENT));
  }
}

export function PrivacyConsentGate({ children }: { children?: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const snapshot = useSyncExternalStore(
    subscribeConsent,
    readConsentSnapshot,
    () => "ssr",
  );

  const [reviewMode, setReviewMode] = useState(false);
  const [previewTab, setPreviewTab] = useState<PolicyAudience>("student");
  const [readStateForKey, setReadStateForKey] = useState<string>("");
  const [agreedConsent, setAgreedConsent] = useState(false);
  const [agreedGuardian, setAgreedGuardian] = useState(false);
  const [declinedNotice, setDeclinedNotice] = useState(false);
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);

  const parts = snapshot.split("|");
  const status = parts[0] as "ssr" | "guest" | "accepted" | "pending";
  const userId = parts[1] ? Number(parts[1]) : null;
  const userRole = (parts[2] as UserRole | undefined) || null;
  const userDisplay = parts.slice(3).join("|");

  const isOnLoginPage = pathname === "/login";
  // บังคับแสดงเฉพาะหลังล็อกอินแล้ว (และยังไม่ยอมรับตามบัญชี+บทบาทนี้) หรือเมื่อผู้ใช้กดเปิดอ่านย้อนหลังเอง
  const requiresConsentNow = status === "pending" && !isOnLoginPage && userId !== null && userRole !== null;
  const isVisible = requiresConsentNow || reviewMode;

  const activeAudience: PolicyAudience = userRole
    ? (userRole === "STUDENT" ? "student" : "teacher")
    : previewTab;
  const scrollTrackKey = `${snapshot}:${activeAudience}`;
  const hasReachedBottom = readStateForKey === scrollTrackKey;

  useEffect(() => {
    const handleOpen = () => {
      setReviewMode(true);
      setDeclinedNotice(false);
    };
    window.addEventListener(OPEN_POLICY_EVENT, handleOpen);
    return () => window.removeEventListener(OPEN_POLICY_EVENT, handleOpen);
  }, []);

  // ล็อกการเลื่อนหน้าหลังระหว่างที่หน้าต่างข้อกำหนดเปิดอยู่ และรองรับกด Esc เพื่อปิดในโหมดอ่านย้อนหลัง
  useEffect(() => {
    if (!isVisible) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!requiresConsentNow && event.key === "Escape") {
        setReviewMode(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isVisible, requiresConsentNow]);

  const checkScrollCompletion = useCallback(() => {
    const el = scrollBoxRef.current;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 80) {
      setReadStateForKey(scrollTrackKey);
    }
  }, [scrollTrackKey]);

  useEffect(() => {
    if (!isVisible) return;
    const timer = window.setTimeout(checkScrollCompletion, 120);
    return () => window.clearTimeout(timer);
  }, [isVisible, activeAudience, checkScrollCompletion]);

  const scrollToPolicyBottom = () => {
    const el = scrollBoxRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  const handleAccept = () => {
    if (!userId || !userRole) {
      setReviewMode(false);
      return;
    }
    const key = consentKeyFor(userId, userRole);
    try {
      window.localStorage.setItem(
        key,
        JSON.stringify({
          version: CONSENT_VERSION,
          role: userRole,
          acceptedAt: new Date().toISOString(),
        }),
      );
      memoryAcceptedKeys.delete(key);
    } catch {
      // Fall back to in-memory acceptance only when browser storage is blocked/full.
      memoryAcceptedKeys.add(key);
    }
    window.dispatchEvent(new CustomEvent(CONSENT_CHANGE_EVENT));
    setAgreedConsent(false);
    setAgreedGuardian(false);
    setDeclinedNotice(false);
    setReviewMode(false);
  };

  const handleDeclineAndLogout = () => {
    clearAuthSession();
    setAgreedConsent(false);
    setAgreedGuardian(false);
    setDeclinedNotice(false);
    setReviewMode(false);
    router.replace("/login");
  };

  const openPrintableGuardianForm = () => {
    const popup = window.open("", "_blank", "width=760,height=860");
    if (!popup) return;
    popup.opener = null;
    const studentLabel = escapeHtml(userDisplay || "......................................................");
    const today = escapeHtml(new Date().toLocaleDateString("th-TH", { dateStyle: "long" }));
    popup.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8" />
      <title>หนังสือขอความยินยอมผู้ปกครอง (PDPA) - Learnzy</title>
      <style>
        body { font-family: 'Noto Sans Thai', 'Sarabun', sans-serif; color: #0f172a; padding: 36px; line-height: 1.75; }
        h1 { font-size: 20px; text-align: center; margin-bottom: 4px; }
        .sub { text-align: center; color: #475569; font-size: 13px; margin-bottom: 24px; }
        .box { border: 1px solid #cbd5e1; border-radius: 12px; padding: 16px 20px; margin: 14px 0; background: #f8fafc; }
        .sig { margin-top: 40px; display: flex; justify-content: space-between; gap: 32px; }
        .sig div { flex: 1; text-align: center; }
        @media print { .no-print { display: none; } }
      </style></head><body>
      <h1>หนังสือขอความยินยอมจากผู้ปกครอง (PDPA)</h1>
      <p class="sub">แพลตฟอร์มผู้ช่วยสอน AI ประจำห้องเรียน Learnzy · พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562</p>
      <p>วันที่ ${today}</p>
      <p>ข้าพเจ้า (ผู้ปกครอง) ................................................................. ผู้ปกครองของนักเรียน <strong>${studentLabel}</strong></p>
      <div class="box">
        <strong>รายละเอียดการเก็บและคุ้มครองข้อมูลส่วนบุคคลของนักเรียน:</strong>
        <ul>
          <li>ระบบเก็บเฉพาะข้อมูลที่จำเป็นต่อการเรียนรู้ (ความคืบหน้ารายบทเรียน เวลาคิด การขอคำใบ้ และประวัติแชตกับผู้ช่วยสอน AI)</li>
          <li><strong>Zero-PII Pseudonymization:</strong> ระบบตัดชื่อ-นามสกุลจริงและรหัสนักเรียนออก ใช้รหัสอ้างอิงชั่วคราวก่อนส่งคำถามไปยัง AI ภายนอก และไม่นำข้อมูลไปฝึกสอน AI สาธารณะ</li>
          <li><strong>จริยธรรม AI:</strong> ระบบไม่ตัดสินทุจริตและไม่หักคะแนนอัตโนมัติ ส่งข้อมูลเฉพาะให้ครูประจำวิชาใช้ช่วยพัฒนาการเรียน</li>
          <li>เมื่อสิ้นสุดปีการศึกษา สถานศึกษาสามารถลบประวัติส่วนตัวและตัดข้อมูลระบุตัวตนออกทั้งหมดได้</li>
        </ul>
      </div>
      <p>ข้าพเจ้ารับทราบและให้ความยินยอมให้นักเรียนในความปกครองใช้งานแพลตฟอร์ม Learnzy เพื่อวัตถุประสงค์ทางการศึกษา</p>
      <div class="sig">
        <div>ลงชื่อ ..................................................<br/>(..................................................) <br/>ผู้ปกครอง</div>
        <div>ลงชื่อ ..................................................<br/>(..................................................) <br/>นักเรียน</div>
      </div>
      <p class="no-print" style="margin-top:28px;text-align:center;">
        <button id="learnzy-print-btn" type="button" style="padding:10px 22px;border-radius:10px;border:0;background:#2563eb;color:#fff;font-weight:700;cursor:pointer;">พิมพ์ / บันทึกเป็น PDF</button>
      </p>
      </body></html>`);
    popup.document.close();
    popup.document.getElementById("learnzy-print-btn")?.addEventListener("click", () => popup.print());
  };

  if (!isVisible) return <>{children}</>;

  const isStudentPolicy = activeAudience === "student";
  const isAdminUser = userRole === "ADMIN";
  const isPreviewOnly = !requiresConsentNow;
  const allBoxesChecked = agreedConsent && (!isStudentPolicy || agreedGuardian);
  const canProceed = isPreviewOnly || (hasReachedBottom && allBoxesChecked);

  return (
    <>
      {!requiresConsentNow && children}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pdpa-consent-title"
        onMouseDown={(event) => {
          if (!requiresConsentNow && event.target === event.currentTarget) {
            setReviewMode(false);
          }
        }}
        className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-900/70 p-0 backdrop-blur-xs sm:items-center sm:p-5"
      >
        <div
          className={`flex h-[100dvh] w-full max-w-2xl flex-col overflow-hidden bg-[#FFFDF8] shadow-2xl sm:h-auto sm:max-h-[92dvh] sm:rounded-[2rem] sm:border-2 ${
            isStudentPolicy ? "sm:border-amber-200" : "sm:border-teal-200"
          }`}
        >
          {/* แถบสีด้านบนแยกโทนตามบทบาท */}
          <div className="grid h-1 w-full shrink-0 grid-cols-4 sm:h-1.5" aria-hidden="true">
            <span className={isStudentPolicy ? "bg-amber-400" : "bg-teal-500"} />
            <span className="bg-blue-500" />
            <span className={isStudentPolicy ? "bg-amber-400" : "bg-teal-500"} />
            <span className="bg-blue-500" />
          </div>

          {/* ส่วนหัวกะทัดรัด (ไม่กินพื้นที่อ่านบนมือถือ) */}
          <div
            className={`shrink-0 border-b px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6 sm:py-4 ${
              isStudentPolicy
                ? "border-amber-200/80 bg-amber-50/75"
                : "border-teal-200/80 bg-teal-50/75"
            }`}
          >
            <div className="flex items-center gap-2.5 sm:items-start sm:gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white shadow-xs sm:h-11 sm:w-11 sm:rounded-2xl">
                <LearnZyMascotAvatar size={28} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {isStudentPolicy ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-950 sm:px-2.5 sm:text-[11px]">
                      <UserRound className="h-3 w-3 text-amber-700" />
                      ข้อกำหนดนักเรียน (PDPA)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-teal-300 bg-teal-100 px-2 py-0.5 text-[10px] font-extrabold text-teal-950 sm:px-2.5 sm:text-[11px]">
                      <GraduationCap className="h-3 w-3 text-teal-700" />
                      {isAdminUser ? "ข้อกำหนดผู้ดูแล รร. (PDPA)" : "ข้อกำหนดครูผู้สอน (PDPA)"}
                    </span>
                  )}
                  {userDisplay && (
                    <span className="inline-flex max-w-[140px] items-center truncate rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 sm:max-w-none sm:text-[11px]">
                      {userDisplay}
                    </span>
                  )}
                </div>

                <h2 id="pdpa-consent-title" className="mt-1 text-sm font-extrabold leading-snug text-slate-900 sm:mt-1.5 sm:text-lg">
                  {isStudentPolicy
                    ? "ข้อกำหนดการใช้งานและคุ้มครองข้อมูลส่วนบุคคล"
                    : isAdminUser
                      ? "ข้อกำหนดและหน้าที่คุ้มครองข้อมูลส่วนบุคคล (ผู้ดูแล รร.)"
                      : "ข้อกำหนดและหน้าที่คุ้มครองข้อมูลส่วนบุคคล (ครูผู้สอน)"}
                </h2>
                <p className="mt-0.5 hidden text-xs leading-5 text-slate-600 sm:block">
                  {requiresConsentNow
                    ? "กรุณาเลื่อนอ่านข้อกำหนดและติ๊กยินยอมด้านล่างก่อนเริ่มใช้งาน Learnzy"
                    : "ดูรายละเอียดข้อกำหนดการคุ้มครองข้อมูลส่วนบุคคล (PDPA) ของระบบ Learnzy"}
                </p>
              </div>
            </div>

            {/* ให้สลับดูตัวอย่างทั้ง 2 บทบาทเฉพาะตอนเปิดอ่านก่อนล็อกอิน */}
            {!userRole && (
              <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap" role="tablist" aria-label="เลือกดูข้อกำหนดตามบทบาท">
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewTab === "student"}
                  onClick={() => setPreviewTab("student")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition sm:rounded-full sm:py-1.5 ${
                    previewTab === "student"
                      ? "bg-amber-500 text-white shadow-xs"
                      : "border border-amber-200 bg-white text-amber-900 hover:bg-amber-50"
                  }`}
                >
                  <UserRound className="h-3.5 w-3.5" />
                  นักเรียน
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewTab === "teacher"}
                  onClick={() => setPreviewTab("teacher")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition sm:rounded-full sm:py-1.5 ${
                    previewTab === "teacher"
                      ? "bg-teal-600 text-white shadow-xs"
                      : "border border-teal-200 bg-white text-teal-900 hover:bg-teal-50"
                  }`}
                >
                  <GraduationCap className="h-3.5 w-3.5" />
                  ครูผู้สอน
                </button>
              </div>
            )}
          </div>

          {/* พื้นที่เลื่อนอ่านข้อกำหนด + ช่องติ๊กยินยอมรวมอยู่ใน scroll เดียวกัน เพื่อให้จอมือถืออ่านได้เต็มตา */}
          <div
            ref={scrollBoxRef}
            onScroll={checkScrollCompletion}
            className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3.5 text-[13px] leading-6 text-slate-700 sm:space-y-3.5 sm:px-6 sm:py-4"
          >
          {isStudentPolicy ? (
            <>
              <section className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
                <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-amber-950">
                  <UserRound className="h-4 w-4 text-amber-600" />
                  1. ข้อมูลส่วนตัวของนักเรียนที่ระบบจัดเก็บ
                </h3>
                <ul className="mt-2 list-disc space-y-1.5 pl-5">
                  <li>
                    <strong>ข้อมูลผู้เรียน:</strong> ชื่อที่แสดง ระดับชั้น ห้องเรียน รหัสประจำตัวนักเรียน (ถ้าโรงเรียนระบุ)
                    และความสนใจส่วนตัว เพื่อช่วยให้พี่ LZ ยกตัวอย่างการสอนที่เข้าใจง่ายและใกล้ตัว
                  </li>
                  <li>
                    <strong>ประวัติการเรียนและแชต:</strong> ข้อความที่สนทนากับพี่ LZ, รูปถ่ายโจทย์ที่แนบ,
                    และข้อความที่แชตสอบถามครูผู้สอน จะถูกบันทึกไว้ในห้องเรียนเพื่อให้กลับมาทบทวนต่อได้
                  </li>
                </ul>
              </section>

              <section className="rounded-2xl border border-blue-200 bg-blue-50/40 p-4">
                <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-blue-950">
                  <ShieldCheck className="h-4 w-4 text-blue-600" />
                  2. กติกาการเรียนกับพี่ LZ และความซื่อสัตย์ทางวิชาการ
                </h3>
                <ul className="mt-2 list-disc space-y-1.5 pl-5">
                  <li>
                    <strong>เน้นชวนคิด ไม่เฉลยทันที:</strong> พี่ LZ จะพาคิดทีละ Step และให้คำใบ้ตามระดับที่ครูกำหนด
                    เพื่อให้นักเรียนเข้าใจและคิดคำตอบได้ด้วยตนเอง
                  </li>
                  <li>
                    <strong>การบันทึกพัฒนาการและพฤติกรรมการตอบ:</strong> ระบบเก็บความคืบหน้ารายบทเรียน คะแนน XP/ไอเทมเป้าหมาย
                    สถิติการขอคำใบ้ และสัญญาณการลัดขั้นตอน (เช่น การวางข้อความหรือสลับหน้าต่างระหว่างตอบ)
                    โดย<strong>ครูประจำวิชาจะมองเห็นข้อมูลนี้เพื่อนำไปช่วยติวเสริมให้ตรงจุด</strong>
                  </li>
                </ul>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-4">
                <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                  <Lock className="h-4 w-4 text-slate-700" />
                  3. การคุ้มครองตัวตน (Zero-PII), อุปกรณ์ และความยินยอมผู้ปกครอง (PDPA)
                </h3>
                <ul className="mt-2 list-disc space-y-1.5 pl-5">
                  <li>
                    <strong>ตัดชื่อจริงก่อนส่ง AI (Pseudonymization):</strong> ก่อนส่งคำถามไปยังบริการ Google Gemini API
                    ระบบจะตัดชื่อ-นามสกุลจริงและรหัสนักเรียนออกแล้วใช้รหัสอ้างอิงชั่วคราวแทน และ<strong>ไม่นำข้อมูลไปฝึกสอน AI สาธารณะต่อ</strong>
                    อย่างไรก็ตาม ห้ามพิมพ์ข้อมูลส่วนตัวสำคัญ (เช่น เลขบัตรประชาชน ที่อยู่ เบอร์โทร หรือรหัสผ่าน) ลงในช่องแชต
                  </li>
                  <li>
                    <strong>ไม่เข้าถึงกล้อง/ไมโครโฟนอัตโนมัติ:</strong> ระบบไม่มีการเปิดกล้องหรือไมโครโฟนเบื้องหลัง
                    จะเปิดหน้าต่างเลือกรูปโจทย์เฉพาะเมื่อนักเรียนกดแนบไฟล์รูปภาพเองเท่านั้น
                  </li>
                  <li>
                    <strong>ความยินยอมผู้ปกครองและการลบข้อมูลสิ้นปีการศึกษา:</strong> สำหรับนักเรียนที่ยังไม่บรรลุนิติภาวะ
                    การใช้งานอยู่ภายใต้ความยินยอมของผู้ปกครองและสถานศึกษา เมื่อจบปีการศึกษาโรงเรียนสามารถลบประวัติส่วนตัวและตัดข้อมูลระบุตัวตนออกทั้งหมดได้
                  </li>
                </ul>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/60 px-3 py-2">
                  <span className="text-[11px] font-semibold text-blue-900">
                    ต้องการเอกสารหนังสือขอความยินยอมผู้ปกครองสำหรับสถานศึกษา?
                  </span>
                  <button
                    type="button"
                    onClick={openPrintableGuardianForm}
                    className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-blue-700"
                  >
                    <Printer className="h-3 w-3" /> พิมพ์หนังสือยินยอมผู้ปกครอง
                  </button>
                </div>
              </section>
            </>
          ) : (
            <>
              <section className="rounded-2xl border border-teal-200 bg-teal-50/50 p-4">
                <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-teal-950">
                  <GraduationCap className="h-4 w-4 text-teal-700" />
                  1. ข้อมูลบัญชีและการบริหารจัดการห้องเรียน
                </h3>
                <ul className="mt-2 list-disc space-y-1.5 pl-5">
                  <li>
                    <strong>ข้อมูลบัญชีบุคลากร:</strong> ระบบจัดเก็บชื่อผู้ใช้ คำนำหน้า ชื่อ-นามสกุล สถานศึกษา รูปโปรไฟล์
                    รายวิชา และการตั้งค่าสไตล์การสอนของ AI เพื่อแสดงผลในห้องเรียน
                  </li>
                  <li>
                    <strong>การรับรองตัวตนผู้เรียน:</strong> ครูมีหน้าที่ตรวจสอบคำขอเข้าร่วมห้องเรียนผ่านรหัส 6 หลัก (Join Code)
                    ให้ตรงกับนักเรียนจริงก่อนกดอนุมัติ และดูแลสิทธิ์สมาชิกในห้องเรียนที่รับผิดชอบ
                  </li>
                </ul>
              </section>

              <section className="rounded-2xl border border-blue-200 bg-blue-50/40 p-4">
                <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-blue-950">
                  <ShieldCheck className="h-4 w-4 text-blue-600" />
                  2. เอกสารประกอบการสอนและการประมวลผลด้วย AI
                </h3>
                <ul className="mt-2 list-disc space-y-1.5 pl-5">
                  <li>
                    <strong>การนำเข้าเอกสาร PDF และสื่อการสอน:</strong> ไฟล์สไลด์และเอกสารที่อัปโหลดจะถูกสกัดข้อความ
                    และส่งผ่านการเชื่อมต่อเข้ารหัสไปยัง Google Gemini API เพื่อใช้เป็นบริบทการสอนเฉพาะห้องเรียนนั้นเท่านั้น
                  </li>
                  <li>
                    <strong>ความรับผิดชอบด้านลิขสิทธิ์และข้อมูลอ่อนไหว:</strong> ครูรับรองว่าเอกสารและสื่อการสอนที่อัปโหลดได้รับสิทธิ์ใช้งานทางการศึกษา
                    และ<strong>ไม่มีข้อมูลส่วนบุคคลอ่อนไหวของนักเรียนหรือบุคคลภายนอก</strong> (เช่น เลขประจำตัวประชาชน เกรดรวมรายบุคคล หรือข้อมูลสุขภาพ) ปะปนอยู่ในไฟล์
                  </li>
                </ul>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-4">
                <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                  <Lock className="h-4 w-4 text-slate-700" />
                  3. หน้าที่คุ้มครองความลับข้อมูลนักเรียนตาม พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล (PDPA)
                </h3>
                <ul className="mt-2 list-disc space-y-1.5 pl-5">
                  <li>
                    <strong>การใช้ข้อมูลเพื่อการศึกษาเท่านั้น:</strong> รายงานความเข้าใจ ความเสี่ยงการลัดขั้นตอน ข้อสอบปากเปล่า
                    และประวัติแชตของนักเรียนมีไว้เพื่อให้ครูวางแผนช่วยเหลือและประเมินผลการสอนเท่านั้น
                    <strong> ห้ามบันทึกภาพหน้าจอ ส่งต่อ หรือเผยแพร่ข้อมูลผู้เรียนออกนอกขอบเขตสถานศึกษาโดยไม่ได้รับอนุญาต</strong>
                  </li>
                  <li>
                    <strong>การดูแลสิทธิ์เจ้าของข้อมูล:</strong> หากนักเรียนหรือผู้ปกครองร้องขอเข้าถึง แก้ไข หรือลบข้อมูลส่วนบุคคล
                    ให้ดำเนินการประสานงานกับผู้ดูแลโรงเรียน (Admin) เพื่อปฏิบัติตามกฎหมาย PDPA พ.ศ. 2562
                  </li>
                </ul>
              </section>
            </>
          )}

          {/* ช่องติ๊กยินยอมวางท้ายเนื้อหาใน scroll เดียวกัน — อ่านสบาย กดง่าย ไม่บังเนื้อหาบนมือถือ */}
          {requiresConsentNow && (
            <div className="space-y-2.5 border-t border-slate-200 pt-3">
              <p className="text-xs font-extrabold text-slate-900">ยืนยันความยินยอมก่อนเข้าใช้งาน</p>
              <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-blue-200 bg-blue-50/50 p-3 text-xs text-slate-800 transition hover:border-blue-400">
                <input
                  type="checkbox"
                  checked={agreedConsent}
                  onChange={(e) => {
                    setAgreedConsent(e.target.checked);
                    setDeclinedNotice(false);
                    setReadStateForKey(scrollTrackKey);
                  }}
                  className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-300 accent-blue-600"
                />
                <span className="font-semibold leading-5">
                  {isStudentPolicy
                    ? "ข้าพเจ้าได้อ่านและยินยอมให้ Learnzy เก็บข้อมูลการเรียนและประมวลผลคำถามแบบไม่ระบุชื่อจริง (Zero-PII) ตามข้อกำหนดข้างต้น"
                    : "ข้าพเจ้าได้อ่านและยินยอมปฏิบัติตามข้อกำหนดการอัปโหลดเอกสารและการคุ้มครองข้อมูลส่วนบุคคล (PDPA) ข้างต้น"}
                </span>
              </label>

              {isStudentPolicy && (
                <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-3 text-xs text-slate-800 transition hover:border-amber-400">
                  <input
                    type="checkbox"
                    checked={agreedGuardian}
                    onChange={(e) => {
                      setAgreedGuardian(e.target.checked);
                      setDeclinedNotice(false);
                      setReadStateForKey(scrollTrackKey);
                    }}
                    className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-300 accent-amber-600"
                  />
                  <span className="font-semibold leading-5">
                    ผู้ปกครองหรือสถานศึกษารับทราบและให้ความยินยอมในการใช้งาน Learnzy เพื่อการศึกษาตาม พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล (PDPA)
                  </span>
                </label>
              )}

              {declinedNotice && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
                  <span className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                    <span>จำเป็นต้องยอมรับข้อกำหนดก่อนเข้าใช้งานระบบ หากไม่ยินยอมสามารถออกจากระบบได้</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleDeclineAndLogout}
                    className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-rose-700"
                  >
                    <LogOut className="h-3.5 w-3.5" /> ออกจากระบบ
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* แถบปุ่มด้านล่างแถวเดียวกะทัดรัด (Sticky Footer) */}
        <div className="shrink-0 border-t border-slate-200 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 sm:px-6 sm:py-3.5">
          {isPreviewOnly ? (
            <button
              type="button"
              onClick={() => setReviewMode(false)}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-2xl bg-teal-600 px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-teal-700 sm:ml-auto sm:w-auto"
            >
              <CheckCircle2 className="h-4 w-4" />
              ปิดหน้าต่าง
            </button>
          ) : (
            <div className="flex items-center gap-2 sm:justify-end">
              <button
                type="button"
                onClick={() => {
                  setDeclinedNotice(true);
                  scrollToPolicyBottom();
                }}
                className="shrink-0 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-600 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 sm:px-4 sm:text-sm"
              >
                ไม่ยินยอม
              </button>
              {!hasReachedBottom && !allBoxesChecked ? (
                <button
                  type="button"
                  onClick={scrollToPolicyBottom}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-amber-500 px-4 py-2.5 text-xs font-extrabold text-white shadow-xs transition hover:bg-amber-600 sm:flex-none sm:px-5 sm:text-sm"
                >
                  เลื่อนลงเพื่อติ๊กยินยอม <ArrowDown className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!canProceed}
                  onClick={handleAccept}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-extrabold text-white shadow-xs transition disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 sm:flex-none sm:px-5 sm:text-sm ${
                    isStudentPolicy ? "bg-blue-600 hover:bg-blue-700" : "bg-teal-600 hover:bg-teal-700"
                  }`}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {allBoxesChecked
                    ? (isStudentPolicy ? "ยอมรับและเริ่มเรียน" : "ยอมรับและเข้าสู่ระบบ")
                    : "กรุณาติ๊กช่องยินยอมด้านบน"}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      </div>
    </>
  );
}
