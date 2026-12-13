"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Clock3,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  MessageSquareText,
  Paperclip,
  Send,
  Sparkles,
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
  attachmentLinkUrl?: string | null;
  hasAttachment?: boolean;
  status: "OPEN" | "CLOSED" | string;
  submission?: StudentSubmissionData | null;
  mySubmission?: StudentSubmissionData | null;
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

function getSubmission(item: StudentAssignmentItem): StudentSubmissionData | null {
  return item.submission ?? item.mySubmission ?? null;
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
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [textById, setTextById] = useState<Record<number, string>>({});
  const [linkById, setLinkById] = useState<Record<number, string>>({});
  const [fileById, setFileById] = useState<Record<number, File | null>>({});
  const [submittingId, setSubmittingId] = useState<number | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const loadAssignments = useCallback(async () => {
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
      if (!cancelled) void loadAssignments();
    });
    return () => {
      cancelled = true;
    };
  }, [loadAssignments]);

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

  const handlePickFile = (assignmentId: number, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] || null;
    if (!file) {
      setFileById((prev) => ({ ...prev, [assignmentId]: null }));
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      feedback.error("ไฟล์ต้องมีขนาดไม่เกิน 15 MB");
      event.target.value = "";
      return;
    }
    const lowerName = file.name.toLowerCase();
    if (!ALLOWED_SUBMISSION_EXT.some((ext) => lowerName.endsWith(ext))) {
      feedback.error("รองรับเฉพาะไฟล์ PDF, Word, PowerPoint และรูปภาพ (PNG/JPG/WEBP)");
      event.target.value = "";
      return;
    }
    setFileById((prev) => ({ ...prev, [assignmentId]: file }));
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
      setExpandedId(null);
      await loadAssignments();
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "ส่งงานไม่สำเร็จ", apiUrl));
    } finally {
      setSubmittingId(null);
    }
  };

  return (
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
        className="animate-modal-pop flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl"
      >
        <div className="shrink-0 border-b border-slate-100 px-4 py-4 sm:px-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-teal-100 text-teal-700">
                <ClipboardList className="h-5 w-5" />
              </div>
              <div>
                <h2 id="student-assignments-title" className="text-base font-extrabold text-slate-900">
                  งานที่ได้รับมอบหมาย
                </h2>
                <p className="text-[11px] text-slate-500">วิชา {subjectName}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100"
              aria-label="ปิดรายการงาน"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> กำลังโหลดรายการงาน…
            </div>
          ) : assignments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
              <p className="text-sm font-bold text-slate-700">ยังไม่มีงานที่ได้รับมอบหมายในวิชานี้</p>
              <p className="mt-1 text-xs text-slate-500">เมื่อครูมอบหมายใบงานใหม่ รายการจะมาแสดงที่นี่</p>
            </div>
          ) : (
            <div className="space-y-3">
              {assignments.map((item) => {
                const sub = getSubmission(item);
                const isGraded = sub?.status === "GRADED";
                const isClosed = item.status === "CLOSED";
                const canSubmit = !isGraded && !isClosed;
                const isExpanded = expandedId === item.id;
                const pickedFile = fileById[item.id] || null;

                let statusBadgeClass = "border-amber-200 bg-amber-50 text-amber-800";
                let statusText = "ยังไม่ส่ง";
                if (isGraded) {
                  statusBadgeClass = "border-emerald-200 bg-emerald-50 text-emerald-800";
                  statusText = `ตรวจแล้ว: ${sub?.score ?? 0}/${item.maxScore}`;
                } else if (sub?.status === "LATE") {
                  statusBadgeClass = "border-amber-300 bg-amber-100 text-amber-900";
                  statusText = "ส่งช้า";
                } else if (sub?.status === "SUBMITTED") {
                  statusBadgeClass = "border-blue-200 bg-blue-50 text-blue-700";
                  statusText = "ส่งแล้ว";
                }

                return (
                  <article key={item.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-extrabold text-slate-900">{item.title}</h3>
                        <p className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <Clock3 className="h-3.5 w-3.5" /> กำหนดส่ง: {formatDateTimeTh(item.dueAt)}
                          </span>
                          <span>คะแนนเต็ม {item.maxScore}</span>
                        </p>
                      </div>
                      <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusBadgeClass}`}>
                        {statusText}
                      </span>
                    </div>

                    {item.description && (
                      <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-700">
                        {item.description}
                      </p>
                    )}

                    {item.rubric && (
                      <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                        <strong className="text-slate-800">เกณฑ์การให้คะแนน (Rubric):</strong> {item.rubric}
                      </div>
                    )}

                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {(item.hasAttachment || item.attachmentFileName) && (
                        <button
                          type="button"
                          disabled={downloadingKey === `att-${item.id}`}
                          onClick={() =>
                            void handleDownloadBlob(
                              `${apiUrl}/assignments/${item.id}/attachment`,
                              item.attachmentFileName || `assignment-${item.id}`,
                              `att-${item.id}`,
                              true,
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
                        >
                          <Download className="h-3.5 w-3.5" />
                          {item.attachmentFileName || "ดาวน์โหลดไฟล์ใบงาน"}
                        </button>
                      )}
                      {isSafeHttpUrl(item.attachmentLinkUrl) && (
                        <a
                          href={item.attachmentLinkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                        >
                          <ExternalLink className="h-3.5 w-3.5" /> เปิดลิงก์ใบงาน
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onAskTutorAboutAssignment(item.title, item.description || "")}
                        className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        ให้พี่ LZ ช่วยติวงานนี้
                      </button>
                    </div>

                    {/* Existing submission summary */}
                    {sub && (
                      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 font-bold text-slate-800">
                            <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" />
                            งานที่ส่งล่าสุด ({formatDateTimeTh(sub.submittedAt)})
                          </span>
                          {sub.fileName && (
                            <button
                              type="button"
                              disabled={downloadingKey === `sub-${sub.id}`}
                              onClick={() =>
                                void handleDownloadBlob(
                                  `${apiUrl}/assignments/submissions/${sub.id}/file`,
                                  sub.fileName || `submission-${sub.id}`,
                                  `sub-${sub.id}`,
                                  true,
                                )
                              }
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:underline"
                            >
                              <FileText className="h-3 w-3" /> {sub.fileName}
                            </button>
                          )}
                        </div>
                        {sub.textAnswer && (
                          <p className="mt-1.5 whitespace-pre-wrap text-[11px] text-slate-700">{sub.textAnswer}</p>
                        )}
                        {isSafeHttpUrl(sub.linkUrl) && (
                          <a
                            href={sub.linkUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
                          >
                            <Paperclip className="h-3 w-3" /> {sub.linkUrl}
                          </a>
                        )}
                        {isGraded && sub.teacherFeedback && (
                          <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-[11px] text-emerald-900">
                            <p className="flex items-center gap-1 font-bold">
                              <MessageSquareText className="h-3.5 w-3.5" /> ความเห็นจากครูผู้สอน:
                            </p>
                            <p className="mt-1 whitespace-pre-wrap">{sub.teacherFeedback}</p>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Action / Form */}
                    {isClosed && !isGraded ? (
                      <p className="mt-3 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-center text-[11px] font-bold text-slate-600">
                        ครูผู้สอนปิดรับงานนี้แล้ว
                      </p>
                    ) : canSubmit && !isExpanded ? (
                      <div className="mt-3">
                        <button
                          type="button"
                          onClick={() => setExpandedId(item.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-700"
                        >
                          <Send className="h-3.5 w-3.5" />
                          {sub ? "ส่งงานแก้ไขใหม่" : "ส่งงานนี้"}
                        </button>
                      </div>
                    ) : null}

                    {canSubmit && isExpanded && (
                      <form onSubmit={(e) => void handleSubmit(item, e)} className="mt-3 space-y-2.5 rounded-xl border border-teal-200 bg-teal-50/40 p-3">
                        {item.allowedFileTypes && (
                          <p className="text-[11px] text-slate-600">
                            ประเภทที่รับ: <strong>{item.allowedFileTypes}</strong> (ไฟล์ไม่เกิน 15 MB)
                          </p>
                        )}
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-700">คำตอบ / ข้อความส่งงาน</label>
                          <textarea
                            rows={3}
                            value={textById[item.id] ?? ""}
                            onChange={(e) => setTextById((prev) => ({ ...prev, [item.id]: e.target.value }))}
                            placeholder="พิมพ์คำตอบหรือสรุปงานของคุณ..."
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                          />
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-[11px] font-bold text-slate-700">แนบลิงก์งาน (http/https)</label>
                            <input
                              type="url"
                              value={linkById[item.id] ?? ""}
                              onChange={(e) => setLinkById((prev) => ({ ...prev, [item.id]: e.target.value }))}
                              placeholder="https://..."
                              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] font-bold text-slate-700">อัปโหลดไฟล์ (≤ 15 MB)</label>
                            <input
                              type="file"
                              onChange={(e) => handlePickFile(item.id, e)}
                              className="block w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700"
                            />
                            {pickedFile && (
                              <p className="mt-1 text-[10px] font-semibold text-teal-700">
                                {pickedFile.name} ({(pickedFile.size / (1024 * 1024)).toFixed(2)} MB)
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setExpandedId(null)}
                            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                          >
                            ยกเลิก
                          </button>
                          <button
                            type="submit"
                            disabled={submittingId === item.id}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                          >
                            {submittingId === item.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Send className="h-3.5 w-3.5" />
                            )}
                            ยืนยันส่งงาน
                          </button>
                        </div>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
