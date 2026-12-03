"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Cookie,
  GraduationCap,
  KeyRound,
  Lock,
  LockOpen,
  LogIn,
  QrCode,
  Search,
  ShieldCheck,
  UserPlus,
  X,
} from "lucide-react";
import { API_URL, AuthUser, saveAuthSession } from "@/lib/auth";
import { apiErrorMessage, readJsonSafe } from "@/lib/apiError";
import { GRADE_LEVELS } from "@/lib/constants";
import { openCookieSettingsModal } from "@/lib/cookieConsent";
import { LearnZyLoadingCard } from "@/components/LearnZyLoadingCard";
import { LearnZyMascotFull } from "@/components/LearnZyMascot";
import { QrScannerModal } from "@/components/QrScannerModal";
import { useFeedback } from "@/components/FeedbackProvider";
import { openPrivacyPolicyModal } from "@/components/PrivacyConsentGate";

const PENDING_JOIN_CODE_KEY = "learnzy-pending-join-code";

interface StudentEntry {
  id: number;
  displayName: string;
  requiresCode?: boolean;
  gradeLevel: string;
  classroomIds?: number[];
}

interface JoinClassroomInfo {
  id: number;
  joinCode: string;
  subjectName: string;
  gradeLevel: string;
  roomName: string;
  teacherName: string;
  locked?: boolean;
}

