"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  Edit3, GraduationCap, KeyRound, Plus, Save, Search, Trash2, UserCheck, UserPlus, Users, X,
} from "lucide-react";
import { API_URL, authFetch } from "@/lib/auth";
import { apiErrorMessage, readJsonSafe } from "@/lib/apiError";
import { GRADE_LEVELS } from "@/lib/constants";
import { useFeedback } from "@/components/FeedbackProvider";

const GRADES = GRADE_LEVELS;

interface SchoolTeacherRow {
  id: number;
  username: string;
  displayName: string;
  schoolName: string;
  classroomCount: number;
}

interface SchoolStudentRow {
  id: number;
  username: string;
  displayName: string;
  studentCode: string;
  gradeLevel: string;
  passwordless: boolean;
  classroomCount: number;
}

export function SchoolPersonnelManager({
  mode,
  schoolName,
  currentUserId,
  onChanged,
  onNotify,
  onError,
}: {
  mode: "teachers" | "students";
  schoolName: string;
  currentUserId?: number;
  onChanged?: () => void;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const feedback = useFeedback();
  const [teachers, setTeachers] = useState<SchoolTeacherRow[]>([]);
  const [students, setStudents] = useState<SchoolStudentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  // ฟอร์มเพิ่มครู
  const [teacherName, setTeacherName] = useState("");
  const [teacherUsername, setTeacherUsername] = useState("");
  const [teacherPassword, setTeacherPassword] = useState("");

  // ฟอร์มแก้ไขครู
  const [editingTeacherId, setEditingTeacherId] = useState<number | null>(null);
  const [editTeacherName, setEditTeacherName] = useState("");
  const [editTeacherPassword, setEditTeacherPassword] = useState("");

  // ฟอร์มเพิ่มนักเรียน
  const [studentName, setStudentName] = useState("");
  const [studentCode, setStudentCode] = useState("");
  const [studentGrade, setStudentGrade] = useState("ม.5");

  // ฟอร์มแก้ไขนักเรียน
  const [editingStudentId, setEditingStudentId] = useState<number | null>(null);
  const [editStudentName, setEditStudentName] = useState("");
  const [editStudentCode, setEditStudentCode] = useState("");
  const [editStudentGrade, setEditStudentGrade] = useState("ม.5");

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch(`${API_URL}/school/users`);
      const data = await readJsonSafe<{ teachers?: SchoolTeacherRow[]; students?: SchoolStudentRow[]; message?: string }>(res);
      if (!res.ok) throw new Error(data.message || "โหลดรายชื่อบุคลากรไม่ได้");
      setTeachers(Array.isArray(data.teachers) ? data.teachers : []);
      setStudents(Array.isArray(data.students) ? data.students : []);
    } catch (cause) {
      onError(apiErrorMessage(cause, "โหลดรายชื่อบุคลากรไม่ได้", API_URL));
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void Promise.resolve().then(() => loadUsers());
  }, [loadUsers]);

  const [prevMode, setPrevMode] = useState(mode);
  if (prevMode !== mode) {
    setPrevMode(mode);
    setSearchQuery("");
    setEditingTeacherId(null);
    setEditingStudentId(null);
  }

  const handleCreateTeacher = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!teacherName.trim() || !teacherUsername.trim() || !teacherPassword.trim()) return;
    setBusy(true);
    onError("");
    onNotify("");
    try {
      const res = await authFetch(`${API_URL}/school/teachers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: teacherName.trim(),
          username: teacherUsername.trim(),
          password: teacherPassword,
          schoolName,
        }),
      });
      const data = await readJsonSafe<SchoolTeacherRow & { message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "เพิ่มบัญชีครูไม่สำเร็จ");
      setTeacherName("");
      setTeacherUsername("");
      setTeacherPassword("");
      await loadUsers();
      onChanged?.();
      onNotify(`เพิ่มครู "${data.displayName}" (@${data.username}) เข้าโรงเรียนเรียบร้อยแล้ว`);
    } catch (cause) {
      onError(apiErrorMessage(cause, "เพิ่มบัญชีครูไม่ได้", API_URL));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTeacher = async (teacherId: number) => {
    if (!editTeacherName.trim()) return;
    setBusy(true);
    onError("");
    onNotify("");
    try {
      const res = await authFetch(`${API_URL}/school/teachers/${teacherId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: editTeacherName.trim(),
          newPassword: editTeacherPassword.trim() || undefined,
        }),
      });
      const data = await readJsonSafe<SchoolTeacherRow & { message?: string }>(res);
      if (!res.ok) throw new Error(data.message || "แก้ไขข้อมูลครูไม่สำเร็จ");
      setEditingTeacherId(null);
      setEditTeacherPassword("");
      await loadUsers();
      onChanged?.();
      onNotify(`อัปเดตข้อมูลครู "${data.displayName}" เรียบร้อยแล้ว`);
    } catch (cause) {
      onError(apiErrorMessage(cause, "แก้ไขข้อมูลครูไม่ได้", API_URL));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTeacher = async (teacher: SchoolTeacherRow) => {
    const ok = await feedback.confirm({
      title: `ลบบัญชีครู "${teacher.displayName}"`,
      description: `ยืนยันการลบบัญชีครู @${teacher.username} ออกจากโรงเรียน? การกระทำนี้ไม่สามารถย้อนกลับได้`,
      confirmLabel: "ยืนยันลบบัญชีครู",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    onError("");
    onNotify("");
    try {
      const res = await authFetch(`${API_URL}/school/teachers/${teacher.id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(data.message || "ลบบัญชีครูไม่สำเร็จ");
      await loadUsers();
      onChanged?.();
      onNotify(`ลบบัญชีครู "${teacher.displayName}" เรียบร้อยแล้ว`);
    } catch (cause) {
      onError(apiErrorMessage(cause, "ลบบัญชีครูไม่ได้", API_URL));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateStudent = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!studentName.trim()) return;
    const cleanCode = studentCode.trim();
    if (cleanCode && !/^\d{5}$/.test(cleanCode)) {
      onError("รหัสนักเรียน / PIN ต้องเป็นตัวเลขครบ 5 หลัก (หรือเว้นว่างไว้)");
      return;
    }
    setBusy(true);
    onError("");
    onNotify("");
    try {
      const res = await authFetch(`${API_URL}/school/students`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: studentName.trim(),
          studentCode: studentCode.trim(),
          gradeLevel: studentGrade,
          schoolName,
        }),
      });
      const data = await readJsonSafe<SchoolStudentRow & { message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "เพิ่มนักเรียนไม่สำเร็จ");
      setStudentName("");
      setStudentCode("");
      await loadUsers();
      onChanged?.();
      onNotify(`เพิ่มนักเรียน "${data.displayName}" เข้าโรงเรียนเรียบร้อยแล้ว`);
    } catch (cause) {
      onError(apiErrorMessage(cause, "เพิ่มนักเรียนไม่ได้", API_URL));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStudent = async (studentId: number) => {
    if (!editStudentName.trim()) return;
    const cleanCode = editStudentCode.trim();
    if (cleanCode && !/^\d{5}$/.test(cleanCode)) {
      onError("รหัสนักเรียน / PIN ต้องเป็นตัวเลขครบ 5 หลัก (หรือเว้นว่างไว้)");
      return;
    }
    setBusy(true);
    onError("");
    onNotify("");
    try {
      const res = await authFetch(`${API_URL}/school/students/${studentId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: editStudentName.trim(),
          studentCode: editStudentCode.trim(),
          gradeLevel: editStudentGrade,
        }),
      });
      const data = await readJsonSafe<SchoolStudentRow & { message?: string }>(res);
      if (!res.ok) throw new Error(data.message || "แก้ไขข้อมูลนักเรียนไม่สำเร็จ");
      setEditingStudentId(null);
      await loadUsers();
      onChanged?.();
      onNotify(`อัปเดตข้อมูลนักเรียน "${data.displayName}" เรียบร้อยแล้ว`);
    } catch (cause) {
      onError(apiErrorMessage(cause, "แก้ไขข้อมูลนักเรียนไม่ได้", API_URL));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteStudent = async (student: SchoolStudentRow) => {
    const ok = await feedback.confirm({
      title: `ลบบัญชีนักเรียน "${student.displayName}"`,
      description: "ยืนยันลบบัญชีนักเรียนและประวัติการเรียนทั้งหมดของนักเรียนคนนี้ออกจากระบบ?",
      confirmLabel: "ยืนยันลบนักเรียน",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    onError("");
    onNotify("");
    try {
      const res = await authFetch(`${API_URL}/school/students/${student.id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(data.message || "ลบบัญชีนักเรียนไม่สำเร็จ");
      await loadUsers();
      onChanged?.();
      onNotify(`ลบบัญชีนักเรียน "${student.displayName}" เรียบร้อยแล้ว`);
    } catch (cause) {
      onError(apiErrorMessage(cause, "ลบบัญชีนักเรียนไม่ได้", API_URL));
    } finally {
      setBusy(false);
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const filteredTeachers = teachers.filter((t) =>
    !q || t.displayName.toLowerCase().includes(q) || t.username.toLowerCase().includes(q),
  );
  const filteredStudents = students.filter((s) =>
    !q || s.displayName.toLowerCase().includes(q)
      || (s.studentCode || "").toLowerCase().includes(q)
      || (s.gradeLevel || "").toLowerCase().includes(q),
  );

  if (mode === "teachers") {
    return (
      <div className="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* ซ้าย: ฟอร์มเพิ่มครูใหม่ */}
        <section className="min-w-0 rounded-2xl border p-5">
          <div className="mb-4 flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
              <UserPlus className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">เพิ่มครูผู้สอนในโรงเรียน</h2>
              <p className="text-[11px] text-slate-500">ครูที่เพิ่มจะนำไปเลือกเป็นผู้สอนในรายวิชาได้ทันที</p>
            </div>
          </div>

          <form key="create-school-teacher-form" onSubmit={(e) => void handleCreateTeacher(e)} className="space-y-3">
            <label className="block text-xs font-semibold text-slate-700">
              ชื่อ-นามสกุลครู *
              <input
                required
                value={teacherName ?? ""}
                onChange={(e) => setTeacherName(e.target.value)}
                maxLength={120}
                placeholder="เช่น ครูสมศรี ใจดี"
                className="mt-1 w-full min-w-0 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-base font-normal outline-none focus:border-violet-500 sm:text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              ชื่อผู้ใช้เข้าสู่ระบบ (Username) *
              <input
                required
                value={teacherUsername ?? ""}
                onChange={(e) => setTeacherUsername(e.target.value)}
                maxLength={60}
                placeholder="เช่น teacher_somsri (อังกฤษ/ตัวเลข)"
                className="mt-1 w-full min-w-0 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-base font-normal outline-none focus:border-violet-500 sm:text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              รหัสผ่านเริ่มต้น *
              <input
                required
                type="password"
                value={teacherPassword ?? ""}
                onChange={(e) => setTeacherPassword(e.target.value)}
                minLength={4}
                maxLength={100}
                placeholder="อย่างน้อย 4 ตัวอักษร"
                className="mt-1 w-full min-w-0 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-base font-normal outline-none focus:border-violet-500 sm:text-sm"
              />
            </label>
            <button
              type="submit"
              disabled={busy || !teacherName.trim() || !teacherUsername.trim() || teacherPassword.length < 4}
              className="cosmo-user-bubble inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold text-white disabled:opacity-40"
            >
              <Plus className="h-4 w-4" /> {busy ? "กำลังบันทึก…" : "เพิ่มบัญชีครูผู้สอน"}
            </button>
          </form>
        </section>

        {/* ขวา: รายชื่อครูทั้งหมดในโรงเรียน */}
        <section className="min-w-0 rounded-2xl border p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
                <UserCheck className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">รายชื่อครูในโรงเรียน ({teachers.length} คน)</h2>
                <p className="text-[11px] text-slate-500">แก้ไขชื่อ รีเซ็ตรหัสผ่าน หรือลบบัญชีครู</p>
              </div>
            </div>
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={searchQuery ?? ""}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาชื่อครู หรือ username…"
                className="w-full min-w-0 rounded-xl border border-indigo-100 bg-indigo-50/40 py-2 pl-8 pr-3 text-base outline-none focus:border-violet-400 focus:bg-white sm:text-xs"
              />
            </div>
          </div>

          {loading ? (
            <p className="py-10 text-center text-xs text-slate-500">กำลังโหลดรายชื่อครู…</p>
          ) : filteredTeachers.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400">
              ไม่พบรายชื่อครูในโรงเรียน
            </p>
          ) : (
            <div className="space-y-2.5">
              {filteredTeachers.map((teacher) => {
                const isEditing = editingTeacherId === teacher.id;
                const isSelf = currentUserId === teacher.id;
                return (
                  <div key={teacher.id} className="rounded-2xl border border-indigo-100/90 bg-white p-3.5 shadow-xs">
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input
                            value={editTeacherName ?? ""}
                            onChange={(e) => setEditTeacherName(e.target.value)}
                            placeholder="ชื่อ-นามสกุลครู"
                            className="w-full min-w-0 rounded-xl border border-indigo-200 px-3 py-2 text-base outline-none focus:border-violet-500 sm:text-xs"
                          />
                          <div className="relative min-w-0">
                            <KeyRound className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                            <input
                              type="password"
                              value={editTeacherPassword ?? ""}
                              onChange={(e) => setEditTeacherPassword(e.target.value)}
                              placeholder="รหัสผ่านใหม่ (เว้นว่างถ้าไม่เปลี่ยน)"
                              className="w-full min-w-0 rounded-xl border border-indigo-200 py-2 pl-8 pr-3 text-base outline-none focus:border-violet-500 sm:text-xs"
                            />
                          </div>
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => { setEditingTeacherId(null); setEditTeacherPassword(""); }}
                            className="inline-flex min-h-8 items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-600"
                          >
                            <X className="h-3.5 w-3.5" /> ยกเลิก
                          </button>
                          <button
                            type="button"
                            disabled={busy || !editTeacherName.trim()}
                            onClick={() => void handleSaveTeacher(teacher.id)}
                            className="cosmo-user-bubble inline-flex min-h-8 items-center gap-1 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                          >
                            <Save className="h-3.5 w-3.5" /> บันทึก
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="max-w-full truncate text-sm font-bold text-slate-900">{teacher.displayName}</p>
                            <span className="max-w-full truncate rounded-full bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700">
                              @{teacher.username}
                            </span>
                            {isSelf && (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                บัญชีของคุณ
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            ดูแล {teacher.classroomCount} รายวิชา/ห้องเรียน
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTeacherId(teacher.id);
                              setEditTeacherName(teacher.displayName);
                              setEditTeacherPassword("");
                            }}
                            className="cosmo-action-chip inline-flex min-h-8 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold"
                          >
                            <Edit3 className="h-3.5 w-3.5" /> แก้ไข
                          </button>
                          <button
                            type="button"
                            disabled={busy || isSelf}
                            onClick={() => void handleDeleteTeacher(teacher)}
                            title={isSelf ? "ไม่สามารถลบบัญชีตัวเองได้" : `ลบครู ${teacher.displayName}`}
                            className="inline-flex min-h-8 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-35"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> ลบ
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  // โหมดจัดการนักเรียน
  return (
    <div className="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
      {/* ซ้าย: ฟอร์มเพิ่มนักเรียนใหม่ในโรงเรียน */}
      <section className="min-w-0 rounded-2xl border p-5">
        <div className="mb-4 flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
            <GraduationCap className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">เพิ่มนักเรียนในโรงเรียน</h2>
            <p className="text-[11px] text-slate-500">ไม่ต้องตั้งรหัสผ่าน สามารถใส่รหัสนักเรียน/PIN ได้</p>
          </div>
        </div>

        <form key="create-school-student-form" onSubmit={(e) => void handleCreateStudent(e)} className="space-y-3">
          <label className="block text-xs font-semibold text-slate-700">
            ชื่อ-นามสกุล หรือชื่อเล่นนักเรียน *
            <input
              required
              value={studentName ?? ""}
              onChange={(e) => setStudentName(e.target.value)}
              maxLength={120}
              placeholder="เช่น ด.ช.ธนกฤต ใจดี"
              className="mt-1 w-full min-w-0 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-base font-normal outline-none focus:border-violet-500 sm:text-sm"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block min-w-0 text-xs font-semibold text-slate-700">
              ระดับชั้น
              <select
                value={studentGrade ?? "ม.5"}
                onChange={(e) => setStudentGrade(e.target.value)}
                className="mt-1 w-full min-w-0 rounded-xl border border-indigo-200 bg-white px-2.5 py-2 text-base font-normal sm:text-sm"
              >
                {GRADES.map((g) => <option key={g}>{g}</option>)}
              </select>
            </label>
            <label className="block min-w-0 text-xs font-semibold text-slate-700">
              PIN 5 หลัก <span className="font-normal text-slate-400">(ไม่บังคับ)</span>
              <input
                inputMode="numeric"
                value={studentCode ?? ""}
                onChange={(e) => setStudentCode(e.target.value.replace(/\D/g, "").slice(0, 5))}
                maxLength={5}
                placeholder="เช่น 12345"
                className="mt-1 w-full min-w-0 rounded-xl border border-indigo-200 bg-white px-3 py-2 font-mono text-base font-normal outline-none focus:border-violet-500 sm:text-sm"
              />
            </label>
          </div>
          <p className="text-[10px] leading-4 text-slate-500">
            * หลังเพิ่มนักเรียนแล้ว ครูประจำวิชาสามารถเลือกเพิ่มนักเรียนเข้าห้องเรียนของแต่ละวิชาได้ทันที
          </p>
          <button
            type="submit"
            disabled={busy || !studentName.trim() || (studentCode.trim().length > 0 && !/^\d{5}$/.test(studentCode.trim()))}
            className="cosmo-user-bubble inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold text-white disabled:opacity-40"
          >
            <Plus className="h-4 w-4" /> {busy ? "กำลังบันทึก…" : "เพิ่มบัญชีนักเรียน"}
          </button>
        </form>
      </section>

      {/* ขวา: รายชื่อนักเรียนทั้งหมดในโรงเรียน */}
      <section className="min-w-0 rounded-2xl border p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <Users className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">รายชื่อนักเรียนในโรงเรียน ({students.length} คน)</h2>
              <p className="text-[11px] text-slate-500">แก้ไขชื่อ รหัสนักเรียน ระดับชั้น หรือลบนักเรียนออกจากระบบ</p>
            </div>
          </div>
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              value={searchQuery ?? ""}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาชื่อ รหัส หรือระดับชั้น…"
              className="w-full min-w-0 rounded-xl border border-indigo-100 bg-indigo-50/40 py-2 pl-8 pr-3 text-base outline-none focus:border-violet-400 focus:bg-white sm:text-xs"
            />
          </div>
        </div>

        {loading ? (
          <p className="py-10 text-center text-xs text-slate-500">กำลังโหลดรายชื่อนักเรียน…</p>
        ) : filteredStudents.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400">
            ไม่พบรายชื่อนักเรียนในโรงเรียน
          </p>
        ) : (
          <div className="max-h-[560px] space-y-2.5 overflow-y-auto pr-1">
            {filteredStudents.map((student) => {
              const isEditing = editingStudentId === student.id;
              return (
                <div key={student.id} className="rounded-2xl border border-indigo-100/90 bg-white p-3.5 shadow-xs">
                  {isEditing ? (
                    <div className="space-y-2.5">
                      <div className="grid gap-2 sm:grid-cols-3">
                        <input
                          value={editStudentName ?? ""}
                          onChange={(e) => setEditStudentName(e.target.value)}
                          placeholder="ชื่อ-นามสกุลนักเรียน"
                          className="w-full min-w-0 rounded-xl border border-indigo-200 px-3 py-2 text-base outline-none focus:border-violet-500 sm:text-xs"
                        />
                        <input
                          inputMode="numeric"
                          value={editStudentCode ?? ""}
                          onChange={(e) => setEditStudentCode(e.target.value.replace(/\D/g, "").slice(0, 5))}
                          maxLength={5}
                          placeholder="PIN ตัวเลข 5 หลัก (เว้นว่างได้)"
                          className="w-full min-w-0 rounded-xl border border-indigo-200 px-3 py-2 font-mono text-base outline-none focus:border-violet-500 sm:text-xs"
                        />
                        <select
                          value={editStudentGrade ?? "ม.5"}
                          onChange={(e) => setEditStudentGrade(e.target.value)}
                          className="w-full min-w-0 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-base sm:text-xs"
                        >
                          {GRADES.map((g) => <option key={g}>{g}</option>)}
                        </select>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingStudentId(null)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-600"
                        >
                          <X className="h-3.5 w-3.5" /> ยกเลิก
                        </button>
                        <button
                          type="button"
                          disabled={busy || !editStudentName.trim() || (editStudentCode.trim().length > 0 && !/^\d{5}$/.test(editStudentCode.trim()))}
                          onClick={() => void handleSaveStudent(student.id)}
                          className="cosmo-user-bubble inline-flex min-h-8 items-center gap-1 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                        >
                          <Save className="h-3.5 w-3.5" /> บันทึก
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="max-w-full truncate text-sm font-bold text-slate-900">{student.displayName}</p>
                          {student.studentCode && (
                            <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                              PIN #{student.studentCode}
                            </span>
                          )}
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                            {student.gradeLevel || "นักเรียน"}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          ลงทะเบียนเรียน {student.classroomCount} ห้องเรียน
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingStudentId(student.id);
                            setEditStudentName(student.displayName);
                            setEditStudentCode(student.studentCode || "");
                            setEditStudentGrade(student.gradeLevel || "ม.5");
                          }}
                          className="cosmo-action-chip inline-flex min-h-8 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold"
                        >
                          <Edit3 className="h-3.5 w-3.5" /> แก้ไข
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteStudent(student)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> ลบ
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
