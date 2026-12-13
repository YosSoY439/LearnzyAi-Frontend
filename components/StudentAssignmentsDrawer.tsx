"use client";

import { ChangeEvent, DragEvent, FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileImage,
  FileText,
  Loader2,
  Maximize2,
  MessageSquareText,
  Paperclip,
  Send,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react";
import { apiErrorMessage, readJsonSafe } from "@/lib/apiError";
import { openBlobSafely } from "@/lib/constants";
import { useFeedback } from "@/components/FeedbackProvider";

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const ALLOWED_SUBMISSION_EXT = [".pdf", ".doc", ".docx", ".ppt", ".pptx", ".png", ".jpg", ".jpeg", ".webp"];

export interface StudentSubmissionData {
  id: number;
  status: "SUBMITTED" | "LATE" | "GRADED" | string;
  textAnswer?: string | null;
  linkUrl?: string | null;
  fileName?: string | null;
  fileMimeType?: string | null;
  hasFile?: boolean;
  score?: number | null;
  teacherFeedback?: string | null;
  submittedAt?: string | null;
  gradedAt?: string | null;
}

export interface StudentAssignmentItem {
  id: number;
  classroomId: number;
  title: string;
  description?: string;
  rubric?: string;
  maxScore: number;
  dueAt?: string | null;
  allowedFileTypes?: string;
  attachmentFileName?: string | null;
  attachmentMimeType?: string | null;
  attachmentLinkUrl?: string | null;
  hasAttachment?: boolean;
  status: "OPEN" | "CLOSED" | string;
  submission?: StudentSubmissionData | null;
  mySubmission?: StudentSubmissionData | null;
}

type StudentTab = "TODO" | "SUBMITTED" | "GRADED" | "ALL";
type PreviewKind = "pdf" | "image" | "other";

function isSafeHttpUrl(url?: string | null): url is string {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

function detectFilePreviewKind(fileName?: string | null, mimeType?: string | null): PreviewKind {
  const mime = (mimeType || "").toLowerCase();
  const name = (fileName || "").toLowerCase();
  if (mime.includes("pdf") || name.endsWith(".pdf")) return "pdf";
  if (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(name)) return "image";
  return "other";
}

function fileBadgeLabel(fileName?: string | null, mimeType?: string | null): string {
  const kind = detectFilePreviewKind(fileName, mimeType);
  if (kind === "pdf") return "PDF ใบงาน";
  if (kind === "image") return "รูปภาพใบงาน";
  const ext = fileName?.split(".").pop()?.toUpperCase();
  return ext ? `ไฟล์ ${ext}` : "ไฟล์แนบ";
}

function formatDateTimeTh(value?: string | null): string {
  if (!value) return "ไม่กำหนดส่ง";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" });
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

function getSubmission(item: StudentAssignmentItem): StudentSubmissionData | null {
  return item.submission ?? item.mySubmission ?? null;
}

function getStatusBadge(item: StudentAssignmentItem): { label: string; toneClass: string; accentClass: string } {
  const sub = getSubmission(item);
  if (sub?.status === "GRADED") {
    return {
      label: `ตรวจแล้ว ${sub.score ?? 0}/${item.maxScore}`,
      toneClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
      accentClass: "bg-emerald-500",
    };
  }
  if (sub?.status === "LATE") {
    return {
      label: "ส่งช้า",
      toneClass: "border-amber-300 bg-amber-100 text-amber-900",
      accentClass: "bg-amber-500",
    };
  }
  if (sub?.status === "SUBMITTED") {
    return {
      label: "ส่งแล้ว",
      toneClass: "border-blue-200 bg-blue-50 text-blue-700",
      accentClass: "bg-blue-500",
    };
  }
  if (item.status === "CLOSED") {
    return {
      label: "ปิดรับงานแล้ว",
      toneClass: "border-slate-300 bg-slate-100 text-slate-600",
      accentClass: "bg-slate-400",
    };
  }
  return {
    label: "ยังไม่ส่ง",
    toneClass: "border-amber-200 bg-amber-50 text-amber-800",
    accentClass: "bg-teal-500",
  };
}

export function StudentAssignmentsDrawer({
  classroomId,
  subjectName,
  apiUrl,
  authFetch,
  onClose,
  onAskTutorAboutAssignment,
}: {
  classroomId: number;
  subjectName: string;
  apiUrl: string;
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onClose: () => void;
  onAskTutorAboutAssignment: (title: string, description: string) => void;
}) {
  const feedback = useFeedback();
  const [assignments, setAssignments] = useState<StudentAssignmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<StudentTab>("TODO");
  const [activeAssignmentId, setActiveAssignmentId] = useState<number | null>(null);
  const [editingSubmission, setEditingSubmission] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const [textById, setTextById] = useState<Record<number, string>>({});
  const [linkById, setLinkById] = useState<Record<number, string>>({});
  const [fileById, setFileById] = useState<Record<number, File | null>>({});
  const [submittingId, setSubmittingId] = useState<number | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  // Auto inline preview state (cached per assignmentId / submissionId)
  const [previewUrls, setPreviewUrls] = useState<Record<string, { url: string; kind: PreviewKind }>>({});
  const [loadingPreviewKey, setLoadingPreviewKey] = useState<string | null>(null);
  const [previewErrors, setPreviewErrors] = useState<Record<string, string>>({});
  const [expandedPreview, setExpandedPreview] = useState<{ url: string; kind: PreviewKind; title: string } | null>(null);
  const blobUrlsRef = useRef<string[]>([]);
  const fetchingKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return () => {
      blobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      blobUrlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (expandedPreview) {
        setExpandedPreview(null);
      } else if (activeAssignmentId !== null) {
        setActiveAssignmentId(null);
        setEditingSubmission(false);
      } else {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeAssignmentId, expandedPreview, onClose]);

  const loadAssignments = useCallback(async (pickDefaultTab = false) => {
    setLoading(true);
    try {
      const res = await authFetch(`${apiUrl}/student/assignments?classroomId=${classroomId}`);
      const data = await res.json().catch(() => []);
      if (!res.ok) {
        const err = data as { message?: string; error?: string };
        throw new Error(err.message || err.error || "โหลดรายการงานไม่สำเร็จ");
      }
      const list = Array.isArray(data) ? (data as StudentAssignmentItem[]) : [];
      setAssignments(list);
      if (pickDefaultTab) {
        const hasTodo = list.some((a) => !getSubmission(a) && a.status !== "CLOSED");
        setActiveTab(hasTodo ? "TODO" : "ALL");
      }
      setTextById((prev) => {
        const next = { ...prev };
        for (const item of list) {
          const sub = getSubmission(item);
          if (next[item.id] === undefined && sub?.textAnswer) {
            next[item.id] = sub.textAnswer;
          }
        }
        return next;
      });
      setLinkById((prev) => {
        const next = { ...prev };
        for (const item of list) {
          const sub = getSubmission(item);
          if (next[item.id] === undefined && sub?.linkUrl) {
            next[item.id] = sub.linkUrl;
          }
        }
        return next;
      });
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "โหลดรายการงานไม่สำเร็จ", apiUrl));
    } finally {
      setLoading(false);
    }
  }, [apiUrl, authFetch, classroomId, feedback]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadAssignments(true);
    });
    return () => {
      cancelled = true;
    };
  }, [loadAssignments]);

  const loadInlinePreview = useCallback(async (
    cacheKey: string,
    url: string,
    fileName?: string | null,
    mimeType?: string | null,
  ) => {
    const kind = detectFilePreviewKind(fileName, mimeType);
    if (kind === "other" || previewUrls[cacheKey] || fetchingKeysRef.current.has(cacheKey)) {
      return;
    }
    fetchingKeysRef.current.add(cacheKey);
    setLoadingPreviewKey(cacheKey);
    setPreviewErrors((prev) => {
      const next = { ...prev };
      delete next[cacheKey];
      return next;
    });
    try {
      const res = await authFetch(url);
      if (!res.ok) {
        const err = await readJsonSafe<{ message?: string; error?: string }>(res);
        throw new Error(err.message || err.error || "ไม่สามารถโหลดพรีวิวไฟล์ได้");
      }
      const rawBlob = await res.blob();
      const targetMime = kind === "pdf"
        ? "application/pdf"
        : (rawBlob.type && rawBlob.type.startsWith("image/") ? rawBlob.type : (mimeType || "image/png"));
      const typedBlob = rawBlob.type === targetMime ? rawBlob : new Blob([rawBlob], { type: targetMime });
      const objectUrl = URL.createObjectURL(typedBlob);
      blobUrlsRef.current.push(objectUrl);
      setPreviewUrls((prev) => ({ ...prev, [cacheKey]: { url: objectUrl, kind } }));
    } catch (cause) {
      setPreviewErrors((prev) => ({
        ...prev,
        [cacheKey]: apiErrorMessage(cause, "ไม่สามารถเปิดพรีวิวไฟล์ได้", apiUrl),
      }));
    } finally {
      fetchingKeysRef.current.delete(cacheKey);
      setLoadingPreviewKey((cur) => (cur === cacheKey ? null : cur));
    }
  }, [apiUrl, authFetch, previewUrls]);

  const activeItem = activeAssignmentId !== null
    ? assignments.find((a) => a.id === activeAssignmentId) ?? null
    : null;

  // Automatically fetch inline preview when opening an assignment or viewing a submitted file
  useEffect(() => {
    if (!activeItem) return;
    if (activeItem.hasAttachment || activeItem.attachmentFileName) {
      const kind = detectFilePreviewKind(activeItem.attachmentFileName, activeItem.attachmentMimeType);
      if (kind !== "other") {
        void loadInlinePreview(
          `att-${activeItem.id}`,
          `${apiUrl}/assignments/${activeItem.id}/attachment?inline=true`,
          activeItem.attachmentFileName,
          activeItem.attachmentMimeType,
        );
      }
    }
    const sub = getSubmission(activeItem);
    if (sub && (sub.hasFile || sub.fileName)) {
      const subKind = detectFilePreviewKind(sub.fileName, sub.fileMimeType);
      if (subKind !== "other") {
        void loadInlinePreview(
          `sub-${sub.id}`,
          `${apiUrl}/assignments/submissions/${sub.id}/file?inline=true`,
          sub.fileName,
          sub.fileMimeType,
        );
      }
    }
  }, [activeItem, apiUrl, loadInlinePreview]);

  const handleDownloadBlob = async (url: string, fileName: string, key: string, forceDownload = true) => {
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
      feedback.error(apiErrorMessage(cause, "ดาวน์โหลดไฟล์ไม่สำเร็จ", apiUrl));
    } finally {
      setDownloadingKey(null);
    }
  };

  const acceptPickedFile = (assignmentId: number, file: File | null) => {
    if (!file) {
      setFileById((prev) => ({ ...prev, [assignmentId]: null }));
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      feedback.error("ไฟล์ต้องมีขนาดไม่เกิน 15 MB");
      return;
    }
    const lowerName = file.name.toLowerCase();
    if (!ALLOWED_SUBMISSION_EXT.some((ext) => lowerName.endsWith(ext))) {
      feedback.error("รองรับเฉพาะไฟล์ PDF, Word, PowerPoint และรูปภาพ (PNG/JPG/WEBP)");
      return;
    }
    setFileById((prev) => ({ ...prev, [assignmentId]: file }));
  };

  const handlePickFile = (assignmentId: number, event: ChangeEvent<HTMLInputElement>) => {
    acceptPickedFile(assignmentId, event.target.files?.[0] || null);
    event.target.value = "";
  };

  const handleDropFile = (assignmentId: number, event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsDragOver(false);
    acceptPickedFile(assignmentId, event.dataTransfer.files?.[0] || null);
  };

  const handleSubmit = async (assignment: StudentAssignmentItem, event: FormEvent) => {
    event.preventDefault();
    if (submittingId !== null) return;

    const textAnswer = (textById[assignment.id] || "").trim();
    const linkUrl = (linkById[assignment.id] || "").trim();
    const file = fileById[assignment.id] || null;

    if (!textAnswer && !linkUrl && !file) {
      feedback.warning("กรุณากรอกคำตอบ แนบลิงก์ หรืออัปโหลดไฟล์อย่างน้อย 1 อย่าง");
      return;
    }
    if (linkUrl && !isSafeHttpUrl(linkUrl)) {
      feedback.warning("ลิงก์ต้องขึ้นต้นด้วย http:// หรือ https://");
      return;
    }

    setSubmittingId(assignment.id);
    try {
      const formData = new FormData();
      if (textAnswer) formData.append("textAnswer", textAnswer);
      if (linkUrl) formData.append("linkUrl", linkUrl);
      if (file) formData.append("file", file);

      const res = await authFetch(`${apiUrl}/student/assignments/${assignment.id}/submit`, {
        method: "POST",
        body: formData,
      });
      const data = await readJsonSafe<StudentSubmissionData & { message?: string; error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.message || data.error || "ส่งงานไม่สำเร็จ");
      }

      feedback.success(
        data.status === "LATE" ? "ส่งงานเรียบร้อยแล้ว (บันทึกเป็นส่งช้า)" : "ส่งงานเรียบร้อยแล้ว!",
      );
      setFileById((prev) => ({ ...prev, [assignment.id]: null }));
      // Clear cached preview for updated submission so the latest file renders immediately
      setPreviewUrls((prev) => {
        const next = { ...prev };
        delete next[`sub-${data.id}`];
        return next;
      });
      setEditingSubmission(false);
      await loadAssignments(false);
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "ส่งงานไม่สำเร็จ", apiUrl));
    } finally {
      setSubmittingId(null);
    }
  };

  const todoList = assignments.filter((a) => !getSubmission(a) && a.status !== "CLOSED");
  const submittedList = assignments.filter((a) => {
    const s = getSubmission(a);
    return s && s.status !== "GRADED";
  });
  const gradedList = assignments.filter((a) => getSubmission(a)?.status === "GRADED");

  const visibleAssignments =
    activeTab === "TODO"
      ? todoList
      : activeTab === "SUBMITTED"
        ? submittedList
        : activeTab === "GRADED"
          ? gradedList
          : assignments;

  const hasActiveAttachment = Boolean(activeItem && (activeItem.hasAttachment || activeItem.attachmentFileName));
  const drawerMaxWidth = activeItem && hasActiveAttachment ? "max-w-5xl" : "max-w-2xl";

  return typeof document !== "undefined"
    ? createPortal(
        (
          <div
            className="animate-modal-backdrop fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-xs"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) onClose();
            }}
          >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="student-assignments-title"
        className={`animate-modal-pop flex h-full w-full flex-col bg-slate-50 shadow-2xl transition-all duration-200 ${drawerMaxWidth}`}
      >
        {/* Header */}
        <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-3.5 sm:px-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              {activeItem && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveAssignmentId(null);
                    setEditingSubmission(false);
                  }}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                  aria-label="กลับรายการงาน"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-teal-100 text-teal-700">
                <ClipboardList className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 id="student-assignments-title" className="min-w-0 max-w-full truncate text-base font-extrabold text-slate-900">
                    {activeItem ? activeItem.title : "งานที่ได้รับมอบหมาย"}
                  </h2>
                  {!activeItem && todoList.length > 0 && (
                    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-900">
                      รอส่ง {todoList.length}
                    </span>
                  )}
                </div>
                <p className="truncate text-[11px] text-slate-500">วิชา {subjectName}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100"
              aria-label="ปิดรายการงาน"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> กำลังโหลดรายการงาน…
            </div>
          ) : activeItem ? (
            /* ==================== VIEW 2: WORKSHEET SPLIT WORKSPACE ==================== */
            (() => {
              const sub = getSubmission(activeItem);
              const isGraded = sub?.status === "GRADED";
              const isClosed = activeItem.status === "CLOSED";
              const canSubmit = !isGraded && !isClosed;
              const showForm = canSubmit && (!sub || editingSubmission);
              const pickedFile = fileById[activeItem.id] || null;
              const statusBadge = getStatusBadge(activeItem);
              const dueBadge = getDueBadge(activeItem.dueAt, isClosed);
              const scorePct =
                isGraded && activeItem.maxScore > 0
                  ? Math.min(100, Math.round(((sub?.score ?? 0) * 100) / activeItem.maxScore))
                  : 0;

              const attCacheKey = `att-${activeItem.id}`;
              const attKind = detectFilePreviewKind(activeItem.attachmentFileName, activeItem.attachmentMimeType);
              const attPreview = previewUrls[attCacheKey];
              const attLoading = loadingPreviewKey === attCacheKey;
              const attError = previewErrors[attCacheKey];

              const subCacheKey = sub ? `sub-${sub.id}` : "";
              const subKind = sub ? detectFilePreviewKind(sub.fileName, sub.fileMimeType) : "other";
              const subPreview = subCacheKey ? previewUrls[subCacheKey] : undefined;

              return (
                <div className="space-y-4">
                  {/* Status Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 shadow-2xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${dueBadge.toneClass}`}>
                        <Clock3 className="h-3 w-3" />
                        {dueBadge.label}
                      </span>
                      <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-blue-700">
                        เต็ม {activeItem.maxScore} คะแนน
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="hidden text-[11px] text-slate-500 sm:inline">
                        กำหนดส่ง: {formatDateTimeTh(activeItem.dueAt)}
                      </span>
                      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusBadge.toneClass}`}>
                        {statusBadge.label}
                      </span>
                    </div>
                  </div>

                  <div className={hasActiveAttachment ? "grid gap-4 lg:grid-cols-12" : "space-y-4"}>
                    {/* LEFT COLUMN: Worksheet Inline Preview + Brief & Rubric */}
                    <div className={hasActiveAttachment ? "space-y-4 lg:col-span-7" : "space-y-4"}>
                      {hasActiveAttachment && (
                        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
                            <div className="flex min-w-0 items-center gap-2">
                              {attKind === "image" ? (
                                <FileImage className="h-4 w-4 shrink-0 text-indigo-600" />
                              ) : (
                                <FileText className="h-4 w-4 shrink-0 text-indigo-600" />
                              )}
                              <div className="min-w-0">
                                <p className="truncate text-xs font-extrabold text-slate-900">
                                  {activeItem.attachmentFileName || "ไฟล์ใบงานจากครู"}
                                </p>
                                <p className="text-[10px] text-slate-500">
                                  {attKind === "other" ? "เอกสาร Office · ดูคำชี้แจงสรุปด้านล่าง" : "เปิดดูได้ทันที ไม่ต้องดาวน์โหลด"}
                                </p>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {attPreview && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedPreview({
                                      url: attPreview.url,
                                      kind: attPreview.kind,
                                      title: activeItem.attachmentFileName || activeItem.title,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
                                >
                                  <Maximize2 className="h-3 w-3" /> ขยายเต็มจอ
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={downloadingKey === attCacheKey}
                                onClick={() =>
                                  void handleDownloadBlob(
                                    `${apiUrl}/assignments/${activeItem.id}/attachment`,
                                    activeItem.attachmentFileName || `assignment-${activeItem.id}`,
                                    attCacheKey,
                                    true,
                                  )
                                }
                                title="ดาวน์โหลดไฟล์เก็บไว้"
                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                              >
                                <Download className="h-3 w-3" /> โหลด
                              </button>
                            </div>
                          </div>

                          {attKind === "other" ? (
                            <div className="p-4 text-center text-xs text-slate-600">
                              <p className="font-semibold text-slate-800">
                                ไฟล์นี้เป็นเอกสาร Office ({activeItem.attachmentFileName})
                              </p>
                              <p className="mt-1 text-[11px] text-slate-500">
                                อ่านคำชี้แจงและรายการโจทย์ในกล่องด้านล่างได้ทันที หรือกดปุ่มโหลดเพื่อเปิดไฟล์ต้นฉบับ
                              </p>
                            </div>
                          ) : attLoading ? (
                            <div className="flex h-64 flex-col items-center justify-center gap-2 bg-slate-50/70 text-xs text-slate-500">
                              <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
                              <span>กำลังเปิดไฟล์ใบงาน…</span>
                            </div>
                          ) : attError ? (
                            <div className="flex flex-col items-center justify-center gap-2 p-6 text-center text-xs">
                              <p className="font-semibold text-rose-700">{attError}</p>
                              <button
                                type="button"
                                onClick={() =>
                                  void loadInlinePreview(
                                    attCacheKey,
                                    `${apiUrl}/assignments/${activeItem.id}/attachment?inline=true`,
                                    activeItem.attachmentFileName,
                                    activeItem.attachmentMimeType,
                                  )
                                }
                                className="rounded-xl bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700"
                              >
                                ลองเปิดอีกครั้ง
                              </button>
                            </div>
                          ) : attPreview?.kind === "pdf" ? (
                            <div>
                              <iframe
                                src={`${attPreview.url}#toolbar=0&navpanes=0&view=FitH`}
                                title={activeItem.attachmentFileName || "ใบงาน PDF"}
                                className="h-[min(55dvh,480px)] w-full bg-slate-100 lg:h-[500px]"
                              />
                              <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500 lg:hidden">
                                <span>หากหน้าจอมือถือไม่แสดง PDF</span>
                                <a
                                  href={attPreview.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-bold text-indigo-600 underline"
                                >
                                  เปิดเต็มจอ
                                </a>
                              </div>
                            </div>
                          ) : attPreview?.kind === "image" ? (
                            <div className="bg-slate-950/5 p-2">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={attPreview.url}
                                alt={activeItem.attachmentFileName || activeItem.title}
                                onClick={() =>
                                  setExpandedPreview({
                                    url: attPreview.url,
                                    kind: "image",
                                    title: activeItem.attachmentFileName || activeItem.title,
                                  })
                                }
                                className="mx-auto max-h-[480px] w-auto cursor-zoom-in rounded-xl object-contain"
                              />
                            </div>
                          ) : null}
                        </div>
                      )}

                      {/* Assignment Brief & Rubric */}
                      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                            <Eye className="h-3.5 w-3.5 text-teal-600" />
                            คำชี้แจงและรายละเอียดโจทย์
                          </h3>
                          {isSafeHttpUrl(activeItem.attachmentLinkUrl) && (
                            <a
                              href={activeItem.attachmentLinkUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                            >
                              <ExternalLink className="h-3 w-3" /> เปิดลิงก์ใบงาน
                            </a>
                          )}
                        </div>

                        {activeItem.description ? (
                          <p className="mt-2.5 whitespace-pre-wrap text-xs leading-6 text-slate-700">
                            {activeItem.description}
                          </p>
                        ) : (
                          <p className="mt-2 text-xs text-slate-400">
                            ดูรายละเอียดคำสั่งจากไฟล์ใบงานด้านบนได้เลย
                          </p>
                        )}

                        {activeItem.rubric && (
                          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                            <strong className="text-slate-800">เกณฑ์การให้คะแนน (Rubric):</strong> {activeItem.rubric}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* RIGHT COLUMN: AI Tutor + Grade + Submission */}
                    <div className={hasActiveAttachment ? "space-y-4 lg:col-span-5" : "space-y-4"}>
                      {/* AI Tutor Quick Action Card */}
                      <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-violet-50 p-4 shadow-xs">
                        <div className="flex items-start gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
                            <Sparkles className="h-4 w-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-extrabold text-indigo-950">
                              ยังไม่แน่ใจวิธีเริ่มทำใช่ไหม?
                            </p>
                            <p className="mt-0.5 text-[11px] leading-4 text-slate-600">
                              ให้พี่ LZ ช่วยสรุปแนวคิดและชวนคิดทีละขั้นตอน (ไม่เฉลยคำตอบให้ลอก)
                            </p>
                            <button
                              type="button"
                              onClick={() => onAskTutorAboutAssignment(activeItem.title, activeItem.description || "")}
                              className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700"
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              ให้พี่ LZ ช่วยติวงานนี้
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Graded Score Card */}
                      {isGraded && sub && (
                        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 shadow-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-xs font-bold text-emerald-800">ผลการตรวจงาน</p>
                              <p className="text-2xl font-extrabold text-emerald-950">
                                {sub.score ?? 0}{" "}
                                <span className="text-sm font-bold text-emerald-700">/ {activeItem.maxScore} คะแนน</span>
                              </p>
                            </div>
                            <span className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-extrabold text-white">
                              {scorePct}%
                            </span>
                          </div>
                          <div className="mt-2 h-2 overflow-hidden rounded-full bg-emerald-200/70">
                            <div className="h-full rounded-full bg-emerald-600" style={{ width: `${scorePct}%` }} />
                          </div>
                          {sub.teacherFeedback && (
                            <div className="mt-3 rounded-xl border border-emerald-200 bg-white p-3 text-xs text-slate-800">
                              <p className="flex items-center gap-1 font-bold text-emerald-900">
                                <MessageSquareText className="h-3.5 w-3.5" /> ความเห็นจากครูผู้สอน:
                              </p>
                              <p className="mt-1 whitespace-pre-wrap">{sub.teacherFeedback}</p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Existing Submission Summary (when submitted or graded) */}
                      {sub && !editingSubmission && (
                        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-bold text-slate-800">
                              <CheckCircle2 className="h-4 w-4 text-teal-600" />
                              งานที่ส่งล่าสุด ({formatDateTimeTh(sub.submittedAt)})
                            </span>
                            {canSubmit && (
                              <button
                                type="button"
                                onClick={() => setEditingSubmission(true)}
                                className="inline-flex items-center gap-1 rounded-xl border border-teal-300 bg-white px-3 py-1 text-[11px] font-bold text-teal-800 hover:bg-teal-50"
                              >
                                <Edit3 className="h-3 w-3" /> แก้ไขงานที่ส่ง
                              </button>
                            )}
                          </div>

                          {sub.textAnswer && (
                            <p className="mt-2.5 whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3 text-slate-700">
                              {sub.textAnswer}
                            </p>
                          )}

                          {subPreview && subKind === "image" && (
                            <div className="mt-2.5 overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-1.5">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={subPreview.url}
                                alt={sub.fileName || "ไฟล์ที่ส่ง"}
                                onClick={() =>
                                  setExpandedPreview({
                                    url: subPreview.url,
                                    kind: "image",
                                    title: sub.fileName || "ไฟล์ที่ส่ง",
                                  })
                                }
                                className="mx-auto max-h-48 cursor-zoom-in rounded-lg object-contain"
                              />
                            </div>
                          )}

                          <div className="mt-2.5 flex flex-wrap gap-2">
                            {sub.fileName && (
                              <button
                                type="button"
                                disabled={downloadingKey === `sub-dl-${sub.id}`}
                                onClick={() => {
                                  if (subPreview) {
                                    setExpandedPreview({
                                      url: subPreview.url,
                                      kind: subPreview.kind,
                                      title: sub.fileName || "ไฟล์ที่ส่ง",
                                    });
                                  } else {
                                    void handleDownloadBlob(
                                      `${apiUrl}/assignments/submissions/${sub.id}/file`,
                                      sub.fileName || `submission-${sub.id}`,
                                      `sub-dl-${sub.id}`,
                                      true,
                                    );
                                  }
                                }}
                                className="inline-flex max-w-full items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
                              >
                                <FileText className="h-3.5 w-3.5 shrink-0" />{" "}
                                <span className="truncate">{subPreview ? `เปิดดู: ${sub.fileName}` : sub.fileName}</span>
                              </button>
                            )}
                            {isSafeHttpUrl(sub.linkUrl) && (
                              <a
                                href={sub.linkUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex max-w-full items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-[11px] font-bold text-teal-700 hover:bg-teal-100"
                              >
                                <Paperclip className="h-3.5 w-3.5 shrink-0" />{" "}
                                <span className="min-w-0 break-all">{sub.linkUrl}</span>
                              </a>
                            )}
                          </div>
                        </div>
                      )}

                      {isClosed && !isGraded && (
                        <p className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-center text-xs font-bold text-slate-600">
                          ครูผู้สอนปิดรับงานนี้แล้ว
                        </p>
                      )}

                      {/* Submission Form */}
                      {showForm && (
                        <form onSubmit={(e) => void handleSubmit(activeItem, e)} className="space-y-3 rounded-2xl border border-teal-200 bg-white p-4 shadow-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-xs font-extrabold text-teal-950">
                              {sub ? "อัปเดตงานที่ส่งใหม่" : "ส่งงานของฉัน"}
                            </h4>
                            {activeItem.allowedFileTypes && (
                              <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                                รับ: {activeItem.allowedFileTypes}
                              </span>
                            )}
                          </div>

                          <div>
                            <label className="mb-1 block text-[11px] font-bold text-slate-700">คำตอบ / ข้อความส่งงาน</label>
                            <textarea
                              rows={3}
                              value={textById[activeItem.id] ?? ""}
                              onChange={(e) => setTextById((prev) => ({ ...prev, [activeItem.id]: e.target.value }))}
                              placeholder="พิมพ์คำตอบหรือสรุปวิธีคิดของคุณ..."
                              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-base text-slate-900 outline-none focus:border-teal-500 focus:bg-white sm:text-xs"
                            />
                          </div>

                          <div>
                            <span className="mb-1 block text-[11px] font-bold text-slate-700">อัปโหลดไฟล์งาน (≤ 15 MB)</span>
                            <label
                              onDragOver={(e) => {
                                e.preventDefault();
                                setIsDragOver(true);
                              }}
                              onDragLeave={() => setIsDragOver(false)}
                              onDrop={(e) => handleDropFile(activeItem.id, e)}
                              className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-4 text-center transition ${
                                isDragOver
                                  ? "border-teal-500 bg-teal-100/60"
                                  : "border-slate-300 bg-slate-50/40 hover:border-teal-400 hover:bg-teal-50/30"
                              }`}
                            >
                              <UploadCloud className="h-5 w-5 text-teal-600" />
                              <span className="mt-1 text-xs font-bold text-slate-700">
                                ลากไฟล์มาวางที่นี่ หรือคลิกเพื่อเลือกไฟล์
                              </span>
                              <span className="text-[10px] text-slate-400">PDF, Word, PowerPoint, PNG, JPG, WEBP</span>
                              <input
                                type="file"
                                onChange={(e) => handlePickFile(activeItem.id, e)}
                                className="hidden"
                              />
                            </label>
                            {pickedFile && (
                              <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs text-teal-900">
                                <span className="truncate font-semibold">
                                  {pickedFile.name} ({(pickedFile.size / (1024 * 1024)).toFixed(2)} MB)
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setFileById((prev) => ({ ...prev, [activeItem.id]: null }))}
                                  className="flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-lg p-1.5 text-teal-700 hover:bg-teal-100"
                                  aria-label="ลบไฟล์ที่เลือก"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>

                          <div>
                            <label className="mb-1 block text-[11px] font-bold text-slate-700">แนบลิงก์งานเพิ่มเติม (http/https)</label>
                            <input
                              type="url"
                              value={linkById[activeItem.id] ?? ""}
                              onChange={(e) => setLinkById((prev) => ({ ...prev, [activeItem.id]: e.target.value }))}
                              placeholder="https://..."
                              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-base text-slate-900 outline-none focus:border-teal-500 focus:bg-white sm:text-xs"
                            />
                          </div>

                          <div className="flex justify-end gap-2 pt-1">
                            {editingSubmission && (
                              <button
                                type="button"
                                onClick={() => setEditingSubmission(false)}
                                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                              >
                                ยกเลิก
                              </button>
                            )}
                            <button
                              type="submit"
                              disabled={submittingId === activeItem.id}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-teal-700 disabled:opacity-50"
                            >
                              {submittingId === activeItem.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Send className="h-3.5 w-3.5" />
                              )}
                              {sub ? "บันทึกการแก้ไขงาน" : "ยืนยันส่งงาน"}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()
          ) : assignments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
              <p className="text-sm font-bold text-slate-700">ยังไม่มีงานที่ได้รับมอบหมายในวิชานี้</p>
              <p className="mt-1 text-xs text-slate-500">เมื่อครูมอบหมายใบงานใหม่ รายการจะมาแสดงที่นี่</p>
            </div>
          ) : (
            /* ==================== VIEW 1: MODERN CARD ASSIGNMENT LIST ==================== */
            <div className="space-y-3.5">
              <div className="grid grid-cols-2 gap-1 rounded-2xl border border-slate-200 bg-white p-1 text-[11px] shadow-2xs sm:grid-cols-4">
                {([
                  { key: "TODO", label: `ต้องทำ (${todoList.length})` },
                  { key: "SUBMITTED", label: `ส่งแล้ว (${submittedList.length})` },
                  { key: "GRADED", label: `ตรวจแล้ว (${gradedList.length})` },
                  { key: "ALL", label: `ทั้งหมด (${assignments.length})` },
                ] as const).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key)}
                    className={`rounded-xl py-2 font-bold transition ${
                      activeTab === tab.key
                        ? "bg-teal-600 text-white shadow-xs"
                        : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {visibleAssignments.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                  <p className="text-sm font-bold text-slate-700">ไม่มีงานในหมวดนี้</p>
                  <p className="mt-1 text-xs text-slate-500">เลือกแท็บด้านบนเพื่อดูงานสถานะอื่น</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {visibleAssignments.map((item) => {
                    const sub = getSubmission(item);
                    const statusBadge = getStatusBadge(item);
                    const dueBadge = getDueBadge(item.dueAt, item.status === "CLOSED");
                    const hasFile = Boolean(item.hasAttachment || item.attachmentFileName);
                    const ctaLabel = hasFile
                      ? (!sub && item.status !== "CLOSED" ? "เปิดใบงาน & ส่งงาน" : "เปิดดูใบงาน")
                      : (!sub && item.status !== "CLOSED" ? "ส่งงาน" : "ดูงาน");

                    return (
                      <article
                        key={item.id}
                        onClick={() => {
                          setActiveAssignmentId(item.id);
                          setEditingSubmission(false);
                        }}
                        className="group relative cursor-pointer overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 pl-5 shadow-2xs transition hover:-translate-y-0.5 hover:border-teal-300 hover:shadow-sm"
                      >
                        <span className={`absolute top-0 bottom-0 left-0 w-1.5 ${statusBadge.accentClass}`} />
                        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                          <div className="min-w-0 flex-1">
                            <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-teal-700">
                              {item.title}
                            </h3>
                            {item.description && (
                              <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">
                                {item.description}
                              </p>
                            )}
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${dueBadge.toneClass}`}>
                                <Clock3 className="h-3 w-3" />
                                {dueBadge.label}
                              </span>
                              <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                เต็ม {item.maxScore} คะแนน
                              </span>
                              {hasFile && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                                  <FileText className="h-3 w-3" />
                                  {fileBadgeLabel(item.attachmentFileName, item.attachmentMimeType)}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 sm:flex-col sm:items-end">
                            <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${statusBadge.toneClass}`}>
                              {statusBadge.label}
                            </span>
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-teal-700 transition-transform group-hover:translate-x-0.5">
                              {ctaLabel} <ArrowRight className="h-3.5 w-3.5" />
                            </span>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Fullscreen Lightbox Overlay for Worksheet Images / PDFs */}
      {expandedPreview && (
        <div
          className="fixed inset-0 z-[60] flex flex-col bg-slate-950/90 p-3 backdrop-blur-xs sm:p-5"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setExpandedPreview(null);
          }}
        >
          <div className="mb-3 flex items-center justify-between gap-2 text-white">
            <p className="truncate text-sm font-bold">{expandedPreview.title}</p>
            <button
              type="button"
              onClick={() => setExpandedPreview(null)}
              className="inline-flex items-center gap-1 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20"
            >
              <X className="h-4 w-4" /> ปิดเต็มจอ
            </button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-2xl bg-slate-900">
            {expandedPreview.kind === "pdf" ? (
              <iframe
                src={`${expandedPreview.url}#toolbar=0&navpanes=0&view=FitH`}
                title={expandedPreview.title}
                className="h-full w-full bg-white"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={expandedPreview.url}
                alt={expandedPreview.title}
                className="max-h-full max-w-full object-contain"
              />
            )}
          </div>
        </div>
      )}
    </div>
        ),
        document.body,
      )
    : null;
}
