"use client";

import { ChangeEvent, DragEvent, FormEvent, useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock3,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  Loader2,
  Lock,
  LockOpen,
  Paperclip,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  UserX,
  X,
} from "lucide-react";
import { apiErrorMessage, readJsonSafe } from "@/lib/apiError";
import { openBlobSafely } from "@/lib/constants";
import { useFeedback } from "@/components/FeedbackProvider";

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const FILE_TYPE_OPTIONS = ["PDF", "DOCX", "PPTX", "IMAGE", "LINK"] as const;
const SCORE_PRESETS = [10, 20, 50, 100] as const;
const AI_ETHICS_NOTICE = "AI ช่วยร่างเบื้องต้นเท่านั้น ครูเป็นผู้พิจารณาและตัดสินคะแนนขั้นสุดท้ายเสมอ";

export interface TeacherAssignmentItem {
  id: number;
  classroomId: number;
  title: string;
  description?: string;
  rubric?: string;
  maxScore: number;
  dueAt?: string | null;
  allowedFileTypes?: string;
  attachmentFileName?: string | null;
  attachmentLinkUrl?: string | null;
  hasAttachment?: boolean;
  status: "OPEN" | "CLOSED" | string;
  submissionCount?: number;
  gradedCount?: number;
  createdAt?: string;
}

export interface TeacherSubmissionItem {
  id: number;
  assignmentId: number;
  classroomId: number;
  studentId: number;
  studentName: string;
  textAnswer?: string | null;
  linkUrl?: string | null;
  fileName?: string | null;
  fileMimeType?: string | null;
  hasFile?: boolean;
  status: "SUBMITTED" | "LATE" | "GRADED" | string;
  score?: number | null;
  teacherFeedback?: string | null;
  aiDraftFeedback?: string | null;
  submittedAt?: string | null;
  gradedAt?: string | null;
}

export interface MissingStudentItem {
  studentId: number;
  studentName: string;
  gradeLevel?: string;
}

type StatusFilter = "ALL" | "OPEN" | "CLOSED";
type GradingFilter = "PENDING" | "GRADED" | "MISSING";

