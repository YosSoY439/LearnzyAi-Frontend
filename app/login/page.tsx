"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Cookie,
  GraduationCap,
  HeartHandshake,
  KeyRound,
  LogIn,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { API_URL, AuthUser, saveAuthSession } from "@/lib/auth";
import { apiErrorMessage, readJsonSafe } from "@/lib/apiError";
import { GRADE_LEVELS } from "@/lib/constants";
import { openCookieSettingsModal } from "@/lib/cookieConsent";
import { LearnZyLoadingCard } from "@/components/LearnZyLoadingCard";
import { LearnZyMascotFull } from "@/components/LearnZyMascot";
import { useFeedback } from "@/components/FeedbackProvider";
import { openPrivacyPolicyModal } from "@/components/PrivacyConsentGate";

interface PinAuthResponse {
  status?: "LOGGED_IN" | "REGISTERED" | "NEW_PIN";
  pin?: string;
  token?: string;
  user?: AuthUser;
  joinedClassroomId?: number;
  joinStatus?: "NONE" | "ENROLLED" | "AUTO_JOINED" | "PENDING_APPROVAL" | "SCHOOL_MISMATCH";
  classroomSubject?: string;
  message?: string;
  error?: string;
}

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"student" | "login" | "parent">("student");

  // ขั้นตอนเข้าสู่ระบบ / สมัครใช้งานด้วย PIN สำหรับนักเรียน (รองรับรหัสห้องจาก QR)
  const [pinStep, setPinStep] = useState<"enter" | "register">("enter");
  const [pinInput, setPinInput] = useState("");
  const [pendingPin, setPendingPin] = useState("");
  const [pendingJoinCode, setPendingJoinCode] = useState("");
  const [registerName, setRegisterName] = useState("");
  const [registerGrade, setRegisterGrade] = useState("ม.5");

  // ฟอร์มครู / ผู้ดูแลโรงเรียน
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  // ฟอร์มผู้ปกครอง (เข้าสู่ระบบ / ลงทะเบียนด้วยรหัสเชิญ + ยินยอม PDPA)
  const [parentSubMode, setParentSubMode] = useState<"signin" | "register">("signin");
  const [parentInviteCode, setParentInviteCode] = useState("");
  const [parentDisplayName, setParentDisplayName] = useState("");
  const [parentUsername, setParentUsername] = useState("");
  const [parentPassword, setParentPassword] = useState("");
  const [parentPdpaConsent, setParentPdpaConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback();
  const setError = useCallback((msg: string) => {
    if (msg.trim()) feedback.error(msg);
  }, [feedback]);

  // รองรับ QR/ลิงก์ /login?code=XXXXXX ให้เก็บรหัสห้องเรียนไว้ใช้เพิ่มสิทธิ์และเข้าห้องทันทีหลังล็อกอิน
  useEffect(() => {
    try {
      const urlCode = (new URLSearchParams(window.location.search).get("code") || "").trim().toUpperCase();
      const storedCode = (window.sessionStorage.getItem("learnzy-pending-join-code") || "").trim().toUpperCase();
      const validCode = /^[A-Z0-9]{4,12}$/.test(urlCode)
        ? urlCode
        : (/^[A-Z0-9]{4,12}$/.test(storedCode) ? storedCode : "");
      if (validCode) {
        window.sessionStorage.setItem("learnzy-pending-join-code", validCode);
        void Promise.resolve().then(() => setPendingJoinCode(validCode));
      }
    } catch {
      // ignore storage error
    }
  }, []);

  const redirectByRole = (user: AuthUser) => {
    if (user.role === "ADMIN") router.replace("/school");
    else if (user.role === "TEACHER") router.replace("/teacher");
    else if (user.role === "PARENT") router.replace("/parent");
    else router.replace("/");
  };

  const finishStudentPinAuth = (data: PinAuthResponse) => {
    if (!data.token || !data.user) {
      throw new Error(data.message || data.error || "เข้าสู่ระบบไม่สำเร็จ");
    }
    saveAuthSession(data.token, data.user);
    try {
      if (data.joinedClassroomId) {
        // สแกน QR ห้องเรียน -> เข้าห้องเรียนนั้นถึงหน้าแชตทันที
        window.sessionStorage.setItem(`learnzy-active-room:${data.user.id}`, String(data.joinedClassroomId));
        window.sessionStorage.removeItem("learnzy-pending-join-code");
      } else if (data.joinStatus === "PENDING_APPROVAL") {
        window.sessionStorage.removeItem(`learnzy-active-room:${data.user.id}`);
        window.sessionStorage.removeItem("learnzy-pending-join-code");
      } else {
        // ล็อกอินปกติ (ไม่ผ่าน QR ห้องเรียน) -> ให้เลือกห้องเรียนเองทุกครั้ง
        window.sessionStorage.removeItem(`learnzy-active-room:${data.user.id}`);
      }
    } catch {
      // ignore storage error
    }
    if (data.joinedClassroomId) {
      feedback.success(
        `ยินดีต้อนรับ ${data.user.displayName}! เข้าสู่ห้องเรียน "${data.classroomSubject || "ที่เลือก"}" เรียบร้อยแล้ว`,
        data.status === "REGISTERED" ? "สมัครและเข้าห้องเรียนสำเร็จ" : "เข้าสู่ห้องเรียนสำเร็จ",
      );
    } else if (data.joinStatus === "PENDING_APPROVAL") {
      feedback.success(
        `เข้าสู่ระบบแล้ว และส่งคำขอเข้าห้อง "${data.classroomSubject || ""}" เรียบร้อย กรุณารอครูอนุมัติ`,
        "ส่งคำขอเข้าห้องเรียนแล้ว",
      );
    } else if (data.status === "REGISTERED") {
      feedback.success(
        `สร้างบัญชี "${data.user.displayName}" ด้วย PIN "${pendingPin || pinInput.trim()}" เรียบร้อยแล้ว เลือกห้องเรียนเพื่อเริ่มเรียนได้เลย`,
        "สมัครใช้งานสำเร็จ",
      );
    } else {
      feedback.success(`ยินดีต้อนรับกลับมา ${data.user.displayName}!`, "เข้าสู่ระบบสำเร็จ");
    }
    router.replace("/");
  };

  const handleCheckPin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const clean = pinInput.trim();
    if (!clean) return;
    setBusy(true);
    try {
      const response = await fetch(`${API_URL}/auth/student-pin/enter`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pin: clean,
          joinCode: pendingJoinCode || undefined,
        }),
      });
      const data = await readJsonSafe<PinAuthResponse>(response);
      if (!response.ok) {
        throw new Error(data.message || data.error || "ตรวจสอบ PIN ไม่สำเร็จ");
      }
      if (data.status === "NEW_PIN") {
        setPendingPin(data.pin || clean);
        setRegisterName("");
        setRegisterGrade("ม.5");
        setPinStep("register");
        return;
      }
      finishStudentPinAuth(data);
    } catch (cause) {
      setError(apiErrorMessage(cause, "เชื่อมต่อระบบไม่ได้", API_URL));
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterWithPin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!pendingPin.trim() || !registerName.trim()) return;
    setBusy(true);
    try {
      const response = await fetch(`${API_URL}/auth/student-pin/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pin: pendingPin.trim(),
          displayName: registerName.trim(),
          gradeLevel: registerGrade,
          joinCode: pendingJoinCode || undefined,
        }),
      });
      const data = await readJsonSafe<PinAuthResponse>(response);
      if (!response.ok) {
        throw new Error(data.message || data.error || "สร้างบัญชีไม่สำเร็จ");
      }
      finishStudentPinAuth(data);
    } catch (cause) {
      setError(apiErrorMessage(cause, "สร้างบัญชีไม่สำเร็จ", API_URL));
    } finally {
      setBusy(false);
    }
  };

  const handleStaffLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch(`${API_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await readJsonSafe<{ token?: string; user?: AuthUser; message?: string; error?: string }>(response);
      if (!response.ok || !data.token || !data.user) {
        throw new Error(data.message || data.error || "เข้าสู่ระบบไม่สำเร็จ");
      }
      saveAuthSession(data.token, data.user);
      redirectByRole(data.user);
    } catch (cause) {
      setError(apiErrorMessage(cause, "เชื่อมต่อระบบยืนยันตัวตนไม่ได้", API_URL));
    } finally {
      setBusy(false);
    }
  };

  const handleParentRegister = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!parentPdpaConsent) {
      setError("กรุณายอมรับเงื่อนไขคุ้มครองข้อมูลส่วนบุคคล (PDPA) ก่อนลงทะเบียนผู้ปกครอง");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${API_URL}/auth/parent/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: parentUsername.trim(),
          password: parentPassword,
          displayName: parentDisplayName.trim(),
          inviteCode: parentInviteCode.trim().toUpperCase(),
          pdpaConsent: parentPdpaConsent,
        }),
      });
      const data = await readJsonSafe<{ token?: string; user?: AuthUser; message?: string; error?: string }>(response);
      if (!response.ok || !data.token || !data.user) {
        throw new Error(data.message || data.error || "ลงทะเบียนผู้ปกครองไม่สำเร็จ");
      }
      saveAuthSession(data.token, data.user);
      feedback.success(`ลงทะเบียนผู้ปกครอง "${data.user.displayName}" สำเร็จ`, "ยินดีต้อนรับ");
      router.replace("/parent");
    } catch (cause) {
      setError(apiErrorMessage(cause, "ลงทะเบียนผู้ปกครองไม่สำเร็จ", API_URL));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-[100dvh] items-center justify-center px-2.5 py-3 sm:px-4 sm:py-8">
      <div className="cosmo-shell w-full max-w-md overflow-hidden rounded-3xl sm:rounded-[2rem]">
        <div className="grid h-1.5 w-full grid-cols-4" aria-hidden="true">
          <span className="bg-blue-500" />
          <span className="bg-teal-500" />
          <span className="bg-amber-400" />
          <span className="bg-rose-400" />
        </div>
        <div className="p-3.5 sm:p-7">
          <div className="mb-3 flex flex-col items-center text-center sm:mb-5">
            <LearnZyMascotFull size={78} className="animate-mascot-float drop-shadow-xs sm:h-[120px] sm:w-[120px]" />
            <h1 className="sr-only">Learnzy</h1>
            <p className="mt-1 text-xs font-medium text-slate-600">
              ผู้ช่วยสอน AI ชวนคิดทีละขั้นสำหรับนักเรียนและคุณครู
            </p>
          </div>

          <div className="cosmo-card rounded-2xl p-3.5 sm:rounded-3xl sm:p-6">
            <div className="mb-4 grid grid-cols-3 rounded-2xl bg-slate-100 p-1 text-xs sm:mb-5">
              <button
                type="button"
                disabled={busy}
                onClick={() => { setMode("student"); setPinStep("enter"); setPendingPin(""); setRegisterName(""); }}
                className={`inline-flex items-center justify-center gap-1 rounded-xl py-2.5 font-semibold transition disabled:opacity-50 sm:py-2 ${mode === "student" ? "bg-white text-blue-700 shadow-xs" : "text-slate-500 hover:text-slate-700"}`}
              >
                <GraduationCap className="h-3.5 w-3.5 shrink-0" /> นักเรียน
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => { setMode("login"); setPinStep("enter"); setPendingPin(""); setRegisterName(""); }}
                className={`inline-flex items-center justify-center gap-1 rounded-xl py-2.5 font-semibold transition disabled:opacity-50 sm:py-2 ${mode === "login" ? "bg-white text-blue-700 shadow-xs" : "text-slate-500 hover:text-slate-700"}`}
              >
                <LogIn className="h-3.5 w-3.5 shrink-0" /> ครู / รร.
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => { setMode("parent"); setPinStep("enter"); setPendingPin(""); setRegisterName(""); }}
                className={`inline-flex items-center justify-center gap-1 rounded-xl py-2.5 font-semibold transition disabled:opacity-50 sm:py-2 ${mode === "parent" ? "bg-white text-teal-700 shadow-xs" : "text-slate-500 hover:text-slate-700"}`}
              >
                <HeartHandshake className="h-3.5 w-3.5 shrink-0" /> ผู้ปกครอง
              </button>
            </div>

            {mode === "student" ? (
              <div className="space-y-3">
                {/* ขั้นที่ 1: ป้อน PIN (เคยใช้ -> เข้าสู่ระบบทันที / ยังไม่เคยใช้ -> ตั้งชื่อ+ระดับชั้น) */}
                {pinStep === "enter" ? (
                  <form onSubmit={(e) => void handleCheckPin(e)} className="space-y-3 rounded-2xl border border-blue-200 bg-blue-50/60 p-4">
                    <div>
                      <p className="flex items-center gap-1.5 text-sm font-extrabold text-blue-950">
                        <KeyRound className="h-4 w-4 text-blue-600" />
                        เข้าสู่ระบบนักเรียนด้วย PIN
                      </p>
                      {pendingJoinCode && (
                        <p className="mt-1.5 rounded-xl border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-[11px] font-bold text-teal-900">
                          สแกน QR ห้องเรียนรหัส <span className="font-mono text-blue-700">{pendingJoinCode}</span> — กรอก PIN เพื่อเข้าห้องเรียนนี้ทันที
                        </p>
                      )}
                      <p className="mt-1 text-xs leading-5 text-slate-600">
                        ป้อน <strong>PIN ตัวเลข 5 หลัก</strong> ของคุณ — หากเคยใช้แล้วจะเข้าสู่ระบบทันที หากเป็น PIN ใหม่ระบบจะให้ตั้งชื่อและระดับชั้นเพื่อใช้ครั้งถัดไป
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <input
                        autoFocus
                        required
                        inputMode="numeric"
                        pattern="[0-9]{5}"
                        value={pinInput}
                        onChange={(e) => setPinInput(e.target.value.replace(/\D/g, "").slice(0, 5))}
                        maxLength={5}
                        placeholder="00000"
                        className="min-w-0 flex-1 rounded-xl border border-blue-200 bg-white px-3.5 py-2.5 text-center font-mono text-lg font-extrabold tracking-[0.3em] outline-none focus:border-blue-500"
                      />
                      <button
                        type="submit"
                        disabled={busy || pinInput.length !== 5}
                        className="cosmo-user-bubble shrink-0 rounded-xl px-5 py-2.5 text-xs font-bold text-white disabled:opacity-40"
                      >
                        {busy ? "ตรวจ…" : "ถัดไป"}
                      </button>
                    </div>
                    <p className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>กรอกตัวเลข 5 หลักเท่านั้น (เช่น 65001)</span>
                      <span className={`font-mono font-bold ${pinInput.length === 5 ? "text-emerald-600" : "text-slate-400"}`}>
                        {pinInput.length}/5
                      </span>
                    </p>
                  </form>
                ) : (
                  /* ขั้นที่ 2: PIN ใหม่ไม่ซ้ำใคร -> กรอกชื่อและระดับชั้นเพื่อสร้างบัญชี */
                  <form onSubmit={(e) => void handleRegisterWithPin(e)} className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 text-sm font-extrabold text-emerald-950">
                        <UserPlus className="h-4 w-4 text-emerald-600" />
                        ตั้งค่าบัญชีใหม่ด้วย PIN นี้
                      </p>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => { setPinStep("enter"); setPendingPin(""); setRegisterName(""); }}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-white disabled:opacity-40"
                      >
                        <ArrowLeft className="h-3 w-3" /> เปลี่ยน PIN
                      </button>
                    </div>
                    <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs">
                      <span className="text-slate-500">PIN ประจำตัวของคุณ (ใช้ได้ ไม่ซ้ำ)</span>
                      <span className="font-mono font-extrabold text-emerald-700">{pendingPin}</span>
                    </div>
                    <label className="block text-xs font-bold text-slate-700">
                      ชื่อที่แสดง
                      <input
                        autoFocus
                        required
                        value={registerName}
                        onChange={(e) => setRegisterName(e.target.value)}
                        maxLength={120}
                        placeholder="เช่น น้องภัส หรือ ด.ช.ธนกฤต"
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-medium outline-none focus:border-emerald-500 sm:py-2 sm:text-sm"
                      />
                    </label>
                    <label className="block text-xs font-bold text-slate-700">
                      ระดับชั้นของคุณ
                      <select
                        value={registerGrade}
                        onChange={(e) => setRegisterGrade(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-medium outline-none focus:border-emerald-500 sm:py-2 sm:text-sm"
                      >
                        {GRADE_LEVELS.map((grade) => (
                          <option key={grade} value={grade}>{grade}</option>
                        ))}
                      </select>
                    </label>
                    <p className="text-[11px] text-emerald-900/80">
                      จำ PIN <strong className="font-mono">{pendingPin}</strong> ไว้ใช้เข้าสู่ระบบครั้งถัดไปได้ทันที (PIN ห้ามซ้ำกับผู้อื่น)
                    </p>
                    <button
                      type="submit"
                      disabled={busy || !registerName.trim()}
                      className="w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-40"
                    >
                      {busy ? "กำลังสร้างบัญชี…" : "สร้างบัญชีและเข้าสู่ระบบ"}
                    </button>
                  </form>
                )}
              </div>
            ) : mode === "parent" ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-teal-50/80 p-1 text-[11px]">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setParentSubMode("signin")}
                    className={`rounded-lg py-1.5 font-bold transition ${parentSubMode === "signin" ? "bg-white text-teal-700 shadow-xs" : "text-slate-500 hover:text-teal-700"}`}
                  >
                    เข้าสู่ระบบผู้ปกครอง
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setParentSubMode("register")}
                    className={`rounded-lg py-1.5 font-bold transition ${parentSubMode === "register" ? "bg-white text-teal-700 shadow-xs" : "text-slate-500 hover:text-teal-700"}`}
                  >
                    ลงทะเบียนด้วยรหัสเชิญ
                  </button>
                </div>

                {parentSubMode === "signin" ? (
                  <form onSubmit={(e) => void handleStaffLogin(e)} className="space-y-3">
                    <label className="block text-xs font-semibold text-slate-700">
                      ชื่อผู้ใช้ (Username)
                      <input
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="เช่น parent_somsri"
                        className="mt-1 w-full rounded-2xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-base outline-none focus:border-teal-500 focus:bg-white sm:text-sm"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700">
                      รหัสผ่าน
                      <input
                        required
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="กรอกรหัสผ่านของคุณ"
                        className="mt-1 w-full rounded-2xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-base outline-none focus:border-teal-500 focus:bg-white sm:text-sm"
                      />
                    </label>
                    <p className="text-[11px] leading-5 text-slate-500">
                      ยังไม่มีบัญชีผู้ปกครอง? กดแท็บ “ลงทะเบียนด้วยรหัสเชิญ” แล้วกรอกรหัส LZP-XXXXXX จากบุตรหลาน
                    </p>
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full rounded-2xl bg-teal-600 px-4 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-50"
                    >
                      {busy ? "กำลังตรวจสอบ…" : "เข้าสู่ระบบผู้ปกครอง"}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={(e) => void handleParentRegister(e)} className="space-y-2.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      รหัสเชิญจากนักเรียน (Invite Code)
                      <input
                        required
                        value={parentInviteCode}
                        onChange={(e) => setParentInviteCode(e.target.value.toUpperCase())}
                        placeholder="LZP-XXXXXX"
                        maxLength={16}
                        className="mt-1 w-full rounded-2xl border border-teal-200 bg-teal-50/40 px-3.5 py-2 font-mono text-sm font-bold uppercase tracking-wider outline-none focus:border-teal-500 focus:bg-white"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700">
                      ชื่อผู้ปกครองที่แสดง
                      <input
                        required
                        value={parentDisplayName}
                        onChange={(e) => setParentDisplayName(e.target.value)}
                        placeholder="เช่น คุณแม่สมศรี"
                        maxLength={120}
                        className="mt-1 w-full rounded-2xl border border-slate-200 bg-slate-50/60 px-3.5 py-2 text-sm outline-none focus:border-teal-500 focus:bg-white"
                      />
                    </label>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        ชื่อผู้ใช้ (Username)
                        <input
                          required
                          value={parentUsername}
                          onChange={(e) => setParentUsername(e.target.value)}
                          placeholder="parent_somsri"
                          className="mt-1 w-full rounded-2xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-sm outline-none focus:border-teal-500 focus:bg-white"
                        />
                      </label>
                      <label className="block text-xs font-semibold text-slate-700">
                        รหัสผ่าน
                        <input
                          required
                          type="password"
                          minLength={6}
                          value={parentPassword}
                          onChange={(e) => setParentPassword(e.target.value)}
                          placeholder="อย่างน้อย 6 ตัวอักษร"
                          className="mt-1 w-full rounded-2xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-sm outline-none focus:border-teal-500 focus:bg-white"
                        />
                      </label>
                    </div>
                    <label className="flex items-start gap-2 rounded-xl border border-teal-200 bg-teal-50/60 p-2.5 text-[11px] leading-4 text-slate-700">
                      <input
                        type="checkbox"
                        checked={parentPdpaConsent}
                        onChange={(e) => setParentPdpaConsent(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-teal-600"
                      />
                      <span>
                        ยินยอมตาม{" "}
                        <button type="button" onClick={openPrivacyPolicyModal} className="font-bold text-teal-700 underline">
                          นโยบาย PDPA
                        </button>{" "}
                        — ผู้ปกครองดูได้เฉพาะผลสรุปพัฒนาการและคะแนนงาน ไม่สามารถเปิดดูแชตส่วนตัวของนักเรียนได้
                      </span>
                    </label>
                    <button
                      type="submit"
                      disabled={busy || !parentPdpaConsent || !parentInviteCode.trim() || !parentUsername.trim() || !parentDisplayName.trim() || parentPassword.length < 6}
                      className="w-full rounded-2xl bg-teal-600 px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-45"
                    >
                      {busy ? "กำลังลงทะเบียน…" : "ลงทะเบียนและเชื่อมบัญชีผู้ปกครอง"}
                    </button>
                  </form>
                )}
              </div>
            ) : (
              <form onSubmit={(e) => void handleStaffLogin(e)} className="space-y-3">
                <label className="block text-xs font-semibold text-slate-700">
                  ชื่อผู้ใช้ (Username)
                  <input
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="เช่น teacher_somsri"
                    className="mt-1 w-full rounded-2xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-base outline-none focus:border-blue-500 focus:bg-white sm:text-sm"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  รหัสผ่าน
                  <input
                    required
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="กรอกรหัสผ่านที่ได้รับจากผู้ดูแลโรงเรียน"
                    className="mt-1 w-full rounded-2xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-base outline-none focus:border-blue-500 focus:bg-white sm:text-sm"
                  />
                </label>
                <p className="text-[11px] leading-5 text-slate-500">
                  บัญชีครูผู้สอนและผู้ดูแลโรงเรียนจัดการโดยผู้ดูแลระบบ (Admin)
                </p>
                <button
                  type="submit"
                  disabled={busy}
                  className="cosmo-user-bubble w-full rounded-2xl px-4 py-3 text-sm font-bold text-white transition hover:brightness-105 disabled:opacity-50"
                >
                  {busy ? "กำลังตรวจสอบ…" : "เข้าสู่ระบบ"}
                </button>
              </form>
            )}

            {busy && (
              <div className="mt-3">
                <LearnZyLoadingCard compact title="กำลังเข้าสู่ระบบ…" />
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 border-t border-slate-100 pt-3 text-center">
              <button
                type="button"
                onClick={openPrivacyPolicyModal}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 transition hover:text-teal-700"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-teal-600" />
                นโยบายข้อมูลส่วนบุคคล (PDPA)
              </button>
              <button
                type="button"
                onClick={openCookieSettingsModal}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 transition hover:text-amber-700"
              >
                <Cookie className="h-3.5 w-3.5 text-amber-600" />
                ตั้งค่าคุกกี้
              </button>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
