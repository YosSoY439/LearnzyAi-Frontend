"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowLeft, ArrowRight, BookOpen, Check, FileText, GraduationCap, Loader2, LogIn, LogOut,
  Plus, QrCode, ShieldCheck, Sparkles, Trash2, UploadCloud, UserCheck, X,
} from "lucide-react";
import { apiErrorMessage, readJsonSafe } from "@/lib/apiError";
import { API_URL, authFetch, AuthUser, clearAuthSession, getAuthToken, getStoredUser, saveAuthSession } from "@/lib/auth";
import { GRADE_LEVELS } from "@/lib/constants";
import { LearnZyLoadingCard } from "@/components/LearnZyLoadingCard";
import { LearnZyMascotAvatar, LearnZyMascotFull } from "@/components/LearnZyMascot";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useFeedback } from "@/components/FeedbackProvider";

const SchoolPersonnelManager = dynamic(
  () => import("@/components/SchoolPersonnelManager").then((m) => m.SchoolPersonnelManager),
  { ssr: false },
);

const TEACHER_CLASSROOM_KEY = "learnzy-teacher-classroom-id-v1";
const GRADES = GRADE_LEVELS;

interface Classroom {
  id: number;
  schoolName?: string;
  subjectName: string;
  gradeLevel: string;
  roomName: string;
  teacherName?: string;
  scaffoldingLevel?: number;
}

interface CourseDetail {
  classroomId?: number;
  ownerTeacherId?: number | null;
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
  coreProblemSet?: string;
  scaffoldingLevel?: number;
}

interface SchoolTeacher {
  id: number;
  username: string;
  displayName: string;
  schoolName: string;
}

interface CourseDocument {
  id: number;
  fileName: string;
  uploadedAt: string;
}

interface CurriculumPreset {
  key: string;
  title: string;
  subjectName: string;
  gradeLevel: string;
  lessonScope: string;
  learningObjectives: string;
  curriculumReference: string;
  coreProblemSet?: string;
}

const EMPTY_COURSE: CourseDetail = {
  schoolName: "",
  subjectName: "",
  schoolSubjects: "",
  gradeLevel: "ม.5",
  roomName: "",
  customRules: "",
  personaTone: "เป็นกันเอง ชวนคิด และให้กำลังใจ",
  teacherName: "ครูประจำวิชา",
  teacherBio: "",
  teacherAvatarData: "",
  schoolScope: "",
  lessonScope: "",
  learningObjectives: "",
  curriculumReference: "",
  coreProblemSet: "",
  scaffoldingLevel: 2,
};