function isSafeHttpUrl(url?: string | null): url is string {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

function formatDateTimeTh(value?: string | null): string {
  if (!value) return "ไม่กำหนดส่ง";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" });
}

function toDatetimeLocalValue(value?: string | null): string {
  if (!value) return "";
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/.exec(value);
  return match ? match[1] : "";
}

function toLocalPresetInput(daysFromNow: number): string {
  const target = new Date();
  target.setDate(target.getDate() + daysFromNow);
  const yyyy = target.getFullYear();
  const mm = String(target.getMonth() + 1).padStart(2, "0");
  const dd = String(target.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T23:59`;
}

function parseAllowedTypes(raw?: string): string[] {
  if (!raw) return [...FILE_TYPE_OPTIONS];
  const items = raw.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  return items.length > 0 ? items : [...FILE_TYPE_OPTIONS];
}

function getDueBadge(dueAt?: string | null, isClosed = false): { label: string; toneClass: string } {
  if (!dueAt) {
    return { label: "ไม่กำหนดส่ง", toneClass: "border-slate-200 bg-slate-100 text-slate-600" };
  }
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) {
    return { label: dueAt, toneClass: "border-slate-200 bg-slate-100 text-slate-600" };
  }
  const diffMs = due.getTime() - Date.now();
  if (diffMs < 0) {
    return isClosed
      ? { label: `ครบกำหนด ${due.toLocaleDateString("th-TH", { day: "numeric", month: "short" })}`, toneClass: "border-slate-200 bg-slate-100 text-slate-600" }
      : { label: "เลยกำหนดส่ง", toneClass: "border-rose-200 bg-rose-50 text-rose-700" };
  }
  const hours = diffMs / (1000 * 60 * 60);
  if (hours <= 24) {
    return { label: "ครบกำหนดวันนี้", toneClass: "border-amber-200 bg-amber-50 text-amber-800" };
  }
  const days = Math.ceil(hours / 24);
  if (days <= 7) {
    return { label: `เหลืออีก ${days} วัน`, toneClass: "border-teal-200 bg-teal-50 text-teal-800" };
  }
  return {
    label: `ส่ง ${due.toLocaleDateString("th-TH", { day: "numeric", month: "short" })}`,
    toneClass: "border-blue-200 bg-blue-50 text-blue-700",
  };
}

function studentInitials(name: string): string {
  const clean = name.trim();
  return clean ? clean.slice(0, 2) : "นร";
}

export function TeacherAssignmentsTab({
  classroomId,
  apiUrl,
  authFetch,
}: {
  classroomId: number | null;
  apiUrl: string;
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
}) {
  const feedback = useFeedback();
  const [assignments, setAssignments] = useState<TeacherAssignmentItem[]>([]);
  const [loading, setLoading] = useState(false);

  // List filters
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [searchAssignment, setSearchAssignment] = useState("");

  // Create / edit modal state
  const [showForm, setShowForm] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [rubric, setRubric] = useState("");
  const [maxScore, setMaxScore] = useState("20");
  const [dueAt, setDueAt] = useState("");
  const [allowedTypes, setAllowedTypes] = useState<string[]>([...FILE_TYPE_OPTIONS]);
  const [attachmentLinkUrl, setAttachmentLinkUrl] = useState("");
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  // Selected assignment 2-column grading workspace state
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedAssignment, setSelectedAssignment] = useState<TeacherAssignmentItem | null>(null);
  const [submissions, setSubmissions] = useState<TeacherSubmissionItem[]>([]);
  const [missingStudents, setMissingStudents] = useState<MissingStudentItem[]>([]);
  const [loadingSubs, setLoadingSubs] = useState(false);
  const [gradingFilter, setGradingFilter] = useState<GradingFilter>("PENDING");
  const [studentQuery, setStudentQuery] = useState("");
  const [activeSubId, setActiveSubId] = useState<number | null>(null);

  // Inline grading & AI draft state keyed by submissionId
  const [gradeInputs, setGradeInputs] = useState<Record<number, { score: string; feedback: string }>>({});
  const [aiDraftingId, setAiDraftingId] = useState<number | null>(null);
  const [gradingId, setGradingId] = useState<number | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setTitle("");
    setDescription("");
    setRubric("");
    setMaxScore("20");
    setDueAt("");
    setAllowedTypes([...FILE_TYPE_OPTIONS]);
    setAttachmentLinkUrl("");
    setAttachmentFile(null);
    setShowAdvanced(false);
    setIsDragOver(false);
  };

  useEffect(() => {
    if (!showForm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowForm(false);
        resetForm();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showForm]);

  const loadAssignments = useCallback(async () => {
    if (!classroomId) {
      setAssignments([]);
      return;
    }
    setLoading(true);
    try {
      const res = await authFetch(`${apiUrl}/teacher/assignments?classroomId=${classroomId}`);
      const data = await res.json().catch(() => []);
      if (!res.ok) {
        const err = data as { message?: string; error?: string };
        throw new Error(err.message || err.error || "โหลดรายการงานที่มอบหมายไม่สำเร็จ");
      }
      setAssignments(Array.isArray(data) ? (data as TeacherAssignmentItem[]) : []);
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "โหลดรายการงานไม่สำเร็จ", apiUrl));
    } finally {
      setLoading(false);
    }
  }, [apiUrl, authFetch, classroomId, feedback]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setSelectedId(null);
      setSelectedAssignment(null);
      setSubmissions([]);
      setMissingStudents([]);
      setActiveSubId(null);
      void loadAssignments();
    });
    return () => {
      cancelled = true;
    };
  }, [loadAssignments]);

  const loadSubmissions = useCallback(async (assignmentId: number, preserveSelection = false) => {
    setSelectedId(assignmentId);
    setLoadingSubs(true);
    try {
      const res = await authFetch(`${apiUrl}/teacher/assignments/${assignmentId}/submissions`);
      const data = await readJsonSafe<{
        assignment?: TeacherAssignmentItem;
        submissions?: TeacherSubmissionItem[];
        missingStudents?: MissingStudentItem[];
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.message || data.error || "โหลดรายการส่งงานไม่สำเร็จ");
      }
      const subs = Array.isArray(data.submissions) ? data.submissions : [];
      const missing = Array.isArray(data.missingStudents) ? data.missingStudents : [];
      setSelectedAssignment(data.assignment ?? null);
      setSubmissions(subs);
      setMissingStudents(missing);
      setGradeInputs(() => {
        const next: Record<number, { score: string; feedback: string }> = {};
        for (const s of subs) {
          next[s.id] = {
            score: s.score !== null && s.score !== undefined ? String(s.score) : "",
            feedback: s.teacherFeedback || "",
          };
        }
        return next;
      });

      if (!preserveSelection) {
        setStudentQuery("");
        const pendingSubs = subs.filter((s) => s.status !== "GRADED");
        const gradedSubs = subs.filter((s) => s.status === "GRADED");
        if (pendingSubs.length > 0) {
          setGradingFilter("PENDING");
          setActiveSubId(pendingSubs[0].id);
        } else if (gradedSubs.length > 0) {
          setGradingFilter("GRADED");
          setActiveSubId(gradedSubs[0].id);
        } else if (missing.length > 0) {
          setGradingFilter("MISSING");
          setActiveSubId(null);
        } else {
          setGradingFilter("PENDING");
          setActiveSubId(null);
        }
      }
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "โหลดข้อมูลการส่งงานไม่สำเร็จ", apiUrl));
    } finally {
      setLoadingSubs(false);
    }
  }, [apiUrl, authFetch, feedback]);

  const acceptFile = (file: File | null) => {
    if (!file) {
      setAttachmentFile(null);
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      feedback.error("ขนาดไฟล์แนบต้องไม่เกิน 15 MB");
      return;
    }
    setAttachmentFile(file);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] || null;
    acceptFile(file);
    event.target.value = "";
  };

  const handleDropFile = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsDragOver(false);
    acceptFile(event.dataTransfer.files?.[0] || null);
  };

  const toggleAllowedType = (type: string) => {
    setAllowedTypes((prev) =>
      prev.includes(type) ? prev.filter((item) => item !== type) : [...prev, type],
    );
  };

  const openCreateModal = () => {
    resetForm();
    setShowForm(true);
  };

  const openEditForm = (item: TeacherAssignmentItem) => {
    const parsedTypes = parseAllowedTypes(item.allowedFileTypes);
    const hasCustomAdvanced = Boolean(
      item.rubric?.trim() ||
      item.attachmentLinkUrl?.trim() ||
      parsedTypes.length !== FILE_TYPE_OPTIONS.length,
    );
    setEditingId(item.id);
    setTitle(item.title || "");
    setDescription(item.description || "");
    setRubric(item.rubric || "");
    setMaxScore(String(item.maxScore ?? 100));
    setDueAt(toDatetimeLocalValue(item.dueAt));
    setAllowedTypes(parsedTypes);
    setAttachmentLinkUrl(item.attachmentLinkUrl || "");
    setAttachmentFile(null);
    setShowAdvanced(hasCustomAdvanced);
    setShowForm(true);
  };

  const handleSubmitForm = async (event: FormEvent) => {
    event.preventDefault();
    if (!classroomId || saving) return;
    if (!title.trim()) {
      feedback.warning("กรุณาระบุชื่องานที่มอบหมาย");
      return;
    }
    const parsedMax = Number(maxScore);
    if (!Number.isFinite(parsedMax) || parsedMax <= 0) {
      feedback.warning("คะแนนเต็มต้องมากกว่า 0");
      return;
    }
    if (attachmentLinkUrl.trim() && !isSafeHttpUrl(attachmentLinkUrl)) {
      feedback.warning("ลิงก์แนบต้องขึ้นต้นด้วย http:// หรือ https://");
      return;
    }
    if (allowedTypes.length === 0) {
      feedback.warning("กรุณาเลือกประเภทไฟล์ที่อนุญาตอย่างน้อย 1 ประเภท");
      return;
    }

    setSaving(true);
    try {
      const normalizedDueAt = dueAt.trim() ? (dueAt.trim().length === 16 ? `${dueAt.trim()}:00` : dueAt.trim()) : "";
      const typesCsv = allowedTypes.join(",");

      if (editingId) {
        const current = assignments.find((a) => a.id === editingId) ?? selectedAssignment;
        const res = await authFetch(`${apiUrl}/teacher/assignments/${editingId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim(),
            rubric: rubric.trim(),
            maxScore: Math.round(parsedMax),
            dueAt: normalizedDueAt || null,
            allowedFileTypes: typesCsv,
            attachmentLinkUrl: attachmentLinkUrl.trim() || null,
            status: current?.status || "OPEN",
          }),
        });
        const data = await readJsonSafe<{ message?: string; error?: string }>(res);
        if (!res.ok) throw new Error(data.message || data.error || "แก้ไขงานไม่สำเร็จ");
        feedback.success("บันทึกการแก้ไขงานเรียบร้อยแล้ว");
      } else {
        const formData = new FormData();
        formData.append("classroomId", String(classroomId));
        formData.append("title", title.trim());
        formData.append("description", description.trim());
        formData.append("rubric", rubric.trim());
        formData.append("maxScore", String(Math.round(parsedMax)));
        if (normalizedDueAt) formData.append("dueAt", normalizedDueAt);
        formData.append("allowedFileTypes", typesCsv);
        if (attachmentLinkUrl.trim()) formData.append("attachmentLinkUrl", attachmentLinkUrl.trim());
        if (attachmentFile) formData.append("file", attachmentFile);

        const res = await authFetch(`${apiUrl}/teacher/assignments`, {
          method: "POST",
          body: formData,
        });
        const data = await readJsonSafe<{ message?: string; error?: string }>(res);
        if (!res.ok) throw new Error(data.message || data.error || "สร้างงานไม่สำเร็จ");
        feedback.success("มอบหมายงานใหม่เรียบร้อยแล้ว");
      }

      const editedTarget = editingId;
      resetForm();
      setShowForm(false);
      await loadAssignments();
      if (editedTarget && selectedId === editedTarget) {
        await loadSubmissions(editedTarget, true);
      }
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "บันทึกงานไม่สำเร็จ", apiUrl));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (item: TeacherAssignmentItem) => {
    const nextStatus = item.status === "CLOSED" ? "OPEN" : "CLOSED";
    try {
      const res = await authFetch(`${apiUrl}/teacher/assignments/${item.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: item.title,
          description: item.description || "",
          rubric: item.rubric || "",
          maxScore: item.maxScore,
          dueAt: item.dueAt || null,
          allowedFileTypes: item.allowedFileTypes || FILE_TYPE_OPTIONS.join(","),
          attachmentLinkUrl: item.attachmentLinkUrl || null,
          status: nextStatus,
        }),
      });
      const data = await readJsonSafe<{ message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "เปลี่ยนสถานะงานไม่สำเร็จ");
      feedback.success(nextStatus === "CLOSED" ? "ปิดรับงานแล้ว" : "เปิดรับงานอีกครั้งแล้ว");
      await loadAssignments();
      if (selectedId === item.id) await loadSubmissions(item.id, true);
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "เปลี่ยนสถานะงานไม่สำเร็จ", apiUrl));
    }
  };

  const handleDeleteAssignment = async (item: TeacherAssignmentItem) => {
    const ok = await feedback.confirm({
      title: `ลบงาน "${item.title}"?`,
      description: "การลบงานจะลบรายการส่งงานและคะแนนของนักเรียนในงานนี้ทั้งหมด",
      confirmLabel: "ลบงานนี้",
      tone: "danger",
    });
    if (!ok) return;

    try {
      const res = await authFetch(`${apiUrl}/teacher/assignments/${item.id}`, { method: "DELETE" });
      const data = await readJsonSafe<{ message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "ลบงานไม่สำเร็จ");
      feedback.success("ลบงานที่มอบหมายแล้ว");
      if (selectedId === item.id) {
        setSelectedId(null);
        setSelectedAssignment(null);
        setSubmissions([]);
        setMissingStudents([]);
        setActiveSubId(null);
      }
      await loadAssignments();
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "ลบงานไม่สำเร็จ", apiUrl));
    }
  };

  const handleDownloadBlob = async (url: string, fileName: string, key: string, forceDownload = false) => {
    setDownloadingKey(key);
    try {
      const res = await authFetch(url);
      if (!res.ok) {
        const err = await readJsonSafe<{ message?: string; error?: string }>(res);
        throw new Error(err.message || err.error || "ดาวน์โหลดไฟล์ไม่สำเร็จ");
      }
      const blob = await res.blob();
      openBlobSafely(blob, fileName, forceDownload);
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "เปิดไฟล์ไม่สำเร็จ", apiUrl));
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleAiDraft = async (submissionId: number) => {
    setAiDraftingId(submissionId);
    try {
      const res = await authFetch(`${apiUrl}/teacher/assignments/submissions/${submissionId}/ai-draft`, {
        method: "POST",
      });
      const data = await readJsonSafe<{ aiDraftFeedback?: string; message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "ร่างฟีดแบ็กไม่สำเร็จ");
      const draft = data.aiDraftFeedback || "";
      setSubmissions((prev) =>
        prev.map((s) => (s.id === submissionId ? { ...s, aiDraftFeedback: draft } : s)),
      );
      setGradeInputs((prev) => {
        const current = prev[submissionId] || { score: "", feedback: "" };
        return {
          ...prev,
          [submissionId]: {
            score: current.score,
            feedback: current.feedback.trim() ? current.feedback : draft,
          },
        };
      });
      feedback.info("สร้างร่างฟีดแบ็กจาก AI แล้ว กรุณาตรวจสอบและปรับแก้ก่อนให้คะแนน");
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "ร่างฟีดแบ็กไม่สำเร็จ", apiUrl));
    } finally {
      setAiDraftingId(null);
    }
  };

  const handleGradeSubmission = async (sub: TeacherSubmissionItem, advanceToNext = false) => {
    const input = gradeInputs[sub.id] || { score: "", feedback: "" };
    const max = selectedAssignment?.maxScore ?? 100;
    const scoreNum = Number(input.score);
    if (input.score.trim() === "" || !Number.isFinite(scoreNum) || scoreNum < 0 || scoreNum > max) {
      feedback.warning(`กรุณากรอกคะแนนระหว่าง 0 ถึง ${max}`);
      return;
    }

    setGradingId(sub.id);
    try {
      const res = await authFetch(`${apiUrl}/teacher/assignments/submissions/${sub.id}/grade`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          score: Math.round(scoreNum),
          teacherFeedback: input.feedback.trim(),
        }),
      });
      const data = await readJsonSafe<TeacherSubmissionItem & { message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "บันทึกคะแนนไม่สำเร็จ");
      const updatedList = submissions.map((s) => (s.id === sub.id ? { ...s, ...data } : s));
      setSubmissions(updatedList);
      feedback.success(`บันทึกคะแนนของ ${sub.studentName} เรียบร้อยแล้ว`);
      await loadAssignments();

      if (advanceToNext) {
        const remainingPending = updatedList.filter((s) => s.status !== "GRADED" && s.id !== sub.id);
        if (remainingPending.length > 0) {
          setGradingFilter("PENDING");
          setActiveSubId(remainingPending[0].id);
        } else {
          feedback.info("ตรวจงานที่ส่งครบทุกคนแล้ว!");
        }
      }
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "บันทึกคะแนนไม่สำเร็จ", apiUrl));
    } finally {
      setGradingId(null);
    }
  };

  if (!classroomId) {
    return (
      <section className="cosmo-card rounded-3xl p-6 text-center text-sm text-slate-600">
        กรุณาเลือกห้องเรียนด้านบนก่อนจัดการงานที่มอบหมาย
      </section>
    );
  }

  // Overview KPI & filtering
  const openAssignmentsCount = assignments.filter((a) => a.status !== "CLOSED").length;
  const totalPendingGrading = assignments.reduce(
    (sum, a) => sum + Math.max(0, (a.submissionCount ?? 0) - (a.gradedCount ?? 0)),
    0,
  );
  const fullyGradedAssignmentsCount = assignments.filter(
    (a) => (a.submissionCount ?? 0) > 0 && (a.gradedCount ?? 0) >= (a.submissionCount ?? 0),
  ).length;

  const filteredAssignments = assignments.filter((item) => {
    if (statusFilter === "OPEN" && item.status === "CLOSED") return false;
    if (statusFilter === "CLOSED" && item.status !== "CLOSED") return false;
    if (searchAssignment.trim()) {
      const q = searchAssignment.trim().toLowerCase();
      return item.title.toLowerCase().includes(q) || (item.description || "").toLowerCase().includes(q);
    }
    return true;
  });

  // Grading workspace derived slices
  const pendingSubs = submissions.filter((s) => s.status !== "GRADED");
  const gradedSubs = submissions.filter((s) => s.status === "GRADED");
  const lateCount = submissions.filter((s) => s.status === "LATE").length;
  const queryLower = studentQuery.trim().toLowerCase();

  const visibleSubs = (gradingFilter === "GRADED" ? gradedSubs : pendingSubs).filter((s) =>
    !queryLower || s.studentName.toLowerCase().includes(queryLower),
  );
  const visibleMissing = missingStudents.filter((m) =>
    !queryLower || m.studentName.toLowerCase().includes(queryLower),
  );
  const activeSub =
    gradingFilter === "MISSING"
      ? null
      : submissions.find((s) => s.id === activeSubId) ?? visibleSubs[0] ?? null;

  return (
    <div className="space-y-4">
      {selectedId === null ? (
        /* ==================== VIEW 1: CLEAN OVERVIEW LIST ==================== */
        <section className="cosmo-card rounded-3xl p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 sm:text-lg">
                <ClipboardList className="h-5 w-5 text-teal-600" />
                มอบหมายงาน & ตรวจงานนักเรียน
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                ดูสถานะงานทั้งห้องและคลิกเข้าตรวจทีละคนได้อย่างรวดเร็ว
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-teal-700"
            >
              <Plus className="h-4 w-4" />
              สร้างงานใหม่
            </button>
          </div>

          {/* 3 Glanceable KPI Chips */}
          <div className="mt-4 grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl border border-teal-200 bg-teal-50/70 px-3 py-2.5">
              <p className="text-[11px] font-bold text-teal-800">เปิดรับงานอยู่</p>
              <p className="mt-0.5 text-lg font-extrabold text-teal-950">{openAssignmentsCount} <span className="text-xs font-semibold">งาน</span></p>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50/80 px-3 py-2.5">
              <p className="text-[11px] font-bold text-amber-800">รอตรวจทั้งหมด</p>
              <p className="mt-0.5 text-lg font-extrabold text-amber-950">{totalPendingGrading} <span className="text-xs font-semibold">ชิ้น</span></p>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5">
              <p className="text-[11px] font-bold text-emerald-800">ตรวจครบแล้ว</p>
              <p className="mt-0.5 text-lg font-extrabold text-emerald-950">{fullyGradedAssignmentsCount} <span className="text-xs font-semibold">งาน</span></p>
            </div>
          </div>

          {/* Filter Pills + Search */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs">
              {([
                { key: "ALL", label: `ทั้งหมด (${assignments.length})` },
                { key: "OPEN", label: `เปิดรับ (${openAssignmentsCount})` },
                { key: "CLOSED", label: `ปิดรับ (${assignments.length - openAssignmentsCount})` },
              ] as const).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`rounded-lg px-3 py-1.5 font-bold transition ${
                    statusFilter === tab.key
                      ? "bg-white text-teal-700 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchAssignment}
                onChange={(e) => setSearchAssignment(e.target.value)}
                placeholder="ค้นหาชื่องาน..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-8 text-xs text-slate-900 outline-none focus:border-teal-500"
              />
            </div>
          </div>

          {/* Assignments List */}
          <div className="mt-4">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> กำลังโหลดรายการงาน…
              </div>
            ) : filteredAssignments.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
                <p className="text-sm font-bold text-slate-700">
                  {assignments.length === 0 ? "ยังไม่มีงานที่มอบหมายในห้องเรียนนี้" : "ไม่พบงานที่ตรงกับตัวกรอง"}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {assignments.length === 0
                    ? "กดปุ่ม \"+ สร้างงานใหม่\" เพื่อสั่งการบ้านหรือใบงานแรก"
                    : "ลองเปลี่ยนตัวกรองสถานะหรือคำค้นหา"}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredAssignments.map((item) => {
                  const isClosed = item.status === "CLOSED";
                  const subCount = item.submissionCount ?? 0;
                  const graded = item.gradedCount ?? 0;
                  const pending = Math.max(0, subCount - graded);
                  const gradedPct = subCount > 0 ? Math.min(100, Math.round((graded * 100) / subCount)) : 0;
                  const dueBadge = getDueBadge(item.dueAt, isClosed);

                  return (
                    <article
                      key={item.id}
                      onClick={() => void loadSubmissions(item.id)}
                      className="group cursor-pointer rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-teal-300 hover:shadow-sm"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-teal-700">
                              {item.title}
                            </h3>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                isClosed
                                  ? "border-slate-300 bg-slate-100 text-slate-600"
                                  : "border-emerald-200 bg-emerald-50 text-emerald-700"
                              }`}
                            >
                              {isClosed ? "ปิดรับงาน" : "เปิดรับงาน"}
                            </span>
                            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${dueBadge.toneClass}`}>
                              <Clock3 className="h-3 w-3" />
                              {dueBadge.label}
                            </span>
                            <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                              เต็ม {item.maxScore}
                            </span>
                          </div>

                          {item.description && (
                            <p className="mt-1 line-clamp-1 text-xs text-slate-500">{item.description}</p>
                          )}

                          <div className="mt-2.5 flex flex-wrap items-center gap-3">
                            <div className="flex min-w-[140px] max-w-xs flex-1 items-center gap-2">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className={`h-full rounded-full transition-all ${gradedPct === 100 && subCount > 0 ? "bg-emerald-500" : "bg-teal-500"}`}
                                  style={{ width: `${gradedPct}%` }}
                                />
                              </div>
                              <span className="text-[11px] font-semibold text-slate-600">
                                ส่ง {subCount} · ตรวจ {graded}/{subCount}
                              </span>
                            </div>
                            {pending > 0 && (
                              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-extrabold text-amber-800">
                                รอตรวจ {pending} ชิ้น
                              </span>
                            )}
                          </div>
                        </div>

                        <div
                          className="flex shrink-0 items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => void loadSubmissions(item.id)}
                            className="inline-flex items-center gap-1 rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-teal-700"
                          >
                            ตรวจงาน <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditForm(item)}
                            title="แก้ไขงาน"
                            aria-label="แก้ไขงาน"
                            className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleStatus(item)}
                            title={isClosed ? "เปิดรับงาน" : "ปิดรับงาน"}
                            aria-label={isClosed ? "เปิดรับงาน" : "ปิดรับงาน"}
                            className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                          >
                            {isClosed ? <LockOpen className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteAssignment(item)}
                            title="ลบงาน"
                            aria-label="ลบงาน"
                            className="rounded-xl border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      ) : (
        /* ==================== VIEW 2: FOCUSED 2-COLUMN GRADING WORKSPACE ==================== */
        <section className="cosmo-card rounded-3xl p-4 sm:p-6">
          {loadingSubs ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> กำลังเปิดห้องตรวจงาน…
            </div>
          ) : (
            <div className="space-y-4">
              {/* Top Bar */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(null);
                      setActiveSubId(null);
                    }}
                    className="mb-2 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    กลับรายการงาน
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-extrabold text-slate-900 sm:text-lg">
                      {selectedAssignment?.title || `งาน #${selectedId}`}
                    </h2>
                    {selectedAssignment && (
                      <>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                            selectedAssignment.status === "CLOSED"
                              ? "border-slate-300 bg-slate-100 text-slate-600"
                              : "border-emerald-200 bg-emerald-50 text-emerald-700"
                          }`}
                        >
                          {selectedAssignment.status === "CLOSED" ? "ปิดรับงาน" : "เปิดรับงาน"}
                        </span>
                        <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                          เต็ม {selectedAssignment.maxScore} คะแนน
                        </span>
                        <span className="text-[11px] text-slate-500">
                          กำหนดส่ง: {formatDateTimeTh(selectedAssignment.dueAt)}
                        </span>
                      </>
                    )}
                  </div>
                  {selectedAssignment?.rubric && (
                    <p className="mt-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600">
                      <strong className="text-slate-800">Rubric:</strong> {selectedAssignment.rubric}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(selectedAssignment?.hasAttachment || selectedAssignment?.attachmentFileName) && (
                      <button
                        type="button"
                        disabled={downloadingKey === `assign-${selectedId}`}
                        onClick={() =>
                          void handleDownloadBlob(
                            `${apiUrl}/assignments/${selectedId}/attachment`,
                            selectedAssignment?.attachmentFileName || "assignment-attachment",
                            `assign-${selectedId}`,
                            true,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
                      >
                        <Download className="h-3 w-3" />
                        {selectedAssignment?.attachmentFileName || "ดาวน์โหลดไฟล์ใบงาน"}
                      </button>
                    )}
                    {isSafeHttpUrl(selectedAssignment?.attachmentLinkUrl) && (
                      <a
                        href={selectedAssignment.attachmentLinkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <ExternalLink className="h-3 w-3" /> เปิดลิงก์ใบงาน
                      </a>
                    )}
                  </div>
                </div>

                {selectedAssignment && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditForm(selectedAssignment)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" /> แก้ไข
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleStatus(selectedAssignment)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      {selectedAssignment.status === "CLOSED" ? (
                        <><LockOpen className="h-3.5 w-3.5" /> เปิดรับ</>
                      ) : (
                        <><Lock className="h-3.5 w-3.5" /> ปิดรับ</>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* 4-Stat Compact Strip */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-center">
                  <p className="text-[11px] font-bold text-amber-800">รอตรวจ</p>
                  <p className="text-base font-extrabold text-amber-950">{pendingSubs.length}</p>
                </div>
                <div className="rounded-xl border border-orange-200 bg-orange-50/70 px-3 py-2 text-center">
                  <p className="text-[11px] font-bold text-orange-800">ส่งช้า</p>
                  <p className="text-base font-extrabold text-orange-950">{lateCount}</p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-center">
                  <p className="text-[11px] font-bold text-emerald-800">ตรวจแล้ว</p>
                  <p className="text-base font-extrabold text-emerald-950">{gradedSubs.length}</p>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 text-center">
                  <p className="text-[11px] font-bold text-rose-800">ยังไม่ส่ง</p>
                  <p className="text-base font-extrabold text-rose-950">{missingStudents.length}</p>
                </div>
              </div>

              {/* Split 2-Column Workspace */}
              <div className="grid gap-4 lg:grid-cols-12">
                {/* Left Column: Filter Tabs + Search + Student List */}
                <aside className="flex flex-col rounded-2xl border border-slate-200 bg-slate-50/70 p-3 lg:col-span-4">
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/70 p-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setGradingFilter("PENDING");
                        setActiveSubId(pendingSubs[0]?.id ?? null);
                      }}
                      className={`rounded-lg py-1.5 font-bold transition ${
                        gradingFilter === "PENDING" ? "bg-white text-amber-800 shadow-xs" : "text-slate-600"
                      }`}
                    >
                      รอตรวจ ({pendingSubs.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGradingFilter("GRADED");
                        setActiveSubId(gradedSubs[0]?.id ?? null);
                      }}
                      className={`rounded-lg py-1.5 font-bold transition ${
                        gradingFilter === "GRADED" ? "bg-white text-emerald-700 shadow-xs" : "text-slate-600"
                      }`}
                    >
                      ตรวจแล้ว ({gradedSubs.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGradingFilter("MISSING");
                        setActiveSubId(null);
                      }}
                      className={`rounded-lg py-1.5 font-bold transition ${
                        gradingFilter === "MISSING" ? "bg-white text-rose-700 shadow-xs" : "text-slate-600"
                      }`}
                    >
                      ยังไม่ส่ง ({missingStudents.length})
                    </button>
                  </div>

                  <div className="relative mt-2.5">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={studentQuery}
                      onChange={(e) => setStudentQuery(e.target.value)}
                      placeholder="ค้นหาชื่อนักเรียน..."
                      className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 outline-none focus:border-teal-500"
                    />
                  </div>

                  <div className="mt-2.5 max-h-[460px] space-y-1.5 overflow-y-auto pr-0.5">
                    {gradingFilter === "MISSING" ? (
                      visibleMissing.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-500">ไม่มีรายชื่อนักเรียนที่ค้างส่ง</p>
                      ) : (
                        visibleMissing.map((st) => (
                          <div
                            key={st.studentId}
                            className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-rose-100 text-[10px] font-extrabold text-rose-700">
                                {studentInitials(st.studentName)}
                              </span>
                              <span className="truncate font-bold text-slate-800">{st.studentName}</span>
                            </div>
                            {st.gradeLevel && (
                              <span className="shrink-0 text-[10px] text-slate-500">{st.gradeLevel}</span>
                            )}
                          </div>
                        ))
                      )
                    ) : visibleSubs.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500">
                        {gradingFilter === "PENDING" ? "ไม่มีงานรอตรวจแล้ว" : "ยังไม่มีงานที่ตรวจแล้ว"}
                      </p>
                    ) : (
                      visibleSubs.map((sub) => {
                        const selected = activeSub?.id === sub.id;
                        const badgeText =
                          sub.status === "GRADED"
                            ? `${sub.score ?? 0}/${selectedAssignment?.maxScore ?? 100}`
                            : sub.status === "LATE"
                              ? "ส่งช้า"
                              : "รอตรวจ";
                        const badgeTone =
                          sub.status === "GRADED"
                            ? "bg-emerald-100 text-emerald-800"
                            : sub.status === "LATE"
                              ? "bg-amber-100 text-amber-900"
                              : "bg-blue-100 text-blue-800";
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => setActiveSubId(sub.id)}
                            className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                              selected
                                ? "border-teal-500 bg-white shadow-xs ring-1 ring-teal-500/30"
                                : "border-slate-200 bg-white/80 hover:border-teal-200 hover:bg-white"
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold ${
                                  selected ? "bg-teal-600 text-white" : "bg-slate-200 text-slate-700"
                                }`}
                              >
                                {studentInitials(sub.studentName)}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate font-bold text-slate-900">{sub.studentName}</p>
                                <p className="truncate text-[10px] text-slate-500">
                                  {formatDateTimeTh(sub.submittedAt)}
                                </p>
                              </div>
                            </div>
                            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeTone}`}>
                              {badgeText}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </aside>

                {/* Right Column: Active Submission + Grading Area */}
                <div className="lg:col-span-8">
                  {gradingFilter === "MISSING" ? (
                    <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-5">
                      <h3 className="flex items-center gap-2 text-sm font-extrabold text-rose-900">
                        <UserX className="h-4 w-4 text-rose-600" />
                        นักเรียนที่ยังไม่ส่งงานนี้ ({missingStudents.length} คน)
                      </h3>
                      {missingStudents.length === 0 ? (
                        <p className="mt-2 text-xs text-emerald-700 font-semibold">
                          นักเรียนส่งงานครบทุกคนแล้ว!
                        </p>
                      ) : (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {missingStudents.map((st) => (
                            <span
                              key={st.studentId}
                              className="rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-900"
                            >
                              {st.studentName}
                              {st.gradeLevel ? ` (${st.gradeLevel})` : ""}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : !activeSub ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-10 text-center">
                      <p className="text-sm font-bold text-slate-700">เลือกชื่อนักเรียนด้านซ้ายเพื่อดูงานและให้คะแนน</p>
                      <p className="mt-1 text-xs text-slate-500">
                        งานที่ส่งเข้ามาจะแสดงข้อความ ไฟล์แนบ และช่องตรวจให้คะแนนที่นี่
                      </p>
                    </div>
                  ) : (
                    (() => {
                      const sub = activeSub;
                      const max = selectedAssignment?.maxScore ?? 100;
                      const gradeInput = gradeInputs[sub.id] || { score: "", feedback: "" };
                      const hasFile = Boolean(sub.fileName || sub.hasFile);
                      const hasNextPending = pendingSubs.some((s) => s.id !== sub.id);
                      const quickScores = [
                        { label: `เต็ม ${max}`, value: max },
                        { label: `80% (${Math.round(max * 0.8)})`, value: Math.round(max * 0.8) },
                        { label: `60% (${Math.round(max * 0.6)})`, value: Math.round(max * 0.6) },
                      ];

                      return (
                        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                          {/* Student Header */}
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                            <div>
                              <h3 className="text-base font-extrabold text-slate-900">{sub.studentName}</h3>
                              <p className="text-[11px] text-slate-500">
                                ส่งเมื่อ {formatDateTimeTh(sub.submittedAt)}
                                {sub.gradedAt ? ` · ตรวจเมื่อ ${formatDateTimeTh(sub.gradedAt)}` : ""}
                              </p>
                            </div>
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                                sub.status === "GRADED"
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                  : sub.status === "LATE"
                                    ? "border-amber-200 bg-amber-50 text-amber-800"
                                    : "border-blue-200 bg-blue-50 text-blue-700"
                              }`}
                            >
                              {sub.status === "GRADED"
                                ? `ตรวจแล้ว ${sub.score ?? 0}/${max}`
                                : sub.status === "LATE"
                                  ? "ส่งช้า"
                                  : "รอตรวจ"}
                            </span>
                          </div>

                          {/* Submitted Work Content */}
                          <div className="space-y-2.5">
                            {sub.textAnswer && (
                              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-5 whitespace-pre-wrap text-slate-800">
                                {sub.textAnswer}
                              </div>
                            )}
                            {!sub.textAnswer && !hasFile && !isSafeHttpUrl(sub.linkUrl) && (
                              <p className="text-xs text-slate-500">ไม่มีข้อความหรือไฟล์แนบ</p>
                            )}
                            <div className="flex flex-wrap gap-2">
                              {hasFile && (
                                <>
                                  <button
                                    type="button"
                                    disabled={downloadingKey === `sub-view-${sub.id}`}
                                    onClick={() =>
                                      void handleDownloadBlob(
                                        `${apiUrl}/assignments/submissions/${sub.id}/file`,
                                        sub.fileName || `submission-${sub.id}`,
                                        `sub-view-${sub.id}`,
                                        false,
                                      )
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100"
                                  >
                                    <FileText className="h-3.5 w-3.5" />
                                    เปิดดูไฟล์ ({sub.fileName || "ไฟล์แนบ"})
                                  </button>
                                  <button
                                    type="button"
                                    disabled={downloadingKey === `sub-dl-${sub.id}`}
                                    onClick={() =>
                                      void handleDownloadBlob(
                                        `${apiUrl}/assignments/submissions/${sub.id}/file`,
                                        sub.fileName || `submission-${sub.id}`,
                                        `sub-dl-${sub.id}`,
                                        true,
                                      )
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                                  >
                                    <Download className="h-3.5 w-3.5" /> ดาวน์โหลด
                                  </button>
                                </>
                              )}
                              {isSafeHttpUrl(sub.linkUrl) && (
                                <a
                                  href={sub.linkUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-100"
                                >
                                  <Paperclip className="h-3.5 w-3.5" /> เปิดลิงก์งานที่ส่ง <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          </div>

                          {/* AI Draft Preview if generated */}
                          {sub.aiDraftFeedback && (
                            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-bold text-indigo-900">ร่างฟีดแบ็กจาก AI</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setGradeInputs((prev) => ({
                                      ...prev,
                                      [sub.id]: {
                                        score: prev[sub.id]?.score ?? "",
                                        feedback: sub.aiDraftFeedback || "",
                                      },
                                    }))
                                  }
                                  className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-indigo-700"
                                >
                                  นำไปใช้ในช่องความเห็น
                                </button>
                              </div>
                              <p className="mt-1.5 whitespace-pre-wrap text-slate-700">{sub.aiDraftFeedback}</p>
                            </div>
                          )}

                          {/* Grading Form */}
                          <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
                            <div className="flex flex-wrap items-end justify-between gap-2">
                              <div>
                                <label className="mb-1 block text-xs font-bold text-slate-700">
                                  คะแนน (เต็ม {max})
                                </label>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <input
                                    type="number"
                                    min={0}
                                    max={max}
                                    value={gradeInput.score}
                                    onChange={(e) =>
                                      setGradeInputs((prev) => ({
                                        ...prev,
                                        [sub.id]: {
                                          score: e.target.value,
                                          feedback: prev[sub.id]?.feedback ?? "",
                                        },
                                      }))
                                    }
                                    className="w-24 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-extrabold text-slate-900 outline-none focus:border-teal-500"
                                  />
                                  {quickScores.map((preset) => (
                                    <button
                                      key={preset.label}
                                      type="button"
                                      onClick={() =>
                                        setGradeInputs((prev) => ({
                                          ...prev,
                                          [sub.id]: {
                                            score: String(preset.value),
                                            feedback: prev[sub.id]?.feedback ?? "",
                                          },
                                        }))
                                      }
                                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
                                    >
                                      {preset.label}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              <button
                                type="button"
                                disabled={aiDraftingId === sub.id}
                                onClick={() => void handleAiDraft(sub.id)}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                              >
                                {aiDraftingId === sub.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="h-3.5 w-3.5" />
                                )}
                                AI ร่างฟีดแบ็ก
                              </button>
                            </div>

                            <div>
                              <label className="mb-1 block text-xs font-bold text-slate-700">
                                ความเห็นจากครูผู้สอน
                              </label>
                              <textarea
                                rows={3}
                                value={gradeInput.feedback}
                                onChange={(e) =>
                                  setGradeInputs((prev) => ({
                                    ...prev,
                                    [sub.id]: {
                                      score: prev[sub.id]?.score ?? "",
                                      feedback: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="เขียนคำแนะนำ จุดที่ทำได้ดี และจุดที่ควรปรับปรุง..."
                                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-teal-500"
                              />
                              <p className="mt-1 text-[10px] text-slate-500">{AI_ETHICS_NOTICE}</p>
                            </div>

                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <button
                                type="button"
                                disabled={gradingId === sub.id}
                                onClick={() => void handleGradeSubmission(sub, false)}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-white px-3.5 py-2 text-xs font-bold text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                              >
                                {gradingId === sub.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                )}
                                บันทึกคะแนน
                              </button>
                              {hasNextPending && (
                                <button
                                  type="button"
                                  disabled={gradingId === sub.id}
                                  onClick={() => void handleGradeSubmission(sub, true)}
                                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                                >
                                  บันทึก &amp; ไปคนถัดไป <ArrowRight className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })()
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ==================== CREATE / EDIT ASSIGNMENT MODAL ==================== */}
      {showForm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="assignment-form-title"
          className="animate-modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setShowForm(false);
              resetForm();
            }
          }}
        >
          <form
            onSubmit={handleSubmitForm}
            className="animate-modal-pop flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-3xl"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 id="assignment-form-title" className="text-base font-extrabold text-slate-900">
                  {editingId ? "แก้ไขงานที่มอบหมาย" : "สร้างงานที่มอบหมายใหม่"}
                </h3>
                <p className="text-[11px] text-slate-500">กรอก 4 ช่องหลักเพื่อประกาศงานได้ทันที</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  resetForm();
                }}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="ปิด"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
              {/* 1. Title */}
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">ชื่องาน *</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={200}
                  required
                  placeholder="เช่น แบบฝึกหัดเรื่องสมการเชิงเส้น"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-teal-500"
                />
              </div>

              {/* 2. Description */}
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">คำชี้แจง / โจทย์</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="อธิบายสิ่งที่นักเรียนต้องทำและส่ง"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs leading-5 text-slate-900 outline-none focus:border-teal-500"
                />
              </div>

              {/* 3. Max Score + Quick Chips */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">คะแนนเต็ม *</label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={maxScore}
                    onChange={(e) => setMaxScore(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:border-teal-500"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {SCORE_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setMaxScore(String(preset))}
                        className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold transition ${
                          maxScore === String(preset)
                            ? "border-teal-400 bg-teal-50 text-teal-800"
                            : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 4. Due Date + Quick Chips */}
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">กำหนดส่ง (วัน-เวลา)</label>
                  <input
                    type="datetime-local"
                    value={dueAt}
                    onChange={(e) => setDueAt(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-teal-500"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {[
                      { label: "พรุ่งนี้ 23:59", days: 1 },
                      { label: "+3 วัน", days: 3 },
                      { label: "+7 วัน", days: 7 },
                    ].map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setDueAt(toLocalPresetInput(opt.days))}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
                      >
                        {opt.label}
                      </button>
                    ))}
                    {dueAt && (
                      <button
                        type="button"
                        onClick={() => setDueAt("")}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-500 hover:bg-slate-100"
                      >
                        ไม่กำหนด
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Collapsible Advanced Options */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-bold text-slate-700 hover:text-teal-700"
                >
                  <span>ตัวเลือกเพิ่มเติม (Rubric, แนบไฟล์/ลิงก์, ชนิดไฟล์)</span>
                  {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>

                {showAdvanced && (
                  <div className="space-y-3 border-t border-slate-200/80 px-4 py-3">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">เกณฑ์การให้คะแนน (Rubric)</label>
                      <textarea
                        rows={2}
                        value={rubric}
                        onChange={(e) => setRubric(e.target.value)}
                        placeholder="เช่น ความถูกต้อง 60%, แสดงวิธีทำครบถ้วน 40%"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                      />
                    </div>

                    <div>
                      <span className="mb-1.5 block text-xs font-bold text-slate-700">ประเภทไฟล์/ลิงก์ที่รับ</span>
                      <div className="flex flex-wrap gap-1.5">
                        {FILE_TYPE_OPTIONS.map((type) => {
                          const active = allowedTypes.includes(type);
                          return (
                            <button
                              key={type}
                              type="button"
                              onClick={() => toggleAllowedType(type)}
                              className={`rounded-xl border px-3 py-1 text-[11px] font-bold transition ${
                                active
                                  ? "border-teal-300 bg-teal-50 text-teal-800"
                                  : "border-slate-200 bg-white text-slate-500"
                              }`}
                            >
                              {type}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">ลิงก์เอกสารเสริม (http/https)</label>
                      <input
                        type="url"
                        value={attachmentLinkUrl}
                        onChange={(e) => setAttachmentLinkUrl(e.target.value)}
                        placeholder="https://..."
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                      />
                    </div>

                    {!editingId && (
                      <div>
                        <span className="mb-1 block text-xs font-bold text-slate-700">แนบไฟล์ใบงาน (ไม่เกิน 15 MB)</span>
                        <label
                          onDragOver={(e) => {
                            e.preventDefault();
                            setIsDragOver(true);
                          }}
                          onDragLeave={() => setIsDragOver(false)}
                          onDrop={handleDropFile}
                          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-4 text-center transition ${
                            isDragOver
                              ? "border-teal-500 bg-teal-50"
                              : "border-slate-300 bg-white hover:border-teal-400"
                          }`}
                        >
                          <UploadCloud className="h-5 w-5 text-teal-600" />
                          <span className="mt-1 text-xs font-bold text-slate-700">
                            ลากไฟล์มาวาง หรือคลิกเลือกไฟล์ใบงาน
                          </span>
                          <span className="text-[10px] text-slate-400">PDF, Word, Slide, รูปภาพ ≤ 15 MB</span>
                          <input type="file" onChange={handleFileChange} className="hidden" />
                        </label>
                        {attachmentFile && (
                          <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs text-teal-900">
                            <span className="truncate font-semibold">
                              {attachmentFile.name} ({(attachmentFile.size / (1024 * 1024)).toFixed(2)} MB)
                            </span>
                            <button
                              type="button"
                              onClick={() => setAttachmentFile(null)}
                              className="rounded-lg p-0.5 text-teal-700 hover:bg-teal-100"
                              aria-label="ลบไฟล์ที่เลือก"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-100 px-5 py-3.5 pb-[max(0.9rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  resetForm();
                }}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {editingId ? "บันทึกการแก้ไข" : "ประกาศมอบหมายงาน"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
