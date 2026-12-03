"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Cookie, GraduationCap, KeyRound, Lock, LogIn, Search, ShieldCheck, X } from "lucide-react";
import { API_URL, AuthUser, saveAuthSession } from "@/lib/auth";
import { apiErrorMessage, readJsonSafe } from "@/lib/apiError";
import { openCookieSettingsModal } from "@/lib/cookieConsent";
import { LearnZyLoadingCard } from "@/components/LearnZyLoadingCard";
import { LearnZyMascotFull } from "@/components/LearnZyMascot";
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
}

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"student" | "login">("student");
  const [allStudents, setAllStudents] = useState<StudentEntry[]>([]);
  const [studentsState, setStudentsState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [roomCodeInput, setRoomCodeInput] = useState("");
  const [matchedRoom, setMatchedRoom] = useState<JoinClassroomInfo | null>(null);
  const [directStudentCode, setDirectStudentCode] = useState("");
  const [studentQuery, setStudentQuery] = useState("");
  const [qrJoinCode, setQrJoinCode] = useState("");

  // ยืนยันรหัสนักเรียน / PIN เมื่อนักเรียนมีรหัสตั้งไว้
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

  const lookupRoomStudents = useCallback(async (rawCode: string) => {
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
      setAllStudents(Array.isArray(data.students) ? data.students : []);
      setStudentsState("ready");
    } catch (cause) {
      setMatchedRoom(null);
      setAllStudents([]);
      setStudentsState("error");
      setError(apiErrorMessage(cause, "ค้นหาห้องเรียนไม่สำเร็จ", API_URL));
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

  const enterByStudentCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const clean = directStudentCode.trim();
    if (!clean) return;
    setBusy(true);
    try {
      const response = await fetch(`${API_URL}/auth/student-enter-code`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentCode: clean }),
      });
      const data = await readJsonSafe<{ token?: string; user?: AuthUser; message?: string }>(response);
      if (!response.ok || !data.token || !data.user) {
        throw new Error(data.message || "ไม่พบรหัสนักเรียนนี้ในระบบ");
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
                {qrJoinCode && (
                  <div className="rounded-2xl border border-teal-200 bg-teal-50/80 px-3.5 py-2.5 text-xs text-teal-900">
                    พบรหัสห้องเรียน <span className="font-mono font-bold">{qrJoinCode}</span> — เลือกชื่อของคุณด้านล่างเพื่อไปส่งคำขอเข้าห้องให้ครูอนุมัติ
                  </div>
                )}

                {/* ยืนยันรหัสนักเรียน / PIN เมื่อคลิกชื่อที่มีรหัสตั้งไว้ */}
                {pinTarget && (
                  <form
                    onSubmit={(e) => { e.preventDefault(); void enterAsStudent(pinTarget, pinCodeInput); }}
                    className="rounded-2xl border border-blue-200 bg-blue-50 p-3.5"
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-blue-950">
                        <Lock className="h-3.5 w-3.5 text-blue-600" /> ยืนยันตัวตน: {pinTarget.displayName}
                      </p>
                      <button type="button" onClick={() => setPinTarget(null)} className="text-blue-500 hover:text-blue-800">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mb-2 text-[11px] text-blue-800">กรอกรหัสนักเรียน / เลขที่ ที่ผู้ดูแลโรงเรียนตั้งไว้เพื่อเข้าเรียน</p>
                    <div className="flex gap-2">
                      <input
                        autoFocus
                        required
                        value={pinCodeInput}
                        onChange={(e) => setPinCodeInput(e.target.value)}
                        placeholder="เช่น 65001"
                        className="min-w-0 flex-1 rounded-xl border border-blue-200 bg-white px-3 py-2 text-base font-semibold outline-none focus:border-blue-500 sm:text-xs"
                      />
                      <button
                        type="submit"
                        disabled={busy || !pinCodeInput.trim()}
                        className="cosmo-user-bubble shrink-0 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
                      >
                        {busy ? "ตรวจ…" : "ยืนยัน"}
                      </button>
                    </div>
                  </form>
                )}

                {/* เข้าสู่ระบบด้วยรหัสนักเรียน / PIN โดยตรง */}
                <form onSubmit={(e) => void enterByStudentCode(e)} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                  <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    <KeyRound className="h-3.5 w-3.5 text-blue-600" /> เข้าสู่ระบบด้วยรหัสนักเรียน / PIN
                  </p>
                  <div className="flex gap-2">
                    <input
                      value={directStudentCode}
                      onChange={(e) => setDirectStudentCode(e.target.value)}
                      placeholder="กรอกรหัสนักเรียน เช่น 65001"
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-base font-semibold outline-none focus:border-blue-500 sm:text-xs"
                    />
                    <button
                      type="submit"
                      disabled={busy || !directStudentCode.trim()}
                      className="cosmo-user-bubble shrink-0 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
                    >
                      {busy ? "ตรวจ…" : "เข้าเรียน"}
                    </button>
                  </div>
                </form>

                {/* หรือกรอกรหัสห้องเรียน 6 หลักเพื่อเลือกชื่อเฉพาะนักเรียนในห้องนั้น */}
                <form
                  onSubmit={(e) => { e.preventDefault(); void lookupRoomStudents(roomCodeInput); }}
                  className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3"
                >
                  <p className="text-xs font-semibold text-slate-700">
                    หรือกรอก <strong>รหัสห้องเรียน 6 หลัก</strong> จากครูเพื่อเลือกชื่อในห้องของคุณ
                  </p>
                  <div className="flex gap-2">
                    <input
                      value={roomCodeInput}
                      onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                      placeholder="เช่น A1B2C3"
                      maxLength={12}
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-base font-bold uppercase tracking-wider outline-none focus:border-blue-500 focus:bg-white sm:text-xs"
                    />
                    <button
                      type="submit"
                      disabled={studentsState === "loading" || !roomCodeInput.trim()}
                      className="cosmo-action-chip shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold disabled:opacity-40"
                    >
                      {studentsState === "loading" ? "กำลังค้นหา…" : "ค้นหาห้อง"}
                    </button>
                  </div>
                  {matchedRoom && (
                    <p className="text-[11px] font-semibold text-teal-700">
                      ห้องเรียน: {matchedRoom.subjectName} {matchedRoom.gradeLevel} {matchedRoom.roomName} · {matchedRoom.teacherName}
                    </p>
                  )}
                </form>

                {studentsState === "ready" && allStudents.length > 0 && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400 sm:top-2.5" />
                    <input
                      value={studentQuery}
                      onChange={(e) => setStudentQuery(e.target.value)}
                      placeholder="ค้นหาชื่อนักเรียนในห้องนี้..."
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50/70 py-2 pl-9 pr-3 text-base outline-none focus:border-blue-500 focus:bg-white sm:text-sm"
                    />
                  </div>
                )}

                <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                  {studentsState === "loading" ? (
                    <LearnZyLoadingCard compact title="กำลังค้นหารายชื่อในห้องเรียน…" />
                  ) : studentsState === "idle" ? (
                    <p className="rounded-2xl border border-dashed border-slate-200 px-3 py-5 text-center text-xs text-slate-400">
                      กรอกรหัสนักเรียนด้านบน หรือใส่รหัสห้องเรียน 6 หลักเพื่อดูรายชื่อในห้องของคุณ (เพื่อความเป็นส่วนตัวของนักเรียน)
                    </p>
                  ) : studentsState === "error" ? (
                    <p className="rounded-2xl border border-dashed border-rose-200 bg-rose-50/40 px-3 py-5 text-center text-xs text-rose-600">
                      ไม่พบห้องเรียนตามรหัสที่ระบุ กรุณาตรวจสอบรหัสกับคุณครูอีกครั้ง
                    </p>
                  ) : filteredStudents.length === 0 ? (
                    <p className="rounded-2xl border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-400">
                      ยังไม่มีรายชื่อนักเรียนในห้องเรียนนี้ หรือไม่พบชื่อที่ค้นหา
                    </p>
                  ) : (
                    filteredStudents.map((student) => (
                      <button
                        key={student.id}
                        type="button"
                        disabled={busy}
                        onClick={() => void enterAsStudent(student)}
                        className={`flex w-full items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-left transition hover:border-blue-400 hover:bg-blue-50/50 disabled:opacity-50 ${pinTarget?.id === student.id ? "border-blue-400 bg-blue-50/60" : "border-slate-200 bg-white"
                          }`}
                      >
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate text-sm font-bold text-slate-800">
                            <span className="truncate">{student.displayName}</span>
                            {student.requiresCode && (
                              <span title="ต้องยืนยันรหัสนักเรียน" className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                                <Lock className="h-2.5 w-2.5" /> PIN
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {student.gradeLevel || "นักเรียน"}
                            {student.classroomIds
                              ? ` · ${student.classroomIds.length > 0 ? `ลงทะเบียน ${student.classroomIds.length} ห้องเรียน` : "ยังไม่เข้าห้องเรียน"}`
                              : ""}
                          </p>
                        </div>
                        <span className="cosmo-action-chip shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold">
                          {student.requiresCode ? "ใส่รหัส" : "เข้าสู่ระบบ"}
                        </span>
                      </button>
                    ))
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
                  บัญชีครูผู้สอนและนักเรียนสร้างและจัดการโดยผู้ดูแลโรงเรียน (Admin) เท่านั้น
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