export default function SchoolPage() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [schoolNameBanner, setSchoolNameBanner] = useState("โรงเรียนของฉัน");
  const [activeTab, setActiveTab] = useState<"courses" | "teachers" | "students">("courses");
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [schoolTeachers, setSchoolTeachers] = useState<SchoolTeacher[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [archivingPdpa, setArchivingPdpa] = useState(false);
  const [confirmPdpaArchive, setConfirmPdpaArchive] = useState(false);
  const [loginQrModal, setLoginQrModal] = useState<{ url: string; dataUrl: string } | null>(null);
  const [course, setCourse] = useState<CourseDetail>(EMPTY_COURSE);
  const [documents, setDocuments] = useState<CourseDocument[]>([]);
  const [presets, setPresets] = useState<CurriculumPreset[]>([]);

  // ฟอร์มเพิ่มรายวิชาใหม่ภายในโรงเรียน
  const [isAddFormOpen, setIsAddFormOpen] = useState(false);
  const [newSubject, setNewSubject] = useState("");
  const [newGrade, setNewGrade] = useState("ม.5");
  const [newRoom, setNewRoom] = useState("");
  const [newTeacherId, setNewTeacherId] = useState<string>("");

  const [busy, setBusy] = useState(false);
  const [loadingCourses, setLoadingCourses] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number; fileName: string } | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setErrorState] = useState("");
  const feedback = useFeedback();
  const setError = useCallback((msg: string) => {
    setErrorState(msg);
    if (msg.trim()) feedback.error(msg);
  }, [feedback]);
  const setNotice = useCallback((msg: string) => {
    if (msg.trim()) feedback.success(msg);
  }, [feedback]);
  const fileRef = useRef<HTMLInputElement>(null);
  const courseEditorRef = useRef<HTMLElement>(null);

  const openLoginQrModal = async () => {
    const url = typeof window === "undefined" ? "/login" : `${window.location.origin}/login`;
    try {
      const { default: QRCode } = await import("qrcode");
      const dataUrl = await QRCode.toDataURL(url, {
        width: 280,
        margin: 2,
        color: { dark: "#0f172a", light: "#ffffff" },
      });
      setLoginQrModal({ url, dataUrl });
    } catch (cause) {
      setError(apiErrorMessage(cause, "สร้าง QR Code เข้าสู่ระบบไม่สำเร็จ", API_URL));
    }
  };

  const isAuthorized = authUser?.role === "ADMIN";

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(async () => {
      const stored = getStoredUser();
      const token = getAuthToken();
      if (!token) {
        if (!cancelled) setAuthChecked(true);
        return;
      }
      if (stored && !cancelled) {
        setAuthUser(stored);
        if (stored.schoolName) setSchoolNameBanner(stored.schoolName);
      }
      try {
        const res = await authFetch(`${API_URL}/auth/me`);
        if (!res.ok) {
          if (res.status === 401 && !cancelled) { clearAuthSession(); setAuthUser(null); }
          return;
        }
        const me = (await res.json()) as AuthUser;
        if (!cancelled) {
          setAuthUser(me);
          if (token) saveAuthSession(token, me);
          if (me.schoolName) setSchoolNameBanner(me.schoolName);
        }
      } catch {
        // ignore
      } finally {
        if (!cancelled) setAuthChecked(true);
      }
    });
    return () => { cancelled = true; };
  }, []);

  const detailReqSeqRef = useRef(0);
  const schoolNameBannerRef = useRef(schoolNameBanner);
  useEffect(() => { schoolNameBannerRef.current = schoolNameBanner; }, [schoolNameBanner]);
  const [deletingDocId, setDeletingDocId] = useState<number | null>(null);

  const loadCourseDetail = useCallback(async (id: number) => {
    const seq = ++detailReqSeqRef.current;
    const [detailRes, docsRes] = await Promise.all([
      authFetch(`${API_URL}/teacher/school?classroomId=${id}`),
      authFetch(`${API_URL}/teacher/materials?classroomId=${id}`),
    ]);
    if (seq !== detailReqSeqRef.current) return;
    if (detailRes.ok) {
      const detail = await readJsonSafe<CourseDetail>(detailRes);
      if (seq !== detailReqSeqRef.current) return;
      setCourse({ ...EMPTY_COURSE, ...detail, teacherName: detail.teacherName?.trim() || EMPTY_COURSE.teacherName });
      if (detail.schoolName?.trim()) setSchoolNameBanner(detail.schoolName.trim());
    }
    if (docsRes.ok) {
      const docs = (await docsRes.json().catch(() => [])) as CourseDocument[];
      if (seq === detailReqSeqRef.current) setDocuments(Array.isArray(docs) ? docs : []);
    } else if (seq === detailReqSeqRef.current) {
      setDocuments([]);
    }
  }, []);

  const refreshClassrooms = useCallback(async (preferredId?: number | null) => {
    const res = await authFetch(`${API_URL}/teacher/classrooms`);
    if (!res.ok) throw new Error("โหลดรายวิชาไม่สำเร็จ");
    const list = (await res.json().catch(() => [])) as Classroom[];
    setClassrooms(Array.isArray(list) ? list : []);
    let saved = 0;
    try { saved = Number(window.localStorage.getItem(TEACHER_CLASSROOM_KEY)); } catch { /* ignore */ }
    const nextId = preferredId && list.some((c) => c.id === preferredId)
      ? preferredId
      : list.some((c) => c.id === saved) ? saved : list[0]?.id ?? null;
    setSelectedId(nextId);
    setConfirmPdpaArchive(false);
    if (nextId) {
      try { window.localStorage.setItem(TEACHER_CLASSROOM_KEY, String(nextId)); } catch { /* ignore */ }
      await loadCourseDetail(nextId);
    } else {
      setCourse({ ...EMPTY_COURSE, schoolName: schoolNameBannerRef.current });
      setDocuments([]);
      setIsAddFormOpen(true);
    }
  }, [loadCourseDetail]);

  const refreshTeachers = useCallback(async () => {
    const teacherRes = await authFetch(`${API_URL}/teacher/school-teachers`);
    if (!teacherRes.ok) return;
    const teachers = (await teacherRes.json().catch(() => [])) as SchoolTeacher[];
    if (!Array.isArray(teachers)) return;
    setSchoolTeachers(teachers);
    setNewTeacherId((cur) => {
      if (cur && teachers.some((t) => String(t.id) === cur)) return cur;
      const selfTeacher = teachers.find((t) => t.id === authUser?.id);
      return selfTeacher ? String(selfTeacher.id) : (teachers[0] ? String(teachers[0].id) : "");
    });
  }, [authUser?.id]);

  useEffect(() => {
    if (!isAuthorized) return;
    let cancelled = false;
    void Promise.resolve().then(async () => {
      try {
        const presetRes = await fetch(`${API_URL}/teacher/school/curriculum-presets`);
        if (presetRes.ok && !cancelled) setPresets((await presetRes.json().catch(() => [])) as CurriculumPreset[]);
        if (!cancelled) await refreshTeachers();
        if (!cancelled) await refreshClassrooms();
      } catch (cause) {
        if (!cancelled) setError(apiErrorMessage(cause, "โหลดข้อมูลรายวิชาไม่ได้", API_URL));
      } finally {
        if (!cancelled) setLoadingCourses(false);
      }
    });
    return () => { cancelled = true; };
  }, [isAuthorized, refreshTeachers, refreshClassrooms, setError]);

  const selectSubject = async (id: number) => {
    setSelectedId(id);
    setConfirmPdpaArchive(false);
    if (typeof window !== "undefined" && window.innerWidth < 1280) {
      window.requestAnimationFrame(() => {
        courseEditorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
    try { window.localStorage.setItem(TEACHER_CLASSROOM_KEY, String(id)); } catch { /* ignore */ }
    try {
      await loadCourseDetail(id);
    } catch (cause) {
      setError(apiErrorMessage(cause, "โหลดรายละเอียดรายวิชาไม่ได้", API_URL));
    }
  };

  const handleAddSubject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newSubject.trim()) return;
    const chosenTeacher = schoolTeachers.find((t) => String(t.id) === newTeacherId);
    if (!chosenTeacher) {
      setError("กรุณาเลือกครูประจำวิชาที่มีบัญชีอยู่ในโรงเรียนเท่านั้น");
      return;
    }
    setBusy(true);
    try {
      const response = await authFetch(`${API_URL}/teacher/classrooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schoolName: schoolNameBanner,
          subjectName: newSubject.trim(),
          gradeLevel: newGrade,
          roomName: newRoom.trim(),
          ownerTeacherId: chosenTeacher.id,
          teacherName: chosenTeacher.displayName,
          personaTone: "เป็นกันเอง ชวนคิด และให้กำลังใจ",
          scaffoldingLevel: 2,
        }),
      });
      const data = await readJsonSafe<Classroom & { message?: string; error?: string }>(response);
      if (!response.ok) throw new Error(data.message || data.error || "เพิ่มรายวิชาไม่สำเร็จ");
      setNewSubject("");
      setNewRoom("");
      setIsAddFormOpen(false);
      await refreshClassrooms(data.id);
      setNotice(`เพิ่มรายวิชา "${data.subjectName}" (ครู${chosenTeacher.displayName}) เรียบร้อยแล้ว`);
    } catch (cause) {
      setError(apiErrorMessage(cause, "เพิ่มรายวิชาไม่ได้", API_URL));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSubject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    try {
      const fallbackOwner = course.ownerTeacherId
        ?? schoolTeachers.find((t) => t.displayName.trim() === course.teacherName.trim())?.id
        ?? null;
      const payload = {
        ...course,
        ownerTeacherId: fallbackOwner,
        schoolName: course.schoolName.trim() || schoolNameBanner,
        schoolSubjects: classrooms
          .map((c) => (c.id === selectedId ? course.subjectName.trim() || c.subjectName : c.subjectName))
          .join(", ")
          .slice(0, 1900),
      };
      const response = await authFetch(`${API_URL}/teacher/school?classroomId=${selectedId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await readJsonSafe<CourseDetail & { message?: string; error?: string }>(response);
      if (!response.ok) throw new Error(data.message || data.error || "บันทึกข้อมูลรายวิชาไม่สำเร็จ");
      setCourse({ ...EMPTY_COURSE, ...data, teacherName: data.teacherName?.trim() || EMPTY_COURSE.teacherName });
      const savedSchool = data.schoolName?.trim();
      if (savedSchool) {
        setSchoolNameBanner(savedSchool);
        if (authUser && authUser.schoolName !== savedSchool) {
          const updatedUser = { ...authUser, schoolName: savedSchool };
          setAuthUser(updatedUser);
          const token = getAuthToken();
          if (token) saveAuthSession(token, updatedUser);
        }
      }
      await refreshClassrooms(selectedId);
      setNotice(`บันทึกรายละเอียดวิชา "${data.subjectName}" เรียบร้อยแล้ว`);
    } catch (cause) {
      setError(apiErrorMessage(cause, "บันทึกข้อมูลไม่ได้", API_URL));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSubject = async (room: Classroom) => {
    const ok = await feedback.confirm({
      title: `ลบรายวิชา "${room.subjectName}"`,
      description: `ยืนยันการลบรายวิชา ${room.subjectName} (${room.gradeLevel} ${room.roomName}) และเอกสารทั้งหมดภายในวิชานี้?`,
      confirmLabel: "ยืนยันลบรายวิชา",
      tone: "danger",
    });
    if (!ok) return;
    setDeletingId(room.id);
    try {
      const res = await authFetch(`${API_URL}/teacher/classrooms/${room.id}`, { method: "DELETE" });
      const data = await readJsonSafe<{ message?: string }>(res);
      if (!res.ok) throw new Error(data.message || "ลบรายวิชาไม่สำเร็จ");
      await refreshClassrooms(selectedId === room.id ? null : selectedId);
      setNotice(`ลบรายวิชา "${room.subjectName}" แล้ว`);
    } catch (cause) {
      setError(apiErrorMessage(cause, "ลบรายวิชาไม่ได้", API_URL));
    } finally {
      setDeletingId(null);
    }
  };

  const handleUploadPdf = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!selectedId || files.length === 0) return;
    const invalidFile = files.find((f) => !f.name.toLowerCase().endsWith(".pdf") || f.size > 25 * 1024 * 1024);
    if (invalidFile) {
      setError(`ไฟล์ "${invalidFile.name}" ต้องเป็น PDF และขนาดไม่เกิน 25 MB`);
      return;
    }
    const targetRoomId = selectedId;
    setUploading(true);
    let uploadedCount = 0;
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setUploadProgress({ current: i + 1, total: files.length, fileName: file.name });
        const form = new FormData();
        form.append("file", file);
        const res = await authFetch(`${API_URL}/teacher/materials?classroomId=${targetRoomId}`, {
          method: "POST",
          body: form,
        });
        const data = await readJsonSafe<{ message?: string; error?: string }>(res);
        if (!res.ok) throw new Error(data.message || data.error || `อัปโหลด ${file.name} ไม่สำเร็จ`);
        uploadedCount++;
      }
      setNotice(`เพิ่มเอกสารประกอบรายวิชา ${uploadedCount} ไฟล์แล้ว`);
    } catch (cause) {
      setError(apiErrorMessage(cause, "อัปโหลดเอกสารไม่ได้", API_URL));
    } finally {
      if (uploadedCount > 0) {
        await loadCourseDetail(targetRoomId);
      }
      setUploading(false);
      setUploadProgress(null);
    }
  };

  const handleDeleteDocument = async (doc: CourseDocument) => {
    if (!selectedId || deletingDocId === doc.id) return;
    const ok = await feedback.confirm({
      title: `ลบเอกสาร "${doc.fileName}"`,
      description: "ยืนยันการลบไฟล์เอกสารนี้ออกจากรายวิชา? นักเรียนและ AI จะไม่สามารถอ้างอิงไฟล์นี้ได้อีก",
      confirmLabel: "ยืนยันลบเอกสาร",
      tone: "danger",
    });
    if (!ok) return;
    setDeletingDocId(doc.id);
    try {
      const res = await authFetch(`${API_URL}/teacher/materials/${doc.id}`, { method: "DELETE" });
      const data = await readJsonSafe<{ message?: string }>(res);
      if (!res.ok) throw new Error(data.message || "ลบเอกสารไม่สำเร็จ");
      await loadCourseDetail(selectedId);
      setNotice(`ลบไฟล์ "${doc.fileName}" ออกจากรายวิชานี้แล้ว`);
    } catch (cause) {
      setError(apiErrorMessage(cause, "ลบเอกสารไม่ได้", API_URL));
    } finally {
      setDeletingDocId(null);
    }
  };

  const applyPreset = (preset: CurriculumPreset) => {
    setCourse((current) => ({
      ...current,
      subjectName: current.subjectName.trim() ? current.subjectName : preset.subjectName,
      gradeLevel: preset.gradeLevel || current.gradeLevel,
      lessonScope: preset.lessonScope,
      learningObjectives: preset.learningObjectives,
      curriculumReference: preset.curriculumReference,
      coreProblemSet: preset.coreProblemSet || current.coreProblemSet || "",
    }));
    setNotice(`โหลดตัวชี้วัดและโจทย์กลาง "${preset.title}" ลงในวิชานี้แล้ว — กดบันทึกเพื่อยืนยัน`);
  };

  const handleArchiveAcademicYearPdpa = async () => {
    const ok = await feedback.confirm({
      title: "ยืนยันปิดปีการศึกษาตาม พ.ร.บ. PDPA",
      description: "ระบบจะลบประวัติแชตส่วนตัวและตัดข้อมูลระบุตัวตนนักเรียน (Anonymize) ในห้องเรียนนี้อย่างถาวร โดยคงไว้เฉพาะสถิติภาพรวม ดำเนินการต่อหรือไม่?",
      confirmLabel: "ยืนยันปิดปีการศึกษา",
      tone: "danger",
    });
    if (!ok) return;
    setArchivingPdpa(true);
    try {
      const query = selectedId ? `?classroomId=${selectedId}` : "";
      const res = await authFetch(`${API_URL}/teacher/school/pdpa/archive-academic-year${query}`, { method: "POST" });
      const data = await readJsonSafe<{
        deletedChatMessages?: number;
        deletedTeacherMessages?: number;
        anonymizedActivities?: number;
        anonymizedSubmissions?: number;
        deletedQuotaRecords?: number;
        deactivatedExpiredLicenses?: number;
        message?: string;
      }>(res);
      if (!res.ok) throw new Error(data.message || "ปิดปีการศึกษาและลบข้อมูล PDPA ไม่สำเร็จ");
      setNotice(
        `ปิดปีการศึกษาตาม PDPA สำเร็จ: ลบประวัติแชต ${data.deletedChatMessages ?? 0} ข้อความ, ข้อความครู ${data.deletedTeacherMessages ?? 0} ข้อความ, ตัดข้อมูลระบุตัวตนกิจกรรม ${data.anonymizedActivities ?? 0} รายการ, งานส่ง ${data.anonymizedSubmissions ?? 0} ชิ้น, ลบโควตา ${data.deletedQuotaRecords ?? 0} รายการ และปิดสิทธิ์สื่อหมดอายุ ${data.deactivatedExpiredLicenses ?? 0} รายการ`,
      );
      setConfirmPdpaArchive(false);
    } catch (cause) {
      setError(apiErrorMessage(cause, "ดำเนินการปิดปีการศึกษาไม่สำเร็จ", API_URL));
    } finally {
      setArchivingPdpa(false);
    }
  };

  if (!authChecked && !authUser) {
    return (
      <main className="flex min-h-screen items-center justify-center p-4">
        <LearnZyLoadingCard title="กำลังตรวจสอบสิทธิ์ผู้ดูแลโรงเรียน…" />
      </main>
    );
  }

  if (!isAuthorized) {
    return (
      <main className="flex min-h-screen items-center justify-center p-4">
        <section className="cosmo-shell w-full max-w-md rounded-[2rem] p-6 text-center">
          <div className="flex justify-center"><LearnZyMascotFull size={86} className="animate-mascot-float" /></div>
          <div className="cosmo-card mt-2 rounded-3xl p-6">
            <h1 className="text-xl font-extrabold text-slate-900">หลังบ้านผู้ดูแลโรงเรียน</h1>
            <p className="mt-1.5 text-xs text-slate-500">
              ส่วนนี้สงวนสิทธิ์เฉพาะบัญชี <strong>ผู้ดูแลโรงเรียน (ADMIN)</strong> สำหรับจัดการรายวิชา ครูผู้สอน และนักเรียนทั้งโรงเรียน
            </p>
            {authUser && (
              <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                ขณะนี้คุณเข้าสู่ระบบในฐานะ <strong>{authUser.displayName}</strong> ({authUser.role === "TEACHER" ? "ครูผู้สอน" : "นักเรียน"})
              </p>
            )}
            {error && <p className="mt-3 rounded-2xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
            <div className="mt-5 flex flex-col gap-2.5">
              <Link href="/login" className="cosmo-user-bubble inline-flex w-full items-center justify-center gap-1.5 rounded-2xl px-4 py-2.5 text-sm font-semibold text-white">
                <LogIn className="h-4 w-4" /> เข้าสู่ระบบด้วยบัญชีผู้ดูแลโรงเรียน
              </Link>
              {authUser?.role === "TEACHER" && (
                <Link href="/teacher" className="cosmo-action-chip inline-flex items-center justify-center gap-1.5 rounded-2xl px-4 py-2.5 text-sm font-semibold">
                  ไปหน้าครูผู้สอน (/teacher)
                </Link>
              )}
              {authUser?.role === "STUDENT" && (
                <Link href="/" className="cosmo-action-chip inline-flex items-center justify-center gap-1.5 rounded-2xl px-4 py-2.5 text-sm font-semibold">
                  กลับหน้าแชตผู้เรียน (/)
                </Link>
              )}
            </div>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen px-2.5 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-24 sm:px-6 sm:py-7 lg:pb-12">
      <div className="mx-auto max-w-7xl">
        {/* Header เรียบง่าย เน้นโรงเรียนและรายวิชา */}
        <header className="cosmo-header-glass mb-4 flex flex-col gap-3 rounded-2xl px-4 py-3 text-white sm:mb-5 sm:rounded-3xl sm:px-7 sm:py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <LearnZyMascotAvatar size={38} className="shrink-0 sm:h-11 sm:w-11" />
              <div className="min-w-0">
                <h1 className="truncate text-base font-extrabold tracking-tight sm:text-xl">{schoolNameBanner}</h1>
                <p className="truncate text-[11px] text-indigo-200 sm:text-xs">จัดการรายวิชา เอกสาร ครูผู้สอน และนักเรียน</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
              <ThemeToggle />
              <button
                type="button"
                aria-label="ออกจากระบบ"
                onClick={() => {
                  clearAuthSession();
                  setAuthUser(null);
                  setClassrooms([]);
                  setSchoolTeachers([]);
                  setCourse(EMPTY_COURSE);
                  setDocuments([]);
                  setSelectedId(null);
                  setSchoolNameBanner("โรงเรียนสาธิต Learnzy");
                }}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/10 text-indigo-100 hover:bg-white/20"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="hidden lg:block"><ThemeToggle /></div>
            <button
              type="button"
              onClick={() => void openLoginQrModal()}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/40 bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-100 transition hover:bg-emerald-500/30 sm:px-3.5 sm:py-2"
            >
              <QrCode className="h-3.5 w-3.5" /> QR เข้าสู่ระบบ
            </button>
            <Link href="/teacher" className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20 sm:px-3.5 sm:py-2">
              ไปหน้าครู <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link href="/" className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-indigo-100 hover:bg-white/15 sm:py-2">
              <ArrowLeft className="h-3.5 w-3.5" /> หน้าแชท
            </Link>
            <button
              type="button"
              onClick={() => {
                clearAuthSession();
                setAuthUser(null);
                setClassrooms([]);
                setSchoolTeachers([]);
                setCourse(EMPTY_COURSE);
                setDocuments([]);
                setSelectedId(null);
                setSchoolNameBanner("โรงเรียนสาธิต Learnzy");
              }}
              className="hidden items-center gap-1 rounded-full border border-white/15 bg-white/5 px-3 py-2 text-xs text-indigo-200 hover:bg-white/15 lg:inline-flex"
            >
              <LogOut className="h-3.5 w-3.5" /> ออก
            </button>
          </div>
        </header>

        <div className="grid items-start gap-5 lg:grid-cols-[248px_minmax(0,1fr)]">
          {/* Sidebar เมนูหลังบ้านโรงเรียน (ซ่อนบนมือถือเพราะใช้ Bottom Nav ด้านล่างแทน) */}
          <aside className="cosmo-sidebar-glass hidden rounded-3xl p-3 lg:sticky lg:top-6 lg:block">
            <p className="cosmo-sidebar-heading mb-2 hidden px-3 text-[11px] font-bold tracking-wide lg:block">
              เมนูผู้ดูแลโรงเรียน
            </p>
            <nav className="grid grid-cols-1 gap-1.5 sm:grid-cols-3 lg:grid-cols-1" aria-label="เมนูหลังบ้านโรงเรียน">
              <button
                type="button"
                onClick={() => { setActiveTab("courses"); setError(""); setNotice(""); }}
                className={`flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${activeTab === "courses" ? "cosmo-sidebar-item-active" : "cosmo-sidebar-item"
                  }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <BookOpen className="h-4 w-4 shrink-0" />
                  <span className="truncate">รายวิชาในโรงเรียน</span>
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${activeTab === "courses" ? "cosmo-sidebar-badge-active" : "cosmo-sidebar-badge"
                  }`}>
                  {classrooms.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => { setActiveTab("teachers"); setError(""); setNotice(""); }}
                className={`flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${activeTab === "teachers" ? "cosmo-sidebar-item-active" : "cosmo-sidebar-item"
                  }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <UserCheck className="h-4 w-4 shrink-0" />
                  <span className="truncate">จัดการครูผู้สอน</span>
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${activeTab === "teachers" ? "cosmo-sidebar-badge-active" : "cosmo-sidebar-badge"
                  }`}>
                  {schoolTeachers.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => { setActiveTab("students"); setError(""); setNotice(""); }}
                className={`flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${activeTab === "students" ? "cosmo-sidebar-item-active" : "cosmo-sidebar-item"
                  }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <GraduationCap className="h-4 w-4 shrink-0" />
                  <span className="truncate">จัดการนักเรียน</span>
                </span>
              </button>
            </nav>

            <div className="cosmo-sidebar-summary mt-3 hidden rounded-2xl p-3 text-[11px] lg:block">
              <p className="truncate font-bold">{schoolNameBanner}</p>
              <p className="mt-0.5 opacity-85">
                {classrooms.length} รายวิชา · ครู {schoolTeachers.length} คน
              </p>
            </div>
          </aside>

          {/* พื้นที่เนื้อหาหลัก */}
          <div className="min-w-0">
            {activeTab !== "courses" ? (
              <div className="animate-card-rise">
                <SchoolPersonnelManager
                  mode={activeTab}
                  schoolName={schoolNameBanner}
                  currentUserId={authUser?.id}
                  onChanged={() => {
                    void refreshTeachers();
                    void refreshClassrooms(selectedId);
                  }}
                  onNotify={setNotice}
                  onError={setError}
                />
              </div>
            ) : (
              <div className="animate-card-rise grid gap-5 xl:grid-cols-[300px_1fr]">
                {/* ซ้าย: รายวิชาทั้งหมดในโรงเรียน + ปุ่มเพิ่มรายวิชา */}
                <aside className="flex flex-col gap-4">
                  <section className="rounded-2xl border p-4 sm:p-5">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900">รายวิชาในโรงเรียน ({classrooms.length})</h2>
                        <p className="text-[11px] text-slate-500">คลิกเลือกรายวิชาเพื่อจัดการเนื้อหาด้านขวา</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsAddFormOpen((open) => !open)}
                        className="cosmo-user-bubble inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        <Plus className="h-3.5 w-3.5" /> เพิ่มวิชา
                      </button>
                    </div>

                    {isAddFormOpen && (
                      <form onSubmit={(e) => void handleAddSubject(e)} className="mb-4 space-y-2.5 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-3.5">
                        <p className="text-xs font-bold text-indigo-900">เพิ่มรายวิชาใหม่</p>
                        <input
                          required
                          value={newSubject}
                          onChange={(e) => setNewSubject(e.target.value)}
                          placeholder="ชื่อรายวิชา เช่น คณิตศาสตร์เพิ่มเติม"
                          className="w-full min-w-0 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-base outline-none focus:border-violet-500 sm:text-xs"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <select value={newGrade} onChange={(e) => setNewGrade(e.target.value)} className="w-full min-w-0 rounded-xl border border-indigo-200 bg-white px-2.5 py-2 text-base sm:text-xs">
                            {GRADES.map((g) => <option key={g}>{g}</option>)}
                          </select>
                          <input
                            value={newRoom}
                            onChange={(e) => setNewRoom(e.target.value)}
                            placeholder="ห้อง เช่น ม.5/1"
                            className="w-full min-w-0 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-base outline-none focus:border-violet-500 sm:text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="block text-[11px] font-semibold text-indigo-900">
                            ครูประจำวิชา (เลือกจากครูที่มีในโรงเรียนเท่านั้น)
                          </label>
                          {schoolTeachers.length === 0 ? (
                            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                              ยังไม่มีบัญชีครูในโรงเรียน กรุณาเพิ่มบัญชีครูที่แท็บ “จัดการครูผู้สอน” ด้านบนก่อน
                            </p>
                          ) : (
                            <select
                              required
                              value={newTeacherId}
                              onChange={(e) => setNewTeacherId(e.target.value)}
                              className="w-full min-w-0 rounded-xl border border-indigo-200 bg-white px-2.5 py-2 text-base outline-none focus:border-violet-500 sm:text-xs"
                            >
                              <option value="" disabled>-- เลือกครูประจำวิชาในโรงเรียน --</option>
                              {schoolTeachers.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.displayName} (@{t.username})
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                        <div className="flex gap-2 pt-1">
                          <button type="submit" disabled={busy || schoolTeachers.length === 0 || !newTeacherId} className="cosmo-user-bubble flex-1 rounded-xl py-2 text-xs font-semibold text-white disabled:opacity-50">
                            {busy ? "กำลังเพิ่ม…" : "บันทึกรายวิชา"}
                          </button>
                          <button type="button" onClick={() => setIsAddFormOpen(false)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                            ยกเลิก
                          </button>
                        </div>
                      </form>
                    )}

                    {classrooms.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-indigo-200 bg-indigo-50/30 px-4 py-8 text-center">
                        <BookOpen className="mx-auto mb-2 h-7 w-7 text-indigo-300" />
                        <p className="text-xs font-semibold text-slate-700">ยังไม่มีรายวิชาในโรงเรียนนี้</p>
                        <p className="mt-1 text-[11px] text-slate-500">กดปุ่ม “เพิ่มวิชา” ด้านบนเพื่อเริ่มสร้างวิชาแรก</p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {classrooms.map((room) => {
                          const active = room.id === selectedId;
                          return (
                            <div
                              key={room.id}
                              className={`group flex items-center justify-between gap-2 rounded-2xl border p-3 transition ${active
                                ? "border-blue-500 bg-blue-50/70 ring-2 ring-blue-100"
                                : "border-slate-200/80 bg-white hover:border-indigo-200 hover:bg-indigo-50/30"
                                }`}
                            >
                              <button
                                type="button"
                                onClick={() => void selectSubject(room.id)}
                                className="min-w-0 flex-1 text-left"
                              >
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-sm font-bold text-slate-900">{room.subjectName}</span>
                                  {active && <Check className="h-3.5 w-3.5 shrink-0 text-violet-600" />}
                                </div>
                                <p className="mt-0.5 truncate text-[11px] text-slate-500">
                                  {room.gradeLevel} {room.roomName ? `· ${room.roomName}` : ""} {room.teacherName ? `· ${room.teacherName}` : ""}
                                </p>
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === room.id}
                                onClick={() => void handleDeleteSubject(room)}
                                title={`ลบวิชา ${room.subjectName}`}
                                aria-label={`ลบวิชา ${room.subjectName}`}
                                className="inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-lg p-2 text-slate-400 opacity-70 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </aside>

                {/* ขวา: จัดการรายละเอียดและเอกสารภายในรายวิชาที่เลือก */}
                <section ref={courseEditorRef} className="scroll-mt-4 rounded-2xl border p-5 sm:p-6">
                  {loadingCourses ? (
                    <div className="space-y-4 py-2" aria-label="กำลังโหลดรายละเอียดรายวิชา">
                      <div className="flex items-center gap-3">
                        <div className="cosmo-skeleton h-10 w-10 rounded-2xl" />
                        <div className="flex-1 space-y-2">
                          <div className="cosmo-skeleton h-4 w-48 rounded-lg" />
                          <div className="cosmo-skeleton h-3 w-72 rounded-lg" />
                        </div>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="cosmo-skeleton h-12 rounded-xl" />
                        <div className="cosmo-skeleton h-12 rounded-xl" />
                      </div>
                      <div className="cosmo-skeleton h-28 rounded-2xl" />
                      <div className="cosmo-skeleton h-20 rounded-2xl" />
                    </div>
                  ) : !selectedId ? (
                    <div className="flex min-h-[380px] flex-col items-center justify-center text-center">
                      <LearnZyMascotFull size={84} className="animate-mascot-float opacity-90" />
                      <h2 className="mt-3 text-base font-bold text-slate-800">เลือกหรือเพิ่มรายวิชาทางซ้าย</h2>
                      <p className="mt-1 max-w-sm text-xs text-slate-500">คุณสามารถกำหนดได้ว่าในแต่ละรายวิชาจะมีหัวข้ออะไรบ้าง จุดประสงค์อะไร ระดับคำใบ้เท่าไร และมีเอกสาร PDF ประกอบการสอนอะไรบ้าง</p>
                    </div>
                  ) : (
                    <>
                      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-indigo-100 pb-4">
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
                            <BookOpen className="h-5 w-5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <h2 className="text-base font-bold text-slate-900">
                              จัดการรายวิชา: {course.subjectName || "รายวิชา"}
                            </h2>
                            <p className="text-xs text-slate-500">กำหนดขอบเขตเนื้อหา ระดับการใบ้ และเอกสารเฉพาะของรายวิชานี้</p>
                          </div>
                        </div>
                        <Link
                          href="/teacher"
                          onClick={() => {
                            try { window.localStorage.setItem(TEACHER_CLASSROOM_KEY, String(selectedId)); } catch { /* ignore */ }
                          }}
                          className="cosmo-action-chip inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold"
                        >
                          เลือกสไตล์ AI & ดูนักเรียนวิชานี้ <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>

                      {/* ปุ่มลัดโหลดตัวชี้วัดหลักสูตรแกนกลางฯ */}
                      {presets.length > 0 && (
                        <div className="mb-5 rounded-2xl border border-indigo-100 bg-indigo-50/50 p-3.5">
                          <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-indigo-900">
                            <Sparkles className="h-3.5 w-3.5 text-violet-600" /> ตัวช่วยกรอกเร็วจากหลักสูตรแกนกลางฯ (1 คลิก)
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {presets.map((preset) => (
                              <button
                                key={preset.key}
                                type="button"
                                onClick={() => applyPreset(preset)}
                                className="rounded-full border border-indigo-200 bg-white px-3 py-1 text-[11px] font-medium text-indigo-800 transition hover:border-violet-400 hover:bg-violet-50"
                              >
                                {preset.title}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <form onSubmit={(e) => void handleSaveSubject(e)} className="grid gap-4 sm:grid-cols-2">
                        <label className="min-w-0 text-xs font-semibold text-slate-700">
                          ชื่อรายวิชา
                          <input
                            required
                            value={course.subjectName}
                            onChange={(e) => setCourse((c) => ({ ...c, subjectName: e.target.value }))}
                            maxLength={120}
                            className="mt-1.5 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-normal outline-none focus:border-violet-400 sm:text-sm"
                          />
                        </label>
                        <label className="min-w-0 text-xs font-semibold text-slate-700">
                          ชื่อโรงเรียน
                          <input
                            value={course.schoolName}
                            onChange={(e) => setCourse((c) => ({ ...c, schoolName: e.target.value }))}
                            maxLength={160}
                            placeholder="เช่น โรงเรียนสาธิต LearnZy"
                            className="mt-1.5 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-normal outline-none focus:border-violet-400 sm:text-sm"
                          />
                        </label>
                        <div className="grid grid-cols-2 gap-2.5">
                          <label className="min-w-0 text-xs font-semibold text-slate-700">
                            ระดับชั้น
                            <select
                              value={course.gradeLevel || "ม.5"}
                              onChange={(e) => setCourse((c) => ({ ...c, gradeLevel: e.target.value }))}
                              className="mt-1.5 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-normal sm:text-sm"
                            >
                              {GRADES.map((g) => <option key={g}>{g}</option>)}
                            </select>
                          </label>
                          <label className="min-w-0 text-xs font-semibold text-slate-700">
                            ห้องเรียน
                            <input
                              value={course.roomName}
                              onChange={(e) => setCourse((c) => ({ ...c, roomName: e.target.value }))}
                              maxLength={80}
                              placeholder="เช่น ม.5/1"
                              className="mt-1.5 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-normal outline-none focus:border-violet-400 sm:text-sm"
                            />
                          </label>
                        </div>
                        <label className="min-w-0 text-xs font-semibold text-slate-700">
                          ครูประจำวิชา (ครูที่มีอยู่ในโรงเรียน)
                          <select
                            required
                            value={
                              course.ownerTeacherId
                                ? String(course.ownerTeacherId)
                                : String(schoolTeachers.find((t) => t.displayName === course.teacherName)?.id ?? "")
                            }
                            onChange={(e) => {
                              const chosen = schoolTeachers.find((t) => String(t.id) === e.target.value);
                              if (chosen) {
                                setCourse((c) => ({ ...c, ownerTeacherId: chosen.id, teacherName: chosen.displayName }));
                              }
                            }}
                            className="mt-1.5 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-normal outline-none focus:border-violet-400 sm:text-sm"
                          >
                            <option value="" disabled>-- เลือกครูประจำวิชาในโรงเรียน --</option>
                            {schoolTeachers.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.displayName} (@{t.username})
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="min-w-0 text-xs font-semibold text-slate-700 sm:col-span-2">
                          บทเรียนและหัวข้อที่สอนในรายวิชานี้ (AI จะคุมขอบเขตให้อยู่ในบทเรียนเหล่านี้)
                          <textarea
                            value={course.lessonScope}
                            onChange={(e) => setCourse((c) => ({ ...c, lessonScope: e.target.value }))}
                            maxLength={4000}
                            rows={3}
                            placeholder="เช่น เลขยกกำลัง, ฟังก์ชันตรีโกณมิติ, ลำดับและอนุกรม"
                            className="mt-1.5 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-normal leading-6 outline-none focus:border-violet-400 sm:text-sm"
                          />
                        </label>

                        <label className="min-w-0 text-xs font-semibold text-slate-700 sm:col-span-2">
                          จุดประสงค์การเรียนรู้ของรายวิชา
                          <textarea
                            value={course.learningObjectives}
                            onChange={(e) => setCourse((c) => ({ ...c, learningObjectives: e.target.value }))}
                            maxLength={4000}
                            rows={2}
                            placeholder="ระบุทักษะหรือสิ่งที่อยากให้นักเรียนเข้าใจจากวิชานี้"
                            className="mt-1.5 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-normal leading-6 outline-none focus:border-violet-400 sm:text-sm"
                          />
                        </label>

                        <label className="min-w-0 text-xs font-semibold text-slate-700 sm:col-span-2">
                          หลักสูตรแกนกลางฯ / ตัวชี้วัดอ้างอิงของรายวิชา
                          <textarea
                            value={course.curriculumReference}
                            onChange={(e) => setCourse((c) => ({ ...c, curriculumReference: e.target.value }))}
                            maxLength={100000}
                            rows={3}
                            placeholder="วางมาตรฐานหรือตัวชี้วัด หรือกดปุ่มตัวช่วยกรอกเร็วด้านบน"
                            className="mt-1.5 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-normal leading-6 outline-none focus:border-violet-400 sm:text-sm"
                          />
                        </label>

                        <label className="min-w-0 text-xs font-semibold text-slate-700 sm:col-span-2">
                          โจทย์กลางประจำบทของครู (AI จะแปลงบริบทตามความสนใจของนักเรียนแต่ละคน + ตอบก่อนดูเฉลย)
                          <textarea
                            value={course.coreProblemSet || ""}
                            onChange={(e) => setCourse((c) => ({ ...c, coreProblemSet: e.target.value }))}
                            maxLength={8000}
                            rows={3}
                            placeholder="เช่น 1. วัตถุมวล 10 kg วางบนพื้นราบ μs = 0.4 จงหาแรงเสียดทานสถิตสูงสุด (AI จะปรับเรื่องราวให้ตรงความสนใจของเด็กแต่ละคน)"
                            className="mt-1.5 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-normal leading-6 outline-none focus:border-blue-500 sm:text-sm"
                          />
                        </label>

                        <label className="min-w-0 text-xs font-semibold text-slate-700">
                          ระดับการให้คำใบ้ของ AI ในวิชานี้
                          <select
                            value={course.scaffoldingLevel || 2}
                            onChange={(e) => setCourse((c) => ({ ...c, scaffoldingLevel: Number(e.target.value) }))}
                            className="mt-1.5 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-normal sm:text-sm"
                          >
                            <option value={1}>ระดับ 1 · ถามนำอย่างเดียว (เข้มงวด)</option>
                            <option value={2}>ระดับ 2 · ถามนำ + ยกตัวอย่างเทียบ (สมดุล)</option>
                            <option value={3}>ระดับ 3 · ชี้จุดผิด + ใบ้เจาะจง (ดูแลใกล้ชิด)</option>
                          </select>
                        </label>
                        <label className="min-w-0 text-xs font-semibold text-slate-700">
                          กติกาเพิ่มเติมสำหรับ AI ในวิชานี้
                          <input
                            value={course.customRules}
                            onChange={(e) => setCourse((c) => ({ ...c, customRules: e.target.value }))}
                            maxLength={2000}
                            placeholder="เช่น ห้ามบอกสูตรลัดก่อนนักเรียนลองตั้งสมการเอง"
                            className="mt-1.5 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-normal outline-none focus:border-violet-400 sm:text-sm"
                          />
                        </label>

                        <div className="sm:col-span-2">
                          <button
                            type="submit"
                            disabled={busy}
                            className="cosmo-user-bubble w-full rounded-2xl px-4 py-3 text-sm font-bold text-white transition hover:brightness-105 disabled:opacity-50"
                          >
                            {busy ? "กำลังบันทึก…" : "บันทึกรายละเอียดรายวิชานี้"}
                          </button>
                        </div>
                      </form>

                      {/* เอกสารประกอบการเรียนของรายวิชานี้ */}
                      <div className="mt-6 border-t border-indigo-100 pt-5">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-bold text-slate-900">เอกสารประกอบการเรียนในวิชานี้ ({documents.length} ไฟล์)</h3>
                            <p className="text-xs text-slate-500">อัปโหลดสไลด์หรือชีทเรียน PDF เพื่อให้ AI ประจำวิชานี้นำไปใช้อ้างอิง</p>
                          </div>
                          <input ref={fileRef} type="file" accept="application/pdf,.pdf" multiple className="hidden" onChange={(e) => void handleUploadPdf(e)} />
                          <button
                            type="button"
                            disabled={uploading}
                            onClick={() => fileRef.current?.click()}
                            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition ${
                              uploading
                                ? "cursor-wait bg-indigo-600 text-white shadow-sm"
                                : "cosmo-action-chip"
                            }`}
                          >
                            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                            {uploading
                              ? `กำลังอัปโหลด${uploadProgress ? ` (${uploadProgress.current}/${uploadProgress.total})` : "…"}`
                              : "เพิ่มไฟล์ PDF"}
                          </button>
                        </div>

                        {uploading && (
                          <div role="status" aria-live="polite" className="mb-3 rounded-2xl border border-indigo-200 bg-indigo-50/80 p-3.5">
                            <div className="flex items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
                                <Loader2 className="h-5 w-5 animate-spin" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-extrabold text-indigo-950">
                                  กำลังอัปโหลดและให้ AI อ่านเอกสาร
                                  {uploadProgress ? ` (ไฟล์ที่ ${uploadProgress.current}/${uploadProgress.total})` : "…"}
                                </p>
                                {uploadProgress?.fileName && (
                                  <p className="mt-0.5 truncate text-xs font-semibold text-indigo-800">{uploadProgress.fileName}</p>
                                )}
                                <p className="mt-0.5 text-[11px] text-indigo-700/80">
                                  ระบบกำลังบันทึกไฟล์และสกัดเนื้อหา กรุณารอสักครู่…
                                </p>
                              </div>
                            </div>
                            <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-indigo-200/70">
                              <div
                                className="h-full animate-pulse rounded-full bg-indigo-600 transition-all duration-500"
                                style={{ width: uploadProgress ? `${Math.max(20, Math.round(((uploadProgress.current - 0.35) / uploadProgress.total) * 100))}%` : "65%" }}
                              />
                            </div>
                          </div>
                        )}

                        {documents.length === 0 ? (
                          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center text-xs text-slate-500">
                            ยังไม่มีเอกสาร PDF ในรายวิชานี้ — AI จะอ้างอิงจากขอบเขตบทเรียนและหลักสูตรแกนกลางฯ ที่กำหนดไว้
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {documents.map((doc) => (
                              <div key={doc.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
                                    <FileText className="h-4 w-4" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-semibold text-slate-800">{doc.fileName}</p>
                                    <p className="text-[10px] text-slate-400">เพิ่มเมื่อ {new Date(doc.uploadedAt).toLocaleString("th-TH")}</p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  disabled={deletingDocId === doc.id}
                                  onClick={() => void handleDeleteDocument(doc)}
                                  title="ลบเอกสารนี้"
                                  aria-label={`ลบเอกสาร ${doc.fileName}`}
                                  className="inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* การจัดการข้อมูลสิ้นปีการศึกษาตาม PDPA ข้อ 5.5 */}
                      <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50/50 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-rose-950">
                              <ShieldCheck className="h-4 w-4 text-rose-600" />
                              นโยบายจัดเก็บและทำลายข้อมูลส่วนบุคคลสิ้นปีการศึกษา (PDPA)
                            </h3>
                            <p className="mt-1 text-xs leading-5 text-rose-900/90">
                              สำหรับผู้ดูแลโรงเรียน (Admin): ลบประวัติแชตส่วนตัวของนักเรียนในห้องนี้และตัดข้อมูลระบุตัวตน
                              (Anonymize เป็น <code>STU-ANON-xxx</code>) โดยยังคงเก็บเฉพาะสถิติความเข้าใจภาพรวมของโรงเรียนไว้
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={archivingPdpa}
                              onClick={() => void handleArchiveAcademicYearPdpa()}
                              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition disabled:opacity-40 ${
                                confirmPdpaArchive
                                  ? "bg-rose-600 text-white hover:bg-rose-700"
                                  : "border border-rose-300 bg-white text-rose-700 hover:bg-rose-100"
                              }`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              {archivingPdpa
                                ? "กำลังดำเนินการ…"
                                : confirmPdpaArchive
                                  ? "กดอีกครั้งเพื่อยืนยันลบและ Anonymize"
                                  : "ปิดปีการศึกษา / ตัดข้อมูลระบุตัวตน (PDPA)"}
                            </button>
                            {confirmPdpaArchive && (
                              <button
                                type="button"
                                onClick={() => setConfirmPdpaArchive(false)}
                                className="text-xs font-semibold text-slate-500 hover:text-slate-700"
                              >
                                ยกเลิก
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </section>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* แถบเมนูล่างสไตล์แอปมือถือสำหรับหลังบ้านโรงเรียน (< lg) */}
      <nav
        aria-label="เมนูหลักมือถือหลังบ้านโรงเรียน"
        className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] backdrop-blur-md lg:hidden"
      >
        {[
          { id: "courses" as const, label: "รายวิชา", icon: BookOpen, count: classrooms.length },
          { id: "teachers" as const, label: "ครูผู้สอน", icon: UserCheck, count: schoolTeachers.length },
          { id: "students" as const, label: "นักเรียน", icon: GraduationCap, count: 0 },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => { setActiveTab(tab.id); setError(""); setNotice(""); }}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-bold transition ${
                active ? "text-teal-700" : "text-slate-500"
              }`}
            >
              <span className={`relative flex h-7 w-12 items-center justify-center rounded-full transition ${
                active ? "bg-teal-100 text-teal-800" : ""
              }`}>
                <Icon className="h-4 w-4" />
                {tab.count > 0 && (
                  <span className="absolute -right-1 -top-0.5 rounded-full bg-slate-200 px-1.5 text-[10px] font-extrabold text-slate-700">
                    {tab.count}
                  </span>
                )}
              </span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
      {loginQrModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          role="presentation"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setLoginQrModal(null); }}
        >
          <section role="dialog" aria-modal="true" className="max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center shadow-2xl sm:rounded-3xl sm:p-6">
            <div className="mb-3 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-700">
                <QrCode className="h-4 w-4" /> QR เข้าสู่ระบบสำหรับนักเรียน
              </span>
              <button type="button" onClick={() => setLoginQrModal(null)} className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100" aria-label="ปิด">
                <X className="h-4 w-4" />
              </button>
            </div>
            <h3 className="text-base font-extrabold text-slate-900">สแกน QR เพื่อเข้าสู่ระบบ Learnzy</h3>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              นักเรียนสแกนด้วยกล้องมือถือ → ป้อน PIN (ถ้า PIN ใหม่กรอกชื่อและระดับชั้น) → เลือกเข้าห้องเรียนได้เอง
            </p>
            <div className="my-4 flex justify-center">
              <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-md">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={loginQrModal.dataUrl} alt="QR Code เข้าสู่ระบบ Learnzy" className="h-56 w-56 sm:h-60 sm:w-60" />
              </div>
            </div>
            <p className="break-all text-[10px] text-slate-400">{loginQrModal.url}</p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(loginQrModal.url);
                    setNotice("คัดลอกลิงก์หน้าเข้าสู่ระบบแล้ว");
                  } catch {
                    setNotice(loginQrModal.url);
                  }
                }}
                className="cosmo-action-chip flex-1 rounded-xl py-2.5 text-xs font-bold"
              >
                คัดลอกลิงก์
              </button>
              <button
                type="button"
                onClick={() => setLoginQrModal(null)}
                className="cosmo-user-bubble flex-1 rounded-xl py-2.5 text-xs font-bold text-white"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