interface PinAuthResponse {
  status?: "LOGGED_IN" | "REGISTERED" | "NEW_PIN";
  pin?: string;
  token?: string;
  user?: AuthUser;
  joinedClassroomId?: number;
  joinStatus?: "ENROLLED" | "AUTO_JOINED" | "PENDING_APPROVAL" | "SCHOOL_MISMATCH" | "NONE";
  classroomSubject?: string;
  message?: string;
  error?: string;
}

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"student" | "login">("student");

  // ขั้นตอนเข้าสู่ระบบ/สมัครด้วย PIN สำหรับนักเรียน
  const [pinStep, setPinStep] = useState<"enter" | "register">("enter");
  const [pinInput, setPinInput] = useState("");
  const [pendingPin, setPendingPin] = useState("");
  const [registerName, setRegisterName] = useState("");
  const [registerGrade, setRegisterGrade] = useState("ม.5");

  // ข้อมูลห้องเรียนจากการสแกน QR หรือค้นหารหัสห้อง 6 หลัก
  const [qrJoinCode, setQrJoinCode] = useState("");
  const [isQrScannerOpen, setIsQrScannerOpen] = useState(false);
  const [roomCodeInput, setRoomCodeInput] = useState("");
  const [matchedRoom, setMatchedRoom] = useState<JoinClassroomInfo | null>(null);
  const [showRoomRoster, setShowRoomRoster] = useState(false);
  const [allStudents, setAllStudents] = useState<StudentEntry[]>([]);
  const [studentsState, setStudentsState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [studentQuery, setStudentQuery] = useState("");

  // ยืนยันรหัสนักเรียนเมื่อคลิกเลือกชื่อจากห้อง
  const [pinTarget, setPinTarget] = useState<StudentEntry | null>(null);
  const [pinCodeInput, setPinCodeInput] = useState("");

  // ฟอร์มครู / ผู้ดูแลโรงเรียน
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback();
  const setError = useCallback((msg: string) => {
    if (msg.trim()) feedback.error(msg);
  }, [feedback]);

  const activeJoinCode = (qrJoinCode || matchedRoom?.joinCode || roomCodeInput).trim().toUpperCase();

  const lookupRoomStudents = useCallback(async (rawCode: string, silentError = false) => {
    const clean = rawCode.trim().toUpperCase();
    if (!clean) return;
    setStudentsState("loading");
    setPinTarget(null);
    try {
      const res = await fetch(`${API_URL}/auth/join/${encodeURIComponent(clean)}`);
      const data = await readJsonSafe<{ classroom?: JoinClassroomInfo; students?: StudentEntry[]; message?: string }>(res);
      if (!res.ok) {
        throw new Error(data.message || `ไม่พบห้องเรียนรหัส ${clean}`);
      }
      setMatchedRoom(data.classroom ?? null);
      if (data.classroom?.gradeLevel) {
        setRegisterGrade(data.classroom.gradeLevel);
      }
      setAllStudents(Array.isArray(data.students) ? data.students : []);
      setStudentsState("ready");
    } catch (cause) {
      setMatchedRoom(null);
      setAllStudents([]);
      setStudentsState("error");
      if (!silentError) {
        setError(apiErrorMessage(cause, "ค้นหาห้องเรียนไม่สำเร็จ", API_URL));
      }
    }
  }, [setError]);

  useEffect(() => {
    let cancelled = false;
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const codeFromUrl = (params.get("code") || "").trim().toUpperCase();
      if (codeFromUrl) {
        try {
          window.sessionStorage.setItem(PENDING_JOIN_CODE_KEY, codeFromUrl);
        } catch {
          // ignore storage error
        }
        void Promise.resolve().then(() => {
          if (!cancelled) {
            setMode("student");
            setQrJoinCode(codeFromUrl);
            setRoomCodeInput(codeFromUrl);
            void lookupRoomStudents(codeFromUrl);
          }
        });
      }
    }
    return () => { cancelled = true; };
  }, [lookupRoomStudents]);

  const redirectByRole = (user: AuthUser) => {
    if (user.role === "ADMIN") router.push("/school");
    else if (user.role === "TEACHER") router.push("/teacher");
    else router.push("/");
  };

  const finishPinAuth = (data: PinAuthResponse) => {
    if (!data.token || !data.user) {
      throw new Error(data.message || data.error || "เข้าสู่ระบบไม่สำเร็จ");
    }
    saveAuthSession(data.token, data.user);
    try {
      window.sessionStorage.removeItem(PENDING_JOIN_CODE_KEY);
      if (data.joinedClassroomId) {
        window.sessionStorage.setItem(`learnzy-active-room:${data.user.id}`, String(data.joinedClassroomId));
      }
    } catch {
      // ignore storage error
    }

    if (data.joinStatus === "AUTO_JOINED" && data.classroomSubject) {
      feedback.success(`เข้าห้องเรียน "${data.classroomSubject}" เรียบร้อยแล้ว!`, "พร้อมเรียน");
    } else if (data.joinStatus === "PENDING_APPROVAL" && data.classroomSubject) {
      feedback.info(`ส่งคำขอเข้าห้อง "${data.classroomSubject}" แล้ว กรุณารอครูอนุมัติ`, "รอครูอนุมัติ");
    } else if (data.status === "REGISTERED") {
      feedback.success(`สร้างบัญชี "${data.user.displayName}" ด้วย PIN "${pendingPin || pinInput.trim()}" เรียบร้อยแล้ว`);
    }
    router.push("/");
  };

  const handleCheckPin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const clean = pinInput.trim();
    if (!clean) return;
    setBusy(true);
    try {
      const response = await fetch(`${API_URL}/auth/student-pin/enter`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pin: clean,
          joinCode: activeJoinCode || undefined,
        }),
      });
      const data = await readJsonSafe<PinAuthResponse>(response);
      if (!response.ok) {
        throw new Error(data.message || data.error || "ตรวจสอบ PIN ไม่สำเร็จ");
      }
      if (data.status === "NEW_PIN") {
        setPendingPin(data.pin || clean);
        setRegisterName("");
        setRegisterGrade(matchedRoom?.gradeLevel || "ม.5");
        setPinStep("register");
        return;
      }
      finishPinAuth(data);
    } catch (cause) {
      setError(apiErrorMessage(cause, "เชื่อมต่อระบบไม่ได้", API_URL));
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterWithPin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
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
          joinCode: activeJoinCode || undefined,
        }),
      });
      const data = await readJsonSafe<PinAuthResponse>(response);
      if (!response.ok) {
        throw new Error(data.message || data.error || "สร้างบัญชีไม่สำเร็จ");
      }
      finishPinAuth(data);
    } catch (cause) {
      setError(apiErrorMessage(cause, "สร้างบัญชีไม่สำเร็จ", API_URL));
    } finally {
      setBusy(false);
    }
  };

  const enterAsStudent = async (student: StudentEntry, providedCode?: string) => {
    if (student.requiresCode && !providedCode) {
      setPinTarget(student);
      setPinCodeInput("");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${API_URL}/auth/student-enter`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: student.id,
          studentCode: providedCode || "",
        }),
      });
      const data = await readJsonSafe<{ token?: string; user?: AuthUser; message?: string }>(response);
      if (!response.ok || !data.token || !data.user) {
        throw new Error(data.message || "เข้าสู่ระบบนักเรียนไม่สำเร็จ");
      }
      saveAuthSession(data.token, data.user);
      router.push("/");
    } catch (cause) {
      setError(apiErrorMessage(cause, "เชื่อมต่อระบบไม่ได้", API_URL));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await fetch(`${API_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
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

  const filteredStudents = allStudents.filter((s) => {
    const q = studentQuery.trim().toLowerCase();
    if (!q) return true;
    return s.displayName.toLowerCase().includes(q)
      || (s.gradeLevel || "").toLowerCase().includes(q);
  });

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
            <div className="mb-4 grid grid-cols-2 rounded-2xl bg-slate-100 p-1 text-xs sm:mb-5">
              <button
                type="button"
                onClick={() => setMode("student")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 font-semibold transition sm:py-2 ${mode === "student" ? "bg-white text-blue-700 shadow-xs" : "text-slate-500 hover:text-slate-700"}`}
              >
                <GraduationCap className="h-3.5 w-3.5" /> นักเรียน
              </button>
              <button
                type="button"
                onClick={() => setMode("login")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 font-semibold transition sm:py-2 ${mode === "login" ? "bg-white text-blue-700 shadow-xs" : "text-slate-500 hover:text-slate-700"}`}
              >
                <LogIn className="h-3.5 w-3.5" /> ครู / ผู้ดูแล รร.
              </button>
            </div>

            {mode === "student" ? (
              <div className="space-y-3">
                {/* ปุ่มสแกน QR ห้องเรียนในแอปโดยตรง */}
                <button
                  type="button"
                  onClick={() => setIsQrScannerOpen(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-teal-200 bg-teal-50/80 px-4 py-2.5 text-xs font-extrabold text-teal-900 shadow-xs transition hover:bg-teal-100"
                >
                  <QrCode className="h-4 w-4 text-teal-600" />
                  สแกน QR Code ห้องเรียน
                </button>

                {/* แบนเนอร์ห้องเรียนเมื่อสแกน QR Code หรือกรอกรหัสห้อง */}
                {matchedRoom ? (
                  <div className={`rounded-2xl border px-3.5 py-2.5 text-xs ${
                    matchedRoom.locked === false
                      ? "border-emerald-200 bg-emerald-50/80 text-emerald-950"
                      : "border-teal-200 bg-teal-50/80 text-teal-950"
                  }`}>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <p className="font-extrabold">
                        {matchedRoom.subjectName} · {matchedRoom.gradeLevel} {matchedRoom.roomName}
                      </p>
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        matchedRoom.locked === false
                          ? "bg-emerald-600 text-white"
                          : "bg-amber-100 text-amber-900"
                      }`}>
                        {matchedRoom.locked === false ? (
                          <><LockOpen className="h-2.5 w-2.5" /> เปิดอิสระ เข้าได้ทันที</>
                        ) : (
                          <><Lock className="h-2.5 w-2.5" /> ล็อกห้อง รอครูอนุมัติ</>
                        )}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] opacity-80">
                      {matchedRoom.teacherName} · รหัสห้อง <span className="font-mono font-bold">{matchedRoom.joinCode}</span>
                    </p>
                  </div>
                ) : qrJoinCode ? (
                  <div className="rounded-2xl border border-teal-200 bg-teal-50/80 px-3.5 py-2.5 text-xs text-teal-900">
                    พบรหัสห้องเรียน <span className="font-mono font-bold">{qrJoinCode}</span> — กรอก PIN ด้านล่างเพื่อเข้าเรียน
                  </div>
                ) : null}

                {/* ขั้นที่ 1: ป้อน PIN (ถ้าเคยใช้ -> เข้าทันที, ถ้ายังไม่มี -> ไปขั้นสร้างชื่อ+ระดับชั้น) */}
                {pinStep === "enter" ? (
                  <form onSubmit={(e) => void handleCheckPin(e)} className="space-y-2.5 rounded-2xl border border-blue-200 bg-blue-50/60 p-3.5">
                    <p className="flex items-center gap-1.5 text-xs font-extrabold text-blue-950">
                      <KeyRound className="h-4 w-4 text-blue-600" />
                      เข้าสู่ระบบ / สมัครใช้งานด้วย PIN
                    </p>
                    <p className="text-[11px] leading-4 text-slate-600">
                      กรอก PIN ประจำตัว (เช่น เลขประจำตัวนักเรียน) — หากเคยใช้แล้วจะเข้าเรียนทันที หากเป็น PIN ใหม่ระบบจะให้ตั้งชื่อและระดับชั้น
                    </p>
                    <div className="flex gap-2">
                      <input
                        autoFocus
                        required
                        value={pinInput}
                        onChange={(e) => setPinInput(e.target.value)}
                        maxLength={40}
                        placeholder="กรอก PIN ของคุณ เช่น 65001"
                        className="min-w-0 flex-1 rounded-xl border border-blue-200 bg-white px-3 py-2.5 text-base font-bold outline-none focus:border-blue-500 sm:py-2 sm:text-sm"
                      />
                      <button
                        type="submit"
                        disabled={busy || !pinInput.trim()}
                        className="cosmo-user-bubble shrink-0 rounded-xl px-4 py-2.5 text-xs font-bold text-white disabled:opacity-40 sm:py-2"
                      >
                        {busy ? "ตรวจ…" : "ถัดไป"}
                      </button>
                    </div>
                  </form>
                ) : (
                  /* ขั้นที่ 2: PIN ใหม่ไม่ซ้ำใคร -> กรอกชื่อและระดับชั้นเพื่อสร้างบัญชี */
                  <form onSubmit={(e) => void handleRegisterWithPin(e)} className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-950">
                        <UserPlus className="h-4 w-4 text-emerald-600" />
                        ตั้งค่าบัญชีใหม่สำหรับ PIN นี้
                      </p>
                      <button
                        type="button"
                        onClick={() => setPinStep("enter")}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-white"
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
                      จำ PIN <strong className="font-mono">{pendingPin}</strong> ไว้ใช้เข้าสู่ระบบครั้งถัดไปได้ทันที
                    </p>
                    <button
                      type="submit"
                      disabled={busy || !registerName.trim()}
                      className="w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-40"
                    >
                      {busy ? "กำลังสร้างบัญชี…" : "สร้างบัญชีและเข้าเรียนเลย"}
                    </button>
                  </form>
                )}

                {/* ส่วนเสริมพับได้: เลือกชื่อจากรหัสห้องเรียน 6 หลัก */}
                <div className="rounded-2xl border border-slate-200 bg-white">
                  <button
                    type="button"
                    onClick={() => setShowRoomRoster((open) => !open)}
                    className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
                  >
                    <span>หรือกรอกรหัสห้องเรียน 6 หลักเพื่อดูรายชื่อในห้อง</span>
                    {showRoomRoster ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
                  </button>

                  {showRoomRoster && (
                    <div className="space-y-2.5 border-t border-slate-100 p-3">
                      <form
                        onSubmit={(e) => { e.preventDefault(); void lookupRoomStudents(roomCodeInput); }}
                        className="flex gap-2"
                      >
                        <input
                          value={roomCodeInput}
                          onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                          placeholder="รหัสห้อง เช่น A1B2C3"
                          maxLength={12}
                          className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-base font-bold uppercase tracking-wider outline-none focus:border-blue-500 focus:bg-white sm:text-xs"
                        />
                        <button
                          type="submit"
                          disabled={studentsState === "loading" || !roomCodeInput.trim()}
                          className="cosmo-action-chip shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold disabled:opacity-40"
                        >
                          {studentsState === "loading" ? "ค้นหา…" : "ค้นหาห้อง"}
                        </button>
                      </form>

                      {pinTarget && (
                        <form
                          onSubmit={(e) => { e.preventDefault(); void enterAsStudent(pinTarget, pinCodeInput); }}
                          className="rounded-xl border border-blue-200 bg-blue-50 p-3"
                        >
                          <div className="mb-1.5 flex items-center justify-between">
                            <p className="flex items-center gap-1.5 text-xs font-bold text-blue-950">
                              <Lock className="h-3.5 w-3.5 text-blue-600" /> ยืนยัน PIN: {pinTarget.displayName}
                            </p>
                            <button type="button" onClick={() => setPinTarget(null)} className="text-blue-500 hover:text-blue-800">
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="flex gap-2">
                            <input
                              autoFocus
                              required
                              value={pinCodeInput}
                              onChange={(e) => setPinCodeInput(e.target.value)}
                              placeholder="กรอก PIN"
                              className="min-w-0 flex-1 rounded-xl border border-blue-200 bg-white px-3 py-1.5 text-base font-semibold outline-none focus:border-blue-500 sm:text-xs"
                            />
                            <button
                              type="submit"
                              disabled={busy || !pinCodeInput.trim()}
                              className="cosmo-user-bubble shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-40"
                            >
                              ยืนยัน
                            </button>
                          </div>
                        </form>
                      )}

                      {studentsState === "ready" && allStudents.length > 0 && (
                        <div className="relative">
                          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                          <input
                            value={studentQuery}
                            onChange={(e) => setStudentQuery(e.target.value)}
                            placeholder="ค้นหาชื่อนักเรียนในห้องนี้…"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pl-8 pr-3 text-base outline-none focus:border-blue-500 focus:bg-white sm:text-xs"
                          />
                        </div>
                      )}

                      <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                        {studentsState === "loading" ? (
                          <LearnZyLoadingCard compact title="กำลังค้นหารายชื่อในห้องเรียน…" />
                        ) : studentsState === "error" ? (
                          <p className="rounded-xl border border-dashed border-rose-200 bg-rose-50/40 px-3 py-4 text-center text-xs text-rose-600">
                            ไม่พบห้องเรียนตามรหัสที่ระบุ
                          </p>
                        ) : studentsState === "ready" && filteredStudents.length === 0 ? (
                          <p className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400">
                            ยังไม่มีรายชื่อนักเรียนในห้องเรียนนี้ — ใช้ช่องกรอก PIN ด้านบนเพื่อเข้าเรียนได้เลย
                          </p>
                        ) : (
                          filteredStudents.map((student) => (
                            <button
                              key={student.id}
                              type="button"
                              disabled={busy}
                              onClick={() => void enterAsStudent(student)}
                              className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition hover:border-blue-400 hover:bg-blue-50/50 disabled:opacity-50 ${
                                pinTarget?.id === student.id ? "border-blue-400 bg-blue-50/60" : "border-slate-200 bg-white"
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="flex items-center gap-1.5 truncate text-xs font-bold text-slate-800">
                                  <span className="truncate">{student.displayName}</span>
                                  {student.requiresCode && (
                                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                                      <Lock className="h-2.5 w-2.5" /> PIN
                                    </span>
                                  )}
                                </p>
                                <p className="text-[10px] text-slate-500">{student.gradeLevel || "นักเรียน"}</p>
                              </div>
                              <span className="cosmo-action-chip shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold">
                                {student.requiresCode ? "ใส่ PIN" : "เข้าสู่ระบบ"}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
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

      {isQrScannerOpen && (
        <QrScannerModal
          onClose={() => setIsQrScannerOpen(false)}
          onDetected={(code) => {
            setIsQrScannerOpen(false);
            setQrJoinCode(code);
            setRoomCodeInput(code);
            try {
              window.sessionStorage.setItem(PENDING_JOIN_CODE_KEY, code);
            } catch {
              // ignore storage error
            }
            feedback.success(`สแกนพบรหัสห้องเรียน ${code} แล้ว กรอก PIN เพื่อเข้าเรียนได้เลย`, "สแกน QR สำเร็จ");
            void lookupRoomStudents(code);
          }}
        />
      )}
    </main>
  );
}
