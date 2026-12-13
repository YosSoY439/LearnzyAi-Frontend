"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import {
  BookOpen, Check, Clock3, Copy, Edit3, KeyRound, Loader2, Lock, LockOpen, Maximize2, Minimize2, Plus, QrCode, Save, Search, Trash2, UserCheck, UserMinus, UserPlus, Users, X,
} from "lucide-react";
import { API_URL, authFetch } from "@/lib/auth";
import { apiErrorMessage, readJsonSafe } from "@/lib/apiError";
import { GRADE_LEVELS } from "@/lib/constants";
import { useFeedback } from "@/components/FeedbackProvider";

const GRADES = GRADE_LEVELS;

interface RosterStudent {
  id: number;
  username: string;
  displayName: string;
  studentCode: string;
  gradeLevel: string;
  interests: string;
  avatarData?: string;
  passwordless: boolean;
  classroomIds: number[];
  roomNames?: string[];
}

interface PendingJoinRequest {
  id: number;
  classroomId: number;
  studentId: number;
  studentName: string;
  studentCode: string;
  gradeLevel: string;
  status: string;
  requestedAt: string;
}

interface RosterResponse {
  classroomId: number;
  enrolledStudents: RosterStudent[];
  availableStudents: RosterStudent[];
  pendingRequests?: PendingJoinRequest[];
}

interface ClassroomOption {
  id: number;
  subjectName: string;
  gradeLevel: string;
  roomName: string;
  schoolName?: string;
  teacherName?: string;
  joinCode?: string;
  locked?: boolean;
}

interface SchoolSnapshot {
  schoolName: string;
  subjectName: string;
  schoolSubjects: string;
  gradeLevel: string;
  roomName: string;
  customRules: string;
  personaTone: string;
  teacherName: string;
  teacherBio: string;
  teacherAvatarData: string;
  schoolScope: string;
  lessonScope: string;
  learningObjectives: string;
  curriculumReference: string;
  scaffoldingLevel?: number;
}

