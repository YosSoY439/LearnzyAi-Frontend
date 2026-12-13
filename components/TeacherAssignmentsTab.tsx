"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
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
  Sparkles,
  Trash2,
  UserX,
  X,
} from "lucide-react";
import { apiErrorMessage, readJsonSafe } from "@/lib/apiError";
import { openBlobSafely } from "@/lib/constants";
import { useFeedback } from "@/components/FeedbackProvider";

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const FILE_TYPE_OPTIONS = ["PDF", "DOCX", "PPTX", "IMAGE", "LINK"] as const;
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

function parseAllowedTypes(raw?: string): string[] {
  if (!raw) return [...FILE_TYPE_OPTIONS];
  const items = raw.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  return items.length > 0 ? items : [...FILE_TYPE_OPTIONS];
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

  // Create / edit form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [rubric, setRubric] = useState("");
  const [maxScore, setMaxScore] = useState("100");
  const [dueAt, setDueAt] = useState("");
  const [allowedTypes, setAllowedTypes] = useState<string[]>([...FILE_TYPE_OPTIONS]);
  const [attachmentLinkUrl, setAttachmentLinkUrl] = useState("");
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  // Selected assignment submissions state
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedAssignment, setSelectedAssignment] = useState<TeacherAssignmentItem | null>(null);
  const [submissions, setSubmissions] = useState<TeacherSubmissionItem[]>([]);
  const [missingStudents, setMissingStudents] = useState<MissingStudentItem[]>([]);
  const [loadingSubs, setLoadingSubs] = useState(false);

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
    setMaxScore("100");
    setDueAt("");
    setAllowedTypes([...FILE_TYPE_OPTIONS]);
    setAttachmentLinkUrl("");
    setAttachmentFile(null);
  };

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
      void loadAssignments();
    });
    return () => {
      cancelled = true;
    };
  }, [loadAssignments]);

  const loadSubmissions = useCallback(async (assignmentId: number) => {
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
      setSelectedAssignment(data.assignment ?? null);
      setSubmissions(subs);
      setMissingStudents(Array.isArray(data.missingStudents) ? data.missingStudents : []);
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
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "โหลดข้อมูลการส่งงานไม่สำเร็จ", apiUrl));
    } finally {
      setLoadingSubs(false);
    }
  }, [apiUrl, authFetch, feedback]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] || null;
    if (!file) {
      setAttachmentFile(null);
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      feedback.error("ขนาดไฟล์แนบต้องไม่เกิน 15 MB");
      event.target.value = "";
      return;
    }
    setAttachmentFile(file);
  };

  const toggleAllowedType = (type: string) => {
    setAllowedTypes((prev) =>
      prev.includes(type) ? prev.filter((item) => item !== type) : [...prev, type],
    );
  };

  const openEditForm = (item: TeacherAssignmentItem) => {
    setEditingId(item.id);
    setTitle(item.title || "");
    setDescription(item.description || "");
    setRubric(item.rubric || "");
    setMaxScore(String(item.maxScore ?? 100));
    setDueAt(toDatetimeLocalValue(item.dueAt));
    setAllowedTypes(parseAllowedTypes(item.allowedFileTypes));
    setAttachmentLinkUrl(item.attachmentLinkUrl || "");
    setAttachmentFile(null);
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
        const current = assignments.find((a) => a.id === editingId);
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

      resetForm();
      setShowForm(false);
      await loadAssignments();
      if (editingId && selectedId === editingId) {
        await loadSubmissions(editingId);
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
      if (selectedId === item.id) await loadSubmissions(item.id);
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

  const handleGradeSubmission = async (sub: TeacherSubmissionItem) => {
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
      setSubmissions((prev) => prev.map((s) => (s.id === sub.id ? { ...s, ...data } : s)));
      feedback.success(`บันทึกคะแนนของ ${sub.studentName} เรียบร้อยแล้ว`);
      await loadAssignments();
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

  const submittedOnTimeCount = submissions.filter((s) => s.status === "SUBMITTED").length;
  const lateCount = submissions.filter((s) => s.status === "LATE").length;
  const gradedCount = submissions.filter((s) => s.status === "GRADED").length;

  return (
    <div className="space-y-4">
      <section className="cosmo-card rounded-3xl p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 sm:text-lg">
              <ClipboardList className="h-5 w-5 text-teal-600" />
              มอบหมายงาน & ตรวจงานนักเรียน
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              สร้างใบงาน กำหนด Rubric และตรวจให้คะแนนพร้อมผู้ช่วยร่างฟีดแบ็ก
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (showForm) {
                resetForm();
                setShowForm(false);
              } else {
                resetForm();
                setShowForm(true);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-teal-700"
          >
            {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {showForm ? "ปิดฟอร์ม" : "สร้างงานใหม่"}
          </button>
        </div>

        {showForm && (
          <form onSubmit={handleSubmitForm} className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">
                {editingId ? "แก้ไขงานที่มอบหมาย" : "สร้างงานที่มอบหมายใหม่"}
              </h3>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-bold text-slate-700">ชื่องาน *</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={200}
                  required
                  placeholder="เช่น แบบฝึกหัดเรื่องสมการเชิงเส้น"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">คะแนนเต็ม *</label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={maxScore}
                  onChange={(e) => setMaxScore(e.target.value)}
                  required
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">คำชี้แจง / รายละเอียดงาน</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="อธิบายสิ่งที่นักเรียนต้องทำและรูปแบบการส่งงาน"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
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
                <label className="mb-1 block text-xs font-bold text-slate-700">กำหนดส่ง (วัน-เวลา)</label>
                <input
                  type="datetime-local"
                  value={dueAt}
                  onChange={(e) => setDueAt(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-bold text-slate-700">รูปแบบไฟล์/ลิงก์ที่อนุญาตให้นักเรียนส่ง</span>
              <div className="flex flex-wrap gap-2">
                {FILE_TYPE_OPTIONS.map((type) => {
                  const checked = allowedTypes.includes(type);
                  return (
                    <label
                      key={type}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        checked
                          ? "border-teal-300 bg-teal-50 text-teal-800"
                          : "border-slate-200 bg-white text-slate-600"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAllowedType(type)}
                        className="accent-teal-600"
                      />
                      {type}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">ลิงก์เอกสาร/แบบฟอร์มเสริม (http/https)</label>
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
                  <label className="mb-1 block text-xs font-bold text-slate-700">แนบไฟล์ใบงาน (ไม่เกิน 15 MB)</label>
                  <input
                    type="file"
                    onChange={handleFileChange}
                    className="block w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
                  />
                  {attachmentFile && (
                    <p className="mt-1 text-[11px] text-teal-700">
                      เลือกไฟล์: {attachmentFile.name} ({(attachmentFile.size / (1024 * 1024)).toFixed(2)} MB)
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setShowForm(false);
                }}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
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
        )}

        {/* Assignments list */}
        <div className="mt-4">
          {loading ? (
            <div className="flex items-center gap-2 py-8 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> กำลังโหลดรายการงาน…
            </div>
          ) : assignments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
              <p className="text-sm font-bold text-slate-700">ยังไม่มีงานที่มอบหมายในห้องเรียนนี้</p>
              <p className="mt-1 text-xs text-slate-500">กดปุ่ม &ldquo;สร้างงานใหม่&rdquo; เพื่อมอบหมายใบงานให้นักเรียน</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {assignments.map((item) => {
                const isSelected = selectedId === item.id;
                const isClosed = item.status === "CLOSED";
                return (
                  <article
                    key={item.id}
                    className={`rounded-2xl border p-3.5 transition ${
                      isSelected ? "border-teal-300 bg-teal-50/40" : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-extrabold text-slate-900">{item.title}</h3>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isClosed
                                ? "border border-slate-300 bg-slate-100 text-slate-600"
                                : "border border-emerald-200 bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {isClosed ? "ปิดรับงาน" : "เปิดรับงาน"}
                          </span>
                          <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                            เต็ม {item.maxScore} คะแนน
                          </span>
                        </div>
                        <p className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <Clock3 className="h-3.5 w-3.5" /> กำหนดส่ง: {formatDateTimeTh(item.dueAt)}
                          </span>
                          <span>ส่งแล้ว {item.submissionCount ?? 0} คน · ตรวจแล้ว {item.gradedCount ?? 0} คน</span>
                        </p>
                        {item.description && (
                          <p className="mt-1.5 line-clamp-2 text-xs text-slate-600">{item.description}</p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void loadSubmissions(item.id)}
                          className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                            isSelected
                              ? "bg-teal-600 text-white"
                              : "border border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100"
                          }`}
                        >
                          ตรวจงาน / ดูการส่ง
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditForm(item)}
                          title="แก้ไขงาน"
                          className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleStatus(item)}
                          title={isClosed ? "เปิดรับงาน" : "ปิดรับงาน"}
                          className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                        >
                          {isClosed ? <LockOpen className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAssignment(item)}
                          title="ลบงาน"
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

      {/* Submissions & Grading Panel */}
      {selectedId && (
        <section className="cosmo-card rounded-3xl p-4 sm:p-6">
          {loadingSubs ? (
            <div className="flex items-center gap-2 py-8 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> กำลังโหลดข้อมูลการส่งงาน…
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    ตรวจงาน: {selectedAssignment?.title || `#${selectedId}`}
                  </h3>
                  {selectedAssignment?.rubric && (
                    <p className="mt-1 text-xs text-slate-600">
                      <strong>Rubric:</strong> {selectedAssignment.rubric}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2 text-xs">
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
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
                      >
                        <Download className="h-3 w-3" />
                        {selectedAssignment?.attachmentFileName || "ดาวน์โหลดไฟล์แนบครู"}
                      </button>
                    )}
                    {isSafeHttpUrl(selectedAssignment?.attachmentLinkUrl) && (
                      <a
                        href={selectedAssignment.attachmentLinkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <ExternalLink className="h-3 w-3" /> ลิงก์แนบจากครู
                      </a>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100"
                  aria-label="ปิดแผงตรวจงาน"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Status KPI strip */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2 text-center">
                  <p className="text-[11px] font-bold text-blue-800">ส่งแล้ว (ตรงเวลา)</p>
                  <p className="text-lg font-extrabold text-blue-950">{submittedOnTimeCount}</p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-center">
                  <p className="text-[11px] font-bold text-amber-800">ส่งช้า</p>
                  <p className="text-lg font-extrabold text-amber-950">{lateCount}</p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-center">
                  <p className="text-[11px] font-bold text-emerald-800">ตรวจแล้ว</p>
                  <p className="text-lg font-extrabold text-emerald-950">{gradedCount}</p>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 text-center">
                  <p className="text-[11px] font-bold text-rose-800">ยังไม่ส่ง</p>
                  <p className="text-lg font-extrabold text-rose-950">{missingStudents.length}</p>
                </div>
              </div>

              {/* Advisory ethics banner */}
              <div className="flex items-center gap-2 rounded-2xl border border-indigo-200 bg-indigo-50/60 px-3.5 py-2.5 text-xs font-semibold text-indigo-900">
                <Sparkles className="h-4 w-4 shrink-0 text-indigo-600" />
                <span>{AI_ETHICS_NOTICE}</span>
              </div>

              {/* Submissions list */}
              {submissions.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center text-xs text-slate-500">
                  ยังไม่มีนักเรียนส่งงานนี้
                </p>
              ) : (
                <div className="space-y-3">
                  {submissions.map((sub) => {
                    const gradeInput = gradeInputs[sub.id] || { score: "", feedback: "" };
                    const hasFile = Boolean(sub.fileName || sub.hasFile);
                    const statusBadge =
                      sub.status === "GRADED"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : sub.status === "LATE"
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : "border-blue-200 bg-blue-50 text-blue-700";
                    const statusLabel =
                      sub.status === "GRADED"
                        ? `ตรวจแล้ว (${sub.score ?? 0}/${selectedAssignment?.maxScore ?? 100})`
                        : sub.status === "LATE"
                          ? "ส่งช้า"
                          : "ส่งแล้ว";

                    return (
                      <div key={sub.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-extrabold text-slate-900">{sub.studentName}</p>
                            <p className="text-[11px] text-slate-500">
                              ส่งเมื่อ: {formatDateTimeTh(sub.submittedAt)}
                            </p>
                          </div>
                          <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusBadge}`}>
                            {statusLabel}
                          </span>
                        </div>

                        {sub.textAnswer && (
                          <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs whitespace-pre-wrap text-slate-800">
                            {sub.textAnswer}
                          </div>
                        )}

                        <div className="mt-2.5 flex flex-wrap gap-2">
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
                                className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100"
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
                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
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
                              className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-100"
                            >
                              <Paperclip className="h-3.5 w-3.5" /> เปิดลิงก์งานที่ส่ง <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>

                        {sub.aiDraftFeedback && (
                          <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-indigo-900">ร่างฟีดแบ็กจาก AI ({AI_ETHICS_NOTICE})</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setGradeInputs((prev) => ({
                                    ...prev,
                                    [sub.id]: {
                                      score: (prev[sub.id]?.score ?? ""),
                                      feedback: sub.aiDraftFeedback || "",
                                    },
                                  }))
                                }
                                className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-indigo-700"
                              >
                                นำไปใช้ในช่องฟีดแบ็ก
                              </button>
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap text-slate-700">{sub.aiDraftFeedback}</p>
                          </div>
                        )}

                        {/* Inline grading form */}
                        <div className="mt-3 grid gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-12">
                          <div className="sm:col-span-3">
                            <label className="mb-1 block text-[11px] font-bold text-slate-700">
                              คะแนน (เต็ม {selectedAssignment?.maxScore ?? 100})
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={selectedAssignment?.maxScore ?? 100}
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
                              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900"
                            />
                          </div>
                          <div className="sm:col-span-9">
                            <label className="mb-1 block text-[11px] font-bold text-slate-700">
                              ความเห็นจากครูผู้สอน
                            </label>
                            <textarea
                              rows={2}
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
                              placeholder="เขียนข้อเสนอแนะให้นักเรียน..."
                              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900"
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-12">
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
                            <button
                              type="button"
                              disabled={gradingId === sub.id}
                              onClick={() => void handleGradeSubmission(sub)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                            >
                              {gradingId === sub.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              )}
                              บันทึกคะแนน
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Missing Students List */}
              {missingStudents.length > 0 && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-3.5">
                  <h4 className="flex items-center gap-1.5 text-xs font-extrabold text-rose-900">
                    <UserX className="h-4 w-4 text-rose-600" />
                    รายชื่อนักเรียนที่ยังไม่ส่งงาน ({missingStudents.length} คน)
                  </h4>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {missingStudents.map((st) => (
                      <span
                        key={st.studentId}
                        className="rounded-full border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800"
                      >
                        {st.studentName}
                        {st.gradeLevel ? ` (${st.gradeLevel})` : ""}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