export function TeacherClassroomManager({
  classroomId,
  classrooms,
  school,
  defaultTeacherName,
  onSelectClassroom,
  onRefreshDashboard,
  onRosterChanged,
  onPendingCountChange,
  onNotify,
  onError,
}: {
  classroomId: number | null;
  classrooms: ClassroomOption[];
  school: SchoolSnapshot;
  defaultTeacherName: string;
  onSelectClassroom: (id: number) => void;
  onRefreshDashboard: (preferredId?: number) => Promise<void>;
  onRosterChanged?: () => void;
  onPendingCountChange?: (count: number) => void;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const feedback = useFeedback();
  const [enrolled, setEnrolled] = useState<RosterStudent[]>([]);
  const [available, setAvailable] = useState<RosterStudent[]>([]);
  const [pendingRequests, setPendingRequests] = useState<PendingJoinRequest[]>([]);
  const [availableQuery, setAvailableQuery] = useState("");
  const [gradeFilter, setGradeFilter] = useState<string>("ALL");
  const [roomFilter, setRoomFilter] = useState<string>("ALL");
  const [studentBusy, setStudentBusy] = useState(false);

  // Join Code & QR Modal (รองรับทั้ง QR เข้าสู่ระบบกลาง /login และ QR รหัสห้องเรียน)
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrLargeSize, setQrLargeSize] = useState(false);
  const [qrProjectorFullscreen, setQrProjectorFullscreen] = useState(false);
  const [qrModal, setQrModal] = useState<{
    kind: "login" | "room";
    code: string;
    url: string;
    dataUrl: string;
    title: string;
    subtitle: string;
  } | null>(null);

  // แก้ไข PIN 5 หลักของนักเรียนในห้องแบบ inline
  const [editingPinStudentId, setEditingPinStudentId] = useState<number | null>(null);
  const [editingPinValue, setEditingPinValue] = useState("");
  const [pinSavingId, setPinSavingId] = useState<number | null>(null);

  // สร้าง / แก้ไขห้องเรียน
  const [mode, setMode] = useState<"none" | "create" | "edit">("none");
  const [roomSubject, setRoomSubject] = useState("");
  const [roomGrade, setRoomGrade] = useState("ม.5");
  const [roomName, setRoomName] = useState("");
  const [roomTeacher, setRoomTeacher] = useState("");
  const [roomLessonScope, setRoomLessonScope] = useState("");
  const [roomObjectives, setRoomObjectives] = useState("");
  const [roomLocked, setRoomLocked] = useState(true);
  const [roomBusy, setRoomBusy] = useState(false);

  const activeClassroom = classrooms.find((c) => c.id === classroomId) || null;
  const activeJoinCode = activeClassroom?.joinCode || "";
  const isActiveRoomLocked = activeClassroom?.locked !== false;
  const rosterSeqRef = useRef(0);
  const rosterAbortRef = useRef<AbortController | null>(null);

  const applyRoster = useCallback((data: Partial<RosterResponse>) => {
    const pending = Array.isArray(data.pendingRequests) ? data.pendingRequests : [];
    setEnrolled(data.enrolledStudents || []);
    setAvailable(data.availableStudents || []);
    setPendingRequests(pending);
    onPendingCountChange?.(pending.length);
  }, [onPendingCountChange]);

  const loadRoster = useCallback(async (roomId: number | null) => {
    rosterAbortRef.current?.abort();
    const seq = ++rosterSeqRef.current;
    if (!roomId) {
      applyRoster({ enrolledStudents: [], availableStudents: [], pendingRequests: [] });
      return;
    }
    const controller = new AbortController();
    rosterAbortRef.current = controller;
    try {
      const res = await authFetch(`${API_URL}/teacher/classrooms/${roomId}/students`, { signal: controller.signal });
      if (!res.ok || seq !== rosterSeqRef.current) return;
      const data = await readJsonSafe<RosterResponse>(res);
      if (seq !== rosterSeqRef.current) return;
      applyRoster(data);
    } catch {
      // ignore aborted or background roster load errors
    }
  }, [applyRoster]);

  useEffect(() => {
    void Promise.resolve().then(() => {
      setMode("none");
      setQrModal(null);
      setQrLargeSize(false);
      setQrProjectorFullscreen(false);
      setEditingPinStudentId(null);
      setEditingPinValue("");
      void loadRoster(classroomId);
    });
    if (!classroomId) return;
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void loadRoster(classroomId);
    }, 25_000);
    const onVis = () => {
      if (!document.hidden) void loadRoster(classroomId);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
      rosterAbortRef.current?.abort();
    };
  }, [classroomId, loadRoster]);

  useEffect(() => {
    if (!qrModal) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (qrProjectorFullscreen) {
        setQrProjectorFullscreen(false);
      } else {
        setQrModal(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [qrModal, qrProjectorFullscreen]);

  const buildLoginUrl = () => {
    if (typeof window === "undefined") return "/login";
    return `${window.location.origin}/login`;
  };

  const buildJoinUrl = (code: string) => {
    if (typeof window === "undefined") return `/?code=${encodeURIComponent(code)}`;
    return `${window.location.origin}/?code=${encodeURIComponent(code)}`;
  };

  const handleCopyUrl = async (url: string, successMessage: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      onNotify(successMessage);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      onNotify(url);
    }
  };

  const handleCopyJoinLink = async () => {
    if (!activeJoinCode) return;
    const url = buildJoinUrl(activeJoinCode);
    await handleCopyUrl(url, `คัดลอกลิงก์รหัสห้องเรียน (${activeJoinCode}) แล้ว`);
  };

  const handleOpenLoginQrModal = async () => {
    const url = buildLoginUrl();
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        width: 560,
        margin: 2,
        color: { dark: "#0f172a", light: "#ffffff" },
      });
      setQrLargeSize(false);
      setQrProjectorFullscreen(false);
      setQrModal({
        kind: "login",
        code: "",
        url,
        dataUrl,
        title: "สแกน QR เพื่อเข้าสู่ระบบ Learnzy",
        subtitle: "นักเรียนสแกนด้วยกล้องมือถือ → ป้อน PIN (ถ้า PIN ใหม่กรอกชื่อและระดับชั้น) → เลือกเข้าห้องเรียนได้เอง",
      });
    } catch (cause) {
      onError(apiErrorMessage(cause, "สร้าง QR Code เข้าสู่ระบบไม่สำเร็จ", API_URL));
    }
  };

  const handleOpenQrModal = async () => {
    if (!activeJoinCode) return;
    const url = buildJoinUrl(activeJoinCode);
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        width: 560,
        margin: 2,
        color: { dark: "#0f172a", light: "#ffffff" },
      });
      setQrLargeSize(false);
      setQrProjectorFullscreen(false);
      setQrModal({
        kind: "room",
        code: activeJoinCode,
        url,
        dataUrl,
        title: `${activeClassroom?.subjectName || school.subjectName} · ${activeClassroom?.gradeLevel || school.gradeLevel} ${activeClassroom?.roomName || school.roomName || ""}`.trim(),
        subtitle: "นักเรียนสแกนด้วยกล้องมือถือหรือในเว็บ → กรอก PIN → เพิ่มสิทธิ์และเข้าสู่หน้าแชตห้องเรียนนี้ทันที",
      });
    } catch (cause) {
      onError(apiErrorMessage(cause, "สร้าง QR Code ไม่สำเร็จ", API_URL));
    }
  };

  const openCreateRoom = () => {
    setRoomSubject("");
    setRoomGrade("ม.5");
    setRoomName("");
    setRoomTeacher(defaultTeacherName || "ครูประจำวิชา");
    setRoomLessonScope("");
    setRoomObjectives("");
    setRoomLocked(true);
    setMode("create");
  };

  const handleToggleClassroomLock = async () => {
    if (!classroomId || roomBusy) return;
    const nextLocked = !isActiveRoomLocked;
    setRoomBusy(true);
    onError("");
    try {
      const res = await authFetch(`${API_URL}/teacher/classrooms/${classroomId}/lock`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locked: nextLocked }),
      });
      const data = await readJsonSafe<{ locked?: boolean; message?: string }>(res);
      if (!res.ok) throw new Error(data.message || "เปลี่ยนสถานะล็อกห้องเรียนไม่สำเร็จ");
      await onRefreshDashboard(classroomId);
      onNotify(
        nextLocked
          ? "ล็อกห้องเรียนแล้ว — นักเรียนใหม่ต้องรอครูอนุมัติก่อนเข้าห้อง"
          : "ปลดล็อกห้องเรียนแล้ว — ใครก็ได้ที่มีบัญชีสามารถเข้าเรียนได้ทันทีโดยไม่ต้องรออนุมัติ",
      );
    } catch (cause) {
      onError(apiErrorMessage(cause, "เปลี่ยนสถานะล็อกห้องเรียนไม่ได้", API_URL));
    } finally {
      setRoomBusy(false);
    }
  };

  const openEditRoom = () => {
    setRoomSubject(school.subjectName || "");
    setRoomGrade(school.gradeLevel || "ม.5");
    setRoomName(school.roomName || "");
    setRoomTeacher(school.teacherName || defaultTeacherName || "ครูประจำวิชา");
    setRoomLessonScope(school.lessonScope || "");
    setRoomObjectives(school.learningObjectives || "");
    setMode("edit");
  };

  const handleSaveClassroom = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!roomSubject.trim()) return;
    setRoomBusy(true);
    onError("");
    onNotify("");
    try {
      if (mode === "create") {
        const res = await authFetch(`${API_URL}/teacher/classrooms`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            schoolName: school.schoolName || "โรงเรียนสาธิต LearnZy",
            subjectName: roomSubject.trim(),
            gradeLevel: roomGrade,
            roomName: roomName.trim(),
            teacherName: roomTeacher.trim() || defaultTeacherName || "ครูประจำวิชา",
            lessonScope: roomLessonScope.trim(),
            learningObjectives: roomObjectives.trim(),
            personaTone: "เป็นกันเอง ชวนคิด และให้กำลังใจ",
            scaffoldingLevel: 2,
            locked: roomLocked,
          }),
        });
        const created = await readJsonSafe<ClassroomOption & { message?: string }>(res);
        if (!res.ok) throw new Error(created.message || "สร้างห้องเรียนไม่สำเร็จ");
        setMode("none");
        await onRefreshDashboard(created.id);
        onNotify(`สร้างห้องเรียน "${created.subjectName} ${created.gradeLevel} ${created.roomName || ""}" (รหัสห้อง ${created.joinCode || "-"}) เรียบร้อยแล้ว`);
      } else if (mode === "edit" && classroomId) {
        const res = await authFetch(`${API_URL}/teacher/school?classroomId=${classroomId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...school,
            subjectName: roomSubject.trim(),
            gradeLevel: roomGrade,
            roomName: roomName.trim(),
            teacherName: roomTeacher.trim() || defaultTeacherName || "ครูประจำวิชา",
            lessonScope: roomLessonScope.trim(),
            learningObjectives: roomObjectives.trim(),
          }),
        });
        const updated = await readJsonSafe<{ message?: string }>(res);
        if (!res.ok) throw new Error(updated.message || "แก้ไขห้องเรียนไม่สำเร็จ");
        setMode("none");
        await onRefreshDashboard(classroomId);
        onNotify("บันทึกการแก้ไขห้องเรียนแล้ว");
      }
    } catch (cause) {
      onError(apiErrorMessage(cause, "จัดการห้องเรียนไม่ได้", API_URL));
    } finally {
      setRoomBusy(false);
    }
  };

  const handleDeleteClassroom = async () => {
    if (!classroomId) return;
    const current = classrooms.find((c) => c.id === classroomId);
    const roomLabel = `${current?.subjectName || ""} ${current?.gradeLevel || ""} ${current?.roomName || ""}`.trim();
    const ok = await feedback.confirm({
      title: `ลบห้องเรียน "${roomLabel}"`,
      description: "ยืนยันการลบห้องเรียนนี้พร้อมรายชื่อและเอกสารภายในห้อง? การกระทำนี้ไม่สามารถย้อนกลับได้",
      confirmLabel: "ยืนยันลบห้องเรียน",
      tone: "danger",
    });
    if (!ok) {
      return;
    }
    setRoomBusy(true);
    onError("");
    try {
      const res = await authFetch(`${API_URL}/teacher/classrooms/${classroomId}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.message || data.error || "ลบห้องเรียนไม่สำเร็จ");
      setMode("none");
      await onRefreshDashboard();
      onNotify("ลบห้องเรียนเรียบร้อยแล้ว");
    } catch (cause) {
      onError(apiErrorMessage(cause, "ลบห้องเรียนไม่ได้", API_URL));
    } finally {
      setRoomBusy(false);
    }
  };

  const handleEnrollExistingStudent = async (student: RosterStudent) => {
    if (!classroomId) return;
    setStudentBusy(true);
    const seq = ++rosterSeqRef.current;
    try {
      const res = await authFetch(`${API_URL}/teacher/classrooms/${classroomId}/students`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId: student.id }),
      });
      const data = await readJsonSafe<RosterResponse & { message?: string }>(res);
      if (!res.ok) throw new Error(data.message || "เพิ่มนักเรียนเข้าห้องไม่สำเร็จ");
      if (seq === rosterSeqRef.current) applyRoster(data);
      onRosterChanged?.();
      onNotify(`เพิ่ม "${student.displayName}" เข้าห้องเรียนนี้แล้ว`);
    } catch (cause) {
      onError(apiErrorMessage(cause, "เพิ่มนักเรียนไม่ได้", API_URL));
    } finally {
      setStudentBusy(false);
    }
  };

  const handleApproveJoinRequest = async (req: PendingJoinRequest) => {
    if (!classroomId) return;
    setStudentBusy(true);
    const seq = ++rosterSeqRef.current;
    try {
      const res = await authFetch(`${API_URL}/teacher/classrooms/${classroomId}/join-requests/${req.id}/approve`, {
        method: "POST",
      });
      const data = await readJsonSafe<RosterResponse & { message?: string }>(res);
      if (!res.ok) throw new Error(data.message || "อนุมัติคำขอไม่สำเร็จ");
      if (seq === rosterSeqRef.current) applyRoster(data);
      onRosterChanged?.();
      onNotify(`อนุมัติ "${req.studentName}" เข้าห้องเรียนนี้เรียบร้อยแล้ว`);
    } catch (cause) {
      onError(apiErrorMessage(cause, "อนุมัติคำขอไม่ได้", API_URL));
    } finally {
      setStudentBusy(false);
    }
  };

  const handleApproveAllJoinRequests = async () => {
    if (!classroomId || pendingRequests.length === 0) return;
    const count = pendingRequests.length;
    if (count > 1) {
      const ok = await feedback.confirm({
        title: `อนุมัติคำขอเข้าห้องทั้งหมด ${count} คน`,
        description: "นักเรียนที่ส่งคำขอเข้าห้องเรียนนี้ทุกคนจะได้รับการอนุมัติเข้าห้องทันที",
        confirmLabel: `อนุมัติทั้งหมด (${count} คน)`,
      });
      if (!ok) return;
    }
    setStudentBusy(true);
    const seq = ++rosterSeqRef.current;
    try {
      const res = await authFetch(`${API_URL}/teacher/classrooms/${classroomId}/join-requests/approve-all`, {
        method: "POST",
      });
      const data = await readJsonSafe<RosterResponse & { message?: string }>(res);
      if (!res.ok) throw new Error(data.message || "อนุมัติคำขอทั้งหมดไม่สำเร็จ");
      if (seq === rosterSeqRef.current) applyRoster(data);
      onRosterChanged?.();
      onNotify(`อนุมัติคำขอเข้าห้องเรียนทั้งหมด ${count} คนเรียบร้อยแล้ว`);
    } catch (cause) {
      onError(apiErrorMessage(cause, "อนุมัติคำขอทั้งหมดไม่ได้", API_URL));
    } finally {
      setStudentBusy(false);
    }
  };

  const handleBatchEnrollFiltered = async (studentsToAdd: RosterStudent[], scopeLabel: string) => {
    if (!classroomId || studentsToAdd.length === 0) return;
    const count = studentsToAdd.length;
    if (count > 1) {
      const ok = await feedback.confirm({
        title: `เพิ่มนักเรียนทั้งหมด ${count} คนเข้าห้องนี้`,
        description: `ยืนยันเพิ่มรายชื่อนักเรียนกลุ่ม "${scopeLabel}" จำนวน ${count} คน เข้าห้องเรียนนี้พร้อมกัน?`,
        confirmLabel: `เพิ่มทั้งหมด (${count} คน)`,
      });
      if (!ok) return;
    }
    setStudentBusy(true);
    const seq = ++rosterSeqRef.current;
    try {
      const allIds = studentsToAdd.map((s) => s.id);
      let latestRoster: Partial<RosterResponse> | null = null;
      // แบ่งส่งทีละไม่เกิน 500 คนตามเพดาน API เพื่อให้โรงเรียนขนาดใหญ่กดเพิ่มทั้งหมดได้ไม่ติด 400
      for (let i = 0; i < allIds.length; i += 500) {
        const chunk = allIds.slice(i, i + 500);
        const res = await authFetch(`${API_URL}/teacher/classrooms/${classroomId}/students/batch`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ studentIds: chunk }),
        });
        const data = await readJsonSafe<RosterResponse & { message?: string }>(res);
        if (!res.ok) throw new Error(data.message || "เพิ่มนักเรียนทั้งหมดไม่สำเร็จ");
        latestRoster = data;
      }
      if (latestRoster && seq === rosterSeqRef.current) applyRoster(latestRoster);
      onRosterChanged?.();
      onNotify(`เพิ่มนักเรียน ${count} คน (${scopeLabel}) เข้าห้องเรียนนี้เรียบร้อยแล้ว`);
    } catch (cause) {
      onError(apiErrorMessage(cause, "เพิ่มนักเรียนทั้งหมดไม่ได้", API_URL));
    } finally {
      setStudentBusy(false);
    }
  };

  const handleRejectJoinRequest = async (req: PendingJoinRequest) => {
    if (!classroomId) return;
    setStudentBusy(true);
    const seq = ++rosterSeqRef.current;
    try {
      const res = await authFetch(`${API_URL}/teacher/classrooms/${classroomId}/join-requests/${req.id}/reject`, {
        method: "POST",
      });
      const data = await readJsonSafe<RosterResponse & { message?: string }>(res);
      if (!res.ok) throw new Error(data.message || "ปฏิเสธคำขอไม่สำเร็จ");
      if (seq === rosterSeqRef.current) applyRoster(data);
      onNotify(`ปฏิเสธคำขอของ "${req.studentName}" แล้ว`);
    } catch (cause) {
      onError(apiErrorMessage(cause, "ปฏิเสธคำขอไม่ได้", API_URL));
    } finally {
      setStudentBusy(false);
    }
  };

  const handleRemoveFromRoom = async (student: RosterStudent) => {
    if (!classroomId) return;
    setStudentBusy(true);
    const seq = ++rosterSeqRef.current;
    try {
      const res = await authFetch(`${API_URL}/teacher/classrooms/${classroomId}/students/${student.id}`, {
        method: "DELETE",
      });
      const data = await readJsonSafe<RosterResponse & { message?: string }>(res);
      if (!res.ok) throw new Error(data.message || "นำนักเรียนออกไม่สำเร็จ");
      if (seq === rosterSeqRef.current) applyRoster(data);
      onRosterChanged?.();
      onNotify(`นำ "${student.displayName}" ออกจากห้องเรียนนี้แล้ว`);
    } catch (cause) {
      onError(apiErrorMessage(cause, "นำนักเรียนออกไม่ได้", API_URL));
    } finally {
      setStudentBusy(false);
    }
  };

  const handleSaveStudentPin = async (student: RosterStudent) => {
    if (!classroomId || pinSavingId !== null) return;
    const nextPin = editingPinValue.trim();
    if (!/^\d{5}$/.test(nextPin)) {
      onError("PIN นักเรียนต้องเป็นตัวเลข 5 หลัก (เช่น 12345)");
      return;
    }
    setPinSavingId(student.id);
    onError("");
    try {
      const res = await authFetch(`${API_URL}/teacher/classrooms/${classroomId}/students/${student.id}/pin`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentCode: nextPin }),
      });
      const data = await readJsonSafe<Partial<RosterStudent> & { studentCode?: string; message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "เปลี่ยน PIN นักเรียนไม่สำเร็จ");
      const savedCode = data.studentCode || nextPin;
      setEnrolled((prev) => prev.map((s) => (s.id === student.id ? { ...s, studentCode: savedCode } : s)));
      setEditingPinStudentId(null);
      setEditingPinValue("");
      onNotify(`เปลี่ยน PIN ของ "${student.displayName}" เป็น #${savedCode} เรียบร้อยแล้ว`);
    } catch (cause) {
      onError(apiErrorMessage(cause, "เปลี่ยน PIN นักเรียนไม่ได้", API_URL));
    } finally {
      setPinSavingId(null);
    }
  };

  const roomNameByClassroomId = new Map(
    classrooms
      .filter((c) => c.roomName?.trim())
      .map((c) => [c.id, c.roomName.trim()]),
  );

  const getStudentRoomNames = (student: RosterStudent): string[] => {
    if (Array.isArray(student.roomNames) && student.roomNames.length > 0) {
      return student.roomNames;
    }
    const fallback = (student.classroomIds || [])
      .map((id) => roomNameByClassroomId.get(id))
      .filter((name): name is string => Boolean(name));
    return Array.from(new Set(fallback));
  };

  const gradeCounts = new Map<string, number>();
  for (const student of available) {
    const g = (student.gradeLevel || "").trim();
    if (g) gradeCounts.set(g, (gradeCounts.get(g) || 0) + 1);
  }
  const availableGrades = Array.from(gradeCounts.entries()).sort((a, b) => {
    const idxA = GRADES.indexOf(a[0] as (typeof GRADES)[number]);
    const idxB = GRADES.indexOf(b[0] as (typeof GRADES)[number]);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a[0].localeCompare(b[0], "th");
  });
  const effectiveGradeFilter = gradeFilter !== "ALL" && !gradeCounts.has(gradeFilter) ? "ALL" : gradeFilter;

  const availableAfterGrade = effectiveGradeFilter === "ALL"
    ? available
    : available.filter((s) => (s.gradeLevel || "").trim() === effectiveGradeFilter);

  const roomCounts = new Map<string, number>();
  let unassignedRoomCount = 0;
  for (const student of availableAfterGrade) {
    const rooms = getStudentRoomNames(student);
    if (rooms.length === 0) {
      unassignedRoomCount += 1;
    } else {
      for (const r of rooms) {
        roomCounts.set(r, (roomCounts.get(r) || 0) + 1);
      }
    }
  }
  const availableRooms = Array.from(roomCounts.entries()).sort((a, b) => a[0].localeCompare(b[0], "th"));
  const effectiveRoomFilter =
    roomFilter === "ALL"
      ? "ALL"
      : roomFilter === "UNASSIGNED"
        ? (unassignedRoomCount > 0 ? "UNASSIGNED" : "ALL")
        : roomCounts.has(roomFilter)
          ? roomFilter
          : "ALL";

  const filteredAvailable = availableAfterGrade.filter((student) => {
    if (effectiveRoomFilter === "UNASSIGNED") {
      if (getStudentRoomNames(student).length > 0) return false;
    } else if (effectiveRoomFilter !== "ALL") {
      if (!getStudentRoomNames(student).includes(effectiveRoomFilter)) return false;
    }
    const q = availableQuery.trim().toLowerCase();
    if (!q) return true;
    const rooms = getStudentRoomNames(student).join(" ").toLowerCase();
    return student.displayName.toLowerCase().includes(q)
      || (student.studentCode || "").toLowerCase().includes(q)
      || (student.gradeLevel || "").toLowerCase().includes(q)
      || rooms.includes(q);
  });

  const addAllScopeLabel = (() => {
    const parts: string[] = [];
    if (effectiveGradeFilter !== "ALL") parts.push(effectiveGradeFilter);
    if (effectiveRoomFilter === "UNASSIGNED") parts.push("ยังไม่อยู่ห้องใด");
    else if (effectiveRoomFilter !== "ALL") parts.push(`ห้อง ${effectiveRoomFilter}`);
    if (availableQuery.trim()) parts.push(`ค้นหา "${availableQuery.trim()}"`);
    return parts.length > 0 ? parts.join(" · ") : "รายชื่อทั้งหมด";
  })();

  return (
    <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-bold text-slate-900">จัดการห้องเรียน & นักเรียนในห้องนี้</h2>
            <p className="text-xs text-slate-500">สร้าง/แก้ไข/ลบห้องเรียน แจกรหัสเข้าห้องหรือ QR Code และเลือกนักเรียนจากรายชื่อโรงเรียนเข้าห้องเรียน</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleOpenLoginQrModal()}
            className="inline-flex items-center gap-1.5 rounded-full border border-teal-300 bg-teal-50 px-3.5 py-2 text-xs font-bold text-teal-800 transition hover:bg-teal-100"
          >
            <QrCode className="h-3.5 w-3.5" /> QR เข้าสู่ระบบ
          </button>
          <button
            type="button"
            onClick={openCreateRoom}
            className="cosmo-user-bubble inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" /> สร้างห้องเรียนใหม่
          </button>
          {classroomId && (
            <>
              <button
                type="button"
                onClick={openEditRoom}
                className="cosmo-action-chip inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold"
              >
                <Edit3 className="h-3.5 w-3.5" /> แก้ไขห้องนี้
              </button>
              <button
                type="button"
                disabled={roomBusy}
                onClick={() => void handleDeleteClassroom()}
                className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" /> ลบห้องนี้
              </button>
            </>
          )}
        </div>
      </div>

      {/* แถบเลือกห้องเรียนแบบ Pill */}
      {classrooms.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {classrooms.map((room) => (
            <button
              key={room.id}
              type="button"
              onClick={() => {
                setMode("none");
                setQrModal(null);
                onSelectClassroom(room.id);
              }}
              className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${room.id === classroomId
                ? "cosmo-user-bubble text-white"
                : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                }`}
            >
              {room.locked === false ? (
                <LockOpen className="h-3 w-3 opacity-80" />
              ) : (
                <Lock className="h-3 w-3 opacity-70" />
              )}
              {room.subjectName} · {room.gradeLevel} {room.roomName}
            </button>
          ))}
        </div>
      )}

      {/* แถบรหัสเข้าห้องเรียน 6 หลัก + ล็อก/ปลดล็อกห้อง + คัดลอกลิงก์ & QR Code */}
      {classroomId && activeJoinCode && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-semibold text-slate-800">รหัสเข้าห้องเรียน:</span>
            <span className="rounded-xl bg-white px-3 py-1 font-mono text-sm font-extrabold tracking-[0.2em] text-blue-700 shadow-xs ring-1 ring-blue-200">
              {activeJoinCode}
            </span>
            <span className="text-[11px] text-slate-500">
              {isActiveRoomLocked
                ? "ห้องล็อกอยู่ — นักเรียนที่สแกนหรือกรอกรหัสจะต้องรอครูอนุมัติก่อนเข้าห้อง"
                : "ห้องเปิดอิสระ — ใครก็ได้ที่มีบัญชีสามารถเข้าเรียนได้ทันทีโดยไม่ต้องรออนุมัติ"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={roomBusy}
              onClick={() => void handleToggleClassroomLock()}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition disabled:opacity-40 ${isActiveRoomLocked
                ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                : "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                }`}
              title={isActiveRoomLocked ? "คลิกเพื่อปลดล็อกให้เข้าเรียนได้ทันที" : "คลิกเพื่อล็อกห้องให้ต้องรอครูอนุมัติ"}
            >
              {isActiveRoomLocked ? (
                <><Lock className="h-3.5 w-3.5" /> ล็อกห้อง (ต้องอนุมัติ)</>
              ) : (
                <><LockOpen className="h-3.5 w-3.5" /> เปิดอิสระ (เข้าได้ทันที)</>
              )}
            </button>
            <button
              type="button"
              onClick={() => void handleCopyJoinLink()}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-blue-50 hover:text-blue-700"
            >
              {copiedLink ? <Check className="h-3.5 w-3.5 text-teal-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedLink ? "คัดลอกแล้ว" : "คัดลอกลิงก์"}
            </button>
            <button
              type="button"
              onClick={() => void handleOpenQrModal()}
              className="cosmo-user-bubble inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white"
            >
              <QrCode className="h-3.5 w-3.5" /> QR รหัสห้องนี้
            </button>
          </div>
        </div>
      )}

      {/* ฟอร์มสร้าง / แก้ไขห้องเรียน */}
      {mode !== "none" && (
        <form onSubmit={(e) => void handleSaveClassroom(e)} className="mb-5 rounded-2xl border border-blue-200 bg-blue-50/50 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900">
              {mode === "create" ? "สร้างห้องเรียนใหม่" : `แก้ไขห้องเรียน: ${school.subjectName}`}
            </h3>
            <button type="button" onClick={() => setMode("none")} className="rounded-lg p-1 text-slate-500 hover:bg-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input required value={roomSubject} onChange={(e) => setRoomSubject(e.target.value)} placeholder="ชื่อวิชา เช่น คณิตศาสตร์" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-base outline-none focus:border-blue-500 sm:text-xs" />
            <select value={roomGrade} onChange={(e) => setRoomGrade(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-base sm:text-xs">
              {GRADES.map((g) => <option key={g}>{g}</option>)}
            </select>
            <input value={roomName} onChange={(e) => setRoomName(e.target.value)} placeholder="ห้องเรียน เช่น ม.5/1" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-base outline-none focus:border-blue-500 sm:text-xs" />
            <input value={roomTeacher} onChange={(e) => setRoomTeacher(e.target.value)} placeholder="ครูประจำวิชา" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-base outline-none focus:border-blue-500 sm:text-xs" />
            <input value={roomLessonScope} onChange={(e) => setRoomLessonScope(e.target.value)} placeholder="ขอบเขตบทเรียนที่ให้พี่ LZ โฟกัส เช่น ตรีโกณมิติ, เลขยกกำลัง" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-base outline-none focus:border-blue-500 sm:col-span-2 sm:text-xs" />
            <input value={roomObjectives} onChange={(e) => setRoomObjectives(e.target.value)} placeholder="จุดประสงค์การเรียนรู้" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-base outline-none focus:border-blue-500 sm:col-span-2 sm:text-xs" />
            {mode === "create" && (
              <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 sm:col-span-2 lg:col-span-4">
                <input
                  type="checkbox"
                  checked={!roomLocked}
                  onChange={(e) => setRoomLocked(!e.target.checked)}
                  className="h-4 w-4 accent-emerald-600"
                />
                <span>เปิดห้องอิสระ (ใครก็ได้ที่มีบัญชีสามารถเข้าเรียนในห้องนี้ได้ทันทีโดยไม่ต้องรอครูอนุมัติ)</span>
              </label>
            )}
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={() => setMode("none")} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs text-slate-600">ยกเลิก</button>
            <button type="submit" disabled={roomBusy} className="cosmo-user-bubble inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
              <Save className="h-3.5 w-3.5" /> {roomBusy ? "กำลังบันทึก…" : mode === "create" ? "สร้างห้องเรียน" : "บันทึกการแก้ไข"}
            </button>
          </div>
        </form>
      )}

      {/* ส่วนคำขอเข้าห้องเรียนที่รออนุมัติจากนักเรียน */}
      {classroomId && pendingRequests.length > 0 && (
        <div className="mb-4 rounded-2xl border-2 border-amber-300 bg-amber-50/80 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex items-center gap-2 text-xs font-extrabold text-amber-950">
                <Clock3 className="h-4 w-4 text-amber-600" />
                คำขอเข้าห้องเรียนที่รออนุมัติ ({pendingRequests.length} คน)
              </p>
              <span className="rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
                รหัสห้อง {activeJoinCode}
              </span>
            </div>
            <button
              type="button"
              disabled={studentBusy}
              onClick={() => void handleApproveAllJoinRequests()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-40"
            >
              <UserCheck className="h-3.5 w-3.5" />
              อนุมัติทั้งหมด ({pendingRequests.length} คน)
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {pendingRequests.map((req) => (
              <div key={req.id} className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2.5 shadow-xs">
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-slate-900">
                    {req.studentName}
                    {req.studentCode && (
                      <span className="ml-1.5 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                        PIN #{req.studentCode}
                      </span>
                    )}
                  </p>
                  <p className="truncate text-[10px] text-slate-500">
                    {req.gradeLevel || "นักเรียน"} · รออนุมัติเข้าห้อง
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={studentBusy}
                    onClick={() => void handleApproveJoinRequest(req)}
                    className="inline-flex items-center gap-1 rounded-xl bg-teal-600 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-40"
                  >
                    <UserCheck className="h-3.5 w-3.5" /> อนุมัติ
                  </button>
                  <button
                    type="button"
                    disabled={studentBusy}
                    onClick={() => void handleRejectJoinRequest(req)}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-40"
                  >
                    <X className="h-3.5 w-3.5" /> ปฏิเสธ
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ส่วนจัดการนักเรียนในห้องเรียนนี้ (เลือกจากบัญชีนักเรียนที่ Admin เพิ่มไว้ในระบบ) */}
      {classroomId && (
        <div className="grid gap-4 border-t border-slate-200 pt-4 xl:grid-cols-2">
          {/* ซ้าย: เลือกนักเรียนที่มีในระบบโรงเรียนเพิ่มเข้าห้องนี้ */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <UserPlus className="h-4 w-4 text-blue-600" /> เพิ่มนักเรียนเข้าห้องนี้ ({available.length} คนพร้อมเพิ่ม)
              </p>
              {filteredAvailable.length > 0 && (
                <button
                  type="button"
                  disabled={studentBusy}
                  onClick={() => void handleBatchEnrollFiltered(filteredAvailable, addAllScopeLabel)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-40"
                  title={`เพิ่มนักเรียนทั้งหมดในกลุ่ม: ${addAllScopeLabel}`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  เพิ่มทั้งหมด ({filteredAvailable.length} คน)
                </button>
              )}
            </div>
            <p className="mb-2.5 text-[11px] text-slate-500">
              กรองตามระดับชั้นหรือห้องเดิม แล้วกดเพิ่มทั้งหมดทีเดียว หรือกดเพิ่มทีละคนได้เลย
            </p>
            <div className="mb-2 grid grid-cols-2 gap-2">
              <select
                value={effectiveGradeFilter}
                onChange={(e) => {
                  setGradeFilter(e.target.value);
                  setRoomFilter("ALL");
                }}
                aria-label="กรองตามระดับชั้น"
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-base font-medium text-slate-700 outline-none focus:border-blue-500 sm:text-xs"
              >
                <option value="ALL">ทุกระดับชั้น ({available.length})</option>
                {availableGrades.map(([grade, count]) => (
                  <option key={grade} value={grade}>
                    {grade} ({count} คน)
                  </option>
                ))}
              </select>
              <select
                value={effectiveRoomFilter}
                onChange={(e) => setRoomFilter(e.target.value)}
                aria-label="กรองตามห้อง"
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-base font-medium text-slate-700 outline-none focus:border-blue-500 sm:text-xs"
              >
                <option value="ALL">ทุกห้อง ({availableAfterGrade.length})</option>
                {availableRooms.map(([room, count]) => (
                  <option key={room} value={room}>
                    ห้อง {room} ({count} คน)
                  </option>
                ))}
                {unassignedRoomCount > 0 && (
                  <option value="UNASSIGNED">ยังไม่อยู่ห้องใด ({unassignedRoomCount} คน)</option>
                )}
              </select>
            </div>
            <div className="relative mb-2.5">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={availableQuery}
                onChange={(e) => setAvailableQuery(e.target.value)}
                placeholder="ค้นหาชื่อ รหัสนักเรียน ห้อง หรือระดับชั้น…"
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-base outline-none focus:border-blue-500 sm:text-xs"
              />
            </div>
            {filteredAvailable.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-white px-3 py-6 text-center text-xs text-slate-400">
                {available.length === 0
                  ? "นักเรียนในระบบทั้งหมดอยู่ในห้องนี้แล้ว หรือยังไม่มีรายชื่อนักเรียนที่ผู้ดูแลโรงเรียนเพิ่มไว้"
                  : "ไม่พบนักเรียนตามคำค้นหา"}
              </p>
            ) : (
              <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {filteredAvailable.map((student) => (
                  <div key={student.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-100 text-xs font-bold text-slate-600">
                        {student.avatarData ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={student.avatarData} alt={student.displayName} className="h-full w-full object-cover" />
                        ) : (
                          student.displayName.trim().slice(0, 1) || "น"
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-800">
                          {student.displayName}
                          {student.studentCode && (
                            <span className="ml-1.5 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                              PIN #{student.studentCode}
                            </span>
                          )}
                        </p>
                        <p className="truncate text-[10px] text-slate-500">
                          {student.gradeLevel}
                          {getStudentRoomNames(student).length > 0 && (
                            <span className="ml-1.5 text-indigo-600">
                              · ห้อง {getStudentRoomNames(student).join(", ")}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={studentBusy}
                      onClick={() => void handleEnrollExistingStudent(student)}
                      className="cosmo-action-chip shrink-0 rounded-xl px-3 py-1.5 text-[11px] font-semibold disabled:opacity-40"
                    >
                      + เพิ่มเข้าห้อง
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ขวา: รายชื่อนักเรียนที่อยู่ในห้องนี้ */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
            <div className="mb-2.5 flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Users className="h-4 w-4 text-teal-600" /> รายชื่อนักเรียนในห้องนี้ ({enrolled.length} คน)
              </p>
              <span className="text-[10px] text-slate-400">สแกน QR หรือคลิกชื่อเพื่อเข้าเรียน</span>
            </div>
            {enrolled.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-400">
                ยังไม่มีรายชื่อนักเรียนในห้องนี้ — เลือกเพิ่มนักเรียนจากรายชื่อด้านซ้ายได้เลย
              </p>
            ) : (
              <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                {enrolled.map((student) => {
                  const isEditingPin = editingPinStudentId === student.id;
                  const isSavingPin = pinSavingId === student.id;
                  return (
                    <div key={student.id} className="rounded-xl border border-teal-100 bg-teal-50/40 px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-teal-100 text-xs font-bold text-teal-800">
                            {student.avatarData ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={student.avatarData} alt={student.displayName} className="h-full w-full object-cover" />
                            ) : (
                              student.displayName.trim().slice(0, 1) || "น"
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-slate-800">
                              {student.displayName}
                              {student.studentCode && (
                                <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-blue-700">
                                  #{student.studentCode}
                                </span>
                              )}
                            </p>
                            <p className="truncate text-[10px] text-slate-500">
                              {student.gradeLevel}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            disabled={studentBusy || isSavingPin}
                            onClick={() => {
                              if (isEditingPin) {
                                setEditingPinStudentId(null);
                                setEditingPinValue("");
                              } else {
                                setEditingPinStudentId(student.id);
                                setEditingPinValue(student.studentCode || "");
                              }
                            }}
                            title={`เปลี่ยน PIN ของ ${student.displayName}`}
                            className="inline-flex min-h-8 min-w-8 items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-[10px] font-bold text-blue-700 transition hover:bg-blue-50 disabled:opacity-40"
                          >
                            <KeyRound className="h-3 w-3" /> เปลี่ยน PIN
                          </button>
                          <button
                            type="button"
                            disabled={studentBusy}
                            onClick={() => void handleRemoveFromRoom(student)}
                            title={`นำ ${student.displayName} ออกจากห้องนี้`}
                            className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                          >
                            <UserMinus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {isEditingPin && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-teal-200/70 pt-2">
                          <label className="text-[10px] font-bold text-slate-600" htmlFor={`pin-edit-${student.id}`}>
                            PIN ใหม่ (5 หลัก):
                          </label>
                          <input
                            id={`pin-edit-${student.id}`}
                            type="text"
                            inputMode="numeric"
                            maxLength={5}
                            value={editingPinValue}
                            onChange={(e) => setEditingPinValue(e.target.value.replace(/\D/g, "").slice(0, 5))}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void handleSaveStudentPin(student);
                              } else if (e.key === "Escape") {
                                setEditingPinStudentId(null);
                                setEditingPinValue("");
                              }
                            }}
                            placeholder="12345"
                            autoFocus
                            className="w-24 rounded-lg border border-blue-300 bg-white px-2.5 py-1 font-mono text-base font-bold tracking-widest text-slate-900 outline-none focus:border-blue-500 sm:text-xs"
                          />
                          <button
                            type="button"
                            disabled={isSavingPin || !/^\d{5}$/.test(editingPinValue.trim())}
                            onClick={() => void handleSaveStudentPin(student)}
                            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-blue-700 disabled:opacity-40"
                          >
                            {isSavingPin ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                            บันทึก
                          </button>
                          <button
                            type="button"
                            disabled={isSavingPin}
                            onClick={() => {
                              setEditingPinStudentId(null);
                              setEditingPinValue("");
                            }}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
                          >
                            ยกเลิก
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal แสดง QR Code (QR เข้าสู่ระบบ หรือ QR รหัสห้องเรียน) */}
      {qrModal && typeof document !== "undefined"
        ? createPortal(
            qrProjectorFullscreen ? (
              <div
                className="fixed inset-0 z-[70] flex flex-col justify-between overflow-y-auto bg-slate-950 p-5 text-white sm:p-8"
                role="dialog"
                aria-modal="true"
                aria-label={qrModal.title}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-white">
                      <QrCode className="h-4 w-4" />
                      {qrModal.kind === "login" ? "QR เข้าสู่ระบบ Learnzy" : qrModal.title}
                    </span>
                    {qrModal.kind === "room" && (
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                          isActiveRoomLocked
                            ? "border border-amber-400/50 bg-amber-500/20 text-amber-200"
                            : "border border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                        }`}
                      >
                        {isActiveRoomLocked ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
                        {isActiveRoomLocked ? "ห้องถูกล็อก — ต้องรออนุมัติ" : "กำลังเปิดรับเข้าอัตโนมัติ"}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setQrProjectorFullscreen(false)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-white/20"
                    >
                      <Minimize2 className="h-4 w-4" /> ย่อกลับหน้าต่าง
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setQrProjectorFullscreen(false);
                        setQrModal(null);
                      }}
                      className="rounded-xl bg-white/10 p-2 text-white transition hover:bg-white/20"
                      aria-label="ปิด"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-1 flex-col items-center justify-center gap-6 py-4 text-center">
                  <div className="rounded-3xl bg-white p-5 shadow-2xl sm:p-7">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={qrModal.dataUrl}
                      alt={qrModal.title}
                      className="h-[min(48vh,400px)] w-[min(48vh,400px)] object-contain"
                    />
                  </div>
                  {qrModal.kind === "room" && qrModal.code && (
                    <div className="rounded-3xl border border-blue-400/30 bg-blue-950/60 px-8 py-4 shadow-xl">
                      <p className="text-xs font-bold tracking-wider text-blue-200 uppercase">รหัสเข้าห้องเรียน</p>
                      <p className="mt-1 font-mono text-5xl font-black tracking-[0.28em] text-white sm:text-7xl">
                        {qrModal.code}
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 text-center">
                  <p className="break-all text-xs text-slate-400">{qrModal.url}</p>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyUrl(
                        qrModal.url,
                        qrModal.kind === "login" ? "คัดลอกลิงก์หน้าเข้าสู่ระบบแล้ว" : `คัดลอกลิงก์รหัสห้อง (${qrModal.code}) แล้ว`,
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20"
                  >
                    <Copy className="h-3.5 w-3.5" /> คัดลอกลิงก์
                  </button>
                </div>
              </div>
            ) : (
              <div
                className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
                role="presentation"
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget) {
                    setQrProjectorFullscreen(false);
                    setQrModal(null);
                  }
                }}
              >
                <section
                  role="dialog"
                  aria-modal="true"
                  className={`max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center shadow-2xl transition-all sm:rounded-3xl sm:p-6 ${
                    qrLargeSize ? "max-w-lg" : "max-w-sm"
                  }`}
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className={`inline-flex items-center gap-1.5 text-xs font-bold ${qrModal.kind === "login" ? "text-teal-700" : "text-blue-700"}`}>
                      <QrCode className="h-4 w-4" />
                      {qrModal.kind === "login" ? "QR เข้าสู่ระบบสำหรับนักเรียน" : "QR รหัสห้องเรียน"}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setQrLargeSize((v) => !v)}
                        className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                      >
                        {qrLargeSize ? "ขนาดปกติ" : "ขนาดใหญ่ขึ้น"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQrProjectorFullscreen(false);
                          setQrModal(null);
                        }}
                        className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-full p-1.5 text-slate-400 hover:bg-slate-100"
                        aria-label="ปิด"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {qrModal.kind === "room" && (
                    <div className="mb-2.5 flex justify-center">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${
                          isActiveRoomLocked
                            ? "border-amber-300 bg-amber-50 text-amber-900"
                            : "border-emerald-200 bg-emerald-50 text-emerald-800"
                        }`}
                      >
                        {isActiveRoomLocked ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}
                        {isActiveRoomLocked ? "ห้องถูกล็อก — ต้องรออนุมัติ" : "กำลังเปิดรับเข้าอัตโนมัติ"}
                      </span>
                    </div>
                  )}

                  <h3 className="text-base font-extrabold text-slate-900">{qrModal.title}</h3>
                  <p className="mt-1 text-xs leading-5 text-slate-500">{qrModal.subtitle}</p>
                  <div className="my-4 flex justify-center">
                    <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-md">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={qrModal.dataUrl}
                        alt={qrModal.title}
                        className={qrLargeSize ? "h-72 w-72 sm:h-80 sm:w-80" : "h-56 w-56 sm:h-60 sm:w-60"}
                      />
                    </div>
                  </div>
                  {qrModal.kind === "room" && qrModal.code && (
                    <div className="rounded-2xl bg-blue-50 px-4 py-2.5">
                      <p className="text-[11px] font-medium text-blue-700">รหัสเข้าห้องเรียน</p>
                      <p
                        className={`font-mono font-extrabold tracking-[0.25em] text-blue-800 ${
                          qrLargeSize ? "text-4xl" : "text-2xl"
                        }`}
                      >
                        {qrModal.code}
                      </p>
                    </div>
                  )}
                  <p className="mt-3 break-all text-[10px] text-slate-400">{qrModal.url}</p>
                  <div className="mt-4 space-y-2">
                    <button
                      type="button"
                      onClick={() => setQrProjectorFullscreen(true)}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 py-2.5 text-xs font-extrabold text-indigo-800 transition hover:bg-indigo-100"
                    >
                      <Maximize2 className="h-3.5 w-3.5" /> ขยายเต็มจอฉายโปรเจกเตอร์
                    </button>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyUrl(
                          qrModal.url,
                          qrModal.kind === "login" ? "คัดลอกลิงก์หน้าเข้าสู่ระบบแล้ว" : `คัดลอกลิงก์รหัสห้อง (${qrModal.code}) แล้ว`,
                        )}
                        className="cosmo-action-chip flex-1 rounded-xl py-2.5 text-xs font-bold"
                      >
                        คัดลอกลิงก์
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQrProjectorFullscreen(false);
                          setQrModal(null);
                        }}
                        className="cosmo-user-bubble flex-1 rounded-xl py-2.5 text-xs font-bold text-white"
                      >
                        ปิดหน้าต่าง
                      </button>
                    </div>
                  </div>
                </section>
              </div>
            ),
            document.body,
          )
        : null}
    </section>
  );
}
