"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BadgeCheck,
  BookOpen,
  CalendarClock,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  Plus,
  ShieldCheck,
  Store,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { apiErrorMessage, readJsonSafe } from "@/lib/apiError";
import { useFeedback } from "@/components/FeedbackProvider";

export interface MarketplaceListing {
  id: number;
  documentId: number;
  sourceClassroomId?: number;
  ownerTeacherId?: number;
  ownerTeacherName?: string;
  title: string;
  subjectName?: string;
  gradeLevel?: string;
  description?: string;
  pricePerStudentThb: number;
  active: boolean;
  createdAt?: string;
}

export interface MarketplaceLicense {
  id: number;
  listingId: number;
  documentId: number;
  lesseeTeacherId?: number;
  targetClassroomId: number;
  enrolledStudentCount: number;
  pricePerStudentThb: number;
  totalFeeThb: number;
  teacherShareThb: number;
  platformFeeThb: number;
  grantedAt?: string;
  expiresAt: string;
  active: boolean;
  expired?: boolean;
  title?: string;
  subjectName?: string;
  ownerTeacherName?: string;
}

function getDaysRemaining(expiresAt?: string, expiredFlag?: boolean): number {
  if (expiredFlag) return 0;
  if (!expiresAt) return 0;
  const ms = new Date(expiresAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / (1000 * 60 * 60 * 24)));
}

export function TeacherMarketplaceTab({
  classroomId,
  documents,
  apiUrl,
  authFetch,
}: {
  classroomId: number | null;
  documents: { id: number; fileName: string }[];
  apiUrl: string;
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
}) {
  const feedback = useFeedback();
  const [listings, setListings] = useState<MarketplaceListing[]>([]);
  const [myListings, setMyListings] = useState<MarketplaceListing[]>([]);
  const [myLicenses, setMyLicenses] = useState<MarketplaceLicense[]>([]);
  const [totalEarningsThb, setTotalEarningsThb] = useState(0);
  const [loading, setLoading] = useState(true);

  // Publish form
  const [selectedDocId, setSelectedDocId] = useState<string>("");
  const [pubTitle, setPubTitle] = useState("");
  const [pubDesc, setPubDesc] = useState("");
  const [pubPrice, setPubPrice] = useState(12);
  const [publishing, setPublishing] = useState(false);

  // Rent confirmation modal
  const [rentTarget, setRentTarget] = useState<MarketplaceListing | null>(null);
  const [renting, setRenting] = useState(false);

  // Watermarked PDF preview modal
  const [previewLicense, setPreviewLicense] = useState<{ license: MarketplaceLicense; title: string; blobUrl: string } | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<number | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);

  const revokeActiveBlob = useCallback(() => {
    if (activeBlobUrlRef.current) {
      URL.revokeObjectURL(activeBlobUrlRef.current);
      activeBlobUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      revokeActiveBlob();
    };
  }, [revokeActiveBlob]);

  const closePreviewModal = useCallback(() => {
    revokeActiveBlob();
    setPreviewLicense(null);
  }, [revokeActiveBlob]);

  useEffect(() => {
    if (!rentTarget && !previewLicense) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (previewLicense) closePreviewModal();
        else if (rentTarget && !renting) setRentTarget(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rentTarget, renting, previewLicense, closePreviewModal]);

  const loadMarketplace = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch(`${apiUrl}/teacher/marketplace`);
      const data = await readJsonSafe<{
        listings?: MarketplaceListing[];
        myListings?: MarketplaceListing[];
        myLicenses?: MarketplaceLicense[];
        totalTeacherEarningsThb?: number;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "โหลดคลังสื่อกลางไม่สำเร็จ");
      setListings(Array.isArray(data.listings) ? data.listings : []);
      setMyListings(Array.isArray(data.myListings) ? data.myListings : []);
      setMyLicenses(Array.isArray(data.myLicenses) ? data.myLicenses : []);
      setTotalEarningsThb(Number(data.totalTeacherEarningsThb ?? 0));
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "โหลดข้อมูลคลังสื่อไม่สำเร็จ", apiUrl));
    } finally {
      setLoading(false);
    }
  }, [apiUrl, authFetch, feedback]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadMarketplace();
    });
    return () => {
      cancelled = true;
    };
  }, [loadMarketplace]);

  const effectiveDocId = documents.some((d) => String(d.id) === selectedDocId)
    ? selectedDocId
    : (documents[0] ? String(documents[0].id) : "");
  const effectiveDoc = documents.find((d) => String(d.id) === effectiveDocId);

  const listingMap = useMemo(() => {
    const map = new Map<number, MarketplaceListing>();
    for (const item of listings) map.set(item.id, item);
    for (const item of myListings) map.set(item.id, item);
    return map;
  }, [listings, myListings]);

  const handlePublish = async (event: FormEvent) => {
    event.preventDefault();
    if (publishing) return;
    const docId = Number(effectiveDocId);
    const titleToPublish = pubTitle.trim() || effectiveDoc?.fileName.replace(/\.pdf$/i, "") || "";
    if (!docId) {
      feedback.warning("กรุณาเลือกไฟล์ PDF จากเอกสารในห้องเรียนก่อน");
      return;
    }
    if (!titleToPublish) {
      feedback.warning("กรุณากรอกชื่อสื่อการสอน");
      return;
    }
    if (pubPrice < 9 || pubPrice > 15) {
      feedback.warning("กำหนดราคาเช่าได้ระหว่าง 9–15 บาท/คน");
      return;
    }

    setPublishing(true);
    try {
      const res = await authFetch(`${apiUrl}/teacher/marketplace/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentId: docId,
          title: titleToPublish,
          description: pubDesc.trim(),
          pricePerStudentThb: Math.round(pubPrice),
        }),
      });
      const data = await readJsonSafe<{ message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "เผยแพร่สื่อไม่สำเร็จ");
      feedback.success("เผยแพร่สื่อเข้าคลังกลางเรียบร้อยแล้ว");
      setPubDesc("");
      await loadMarketplace();
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "เผยแพร่สื่อไม่สำเร็จ", apiUrl));
    } finally {
      setPublishing(false);
    }
  };

  const handleDeactivate = async (listing: MarketplaceListing) => {
    const ok = await feedback.confirm({
      title: `ยกเลิกเผยแพร่ "${listing.title}"?`,
      description: "สื่อนี้จะไม่แสดงในคลังเช่าใหม่ แต่ครูที่เช่าไว้แล้วยังใช้งานได้จนครบอายุสัญญา 180 วัน",
      confirmLabel: "ปิดการเผยแพร่",
      tone: "danger",
    });
    if (!ok) return;

    try {
      const res = await authFetch(`${apiUrl}/teacher/marketplace/listings/${listing.id}`, {
        method: "DELETE",
      });
      const data = await readJsonSafe<{ message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "ปิดการเผยแพร่ไม่สำเร็จ");
      feedback.success("ปิดการเผยแพร่สื่อแล้ว");
      await loadMarketplace();
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "ปิดการเผยแพร่ไม่สำเร็จ", apiUrl));
    }
  };

  const handleConfirmRent = async () => {
    if (!rentTarget || !classroomId || renting) return;
    setRenting(true);
    try {
      const res = await authFetch(`${apiUrl}/teacher/marketplace/rent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listingId: rentTarget.id,
          targetClassroomId: classroomId,
        }),
      });
      const data = await readJsonSafe<MarketplaceLicense & { message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "เช่าสื่อไม่สำเร็จ");
      feedback.success(`เช่าสื่อ "${rentTarget.title}" สำเร็จ (ใช้งานได้ 180 วัน)`);
      setRentTarget(null);
      await loadMarketplace();
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "เช่าสื่อไม่สำเร็จ", apiUrl));
    } finally {
      setRenting(false);
    }
  };

  const handleOpenWatermarkedPreview = async (license: MarketplaceLicense) => {
    setLoadingPreviewId(license.id);
    try {
      const res = await authFetch(`${apiUrl}/teacher/marketplace/licenses/${license.id}/view`);
      if (!res.ok) {
        const err = await readJsonSafe<{ message?: string; error?: string }>(res);
        throw new Error(err.message || err.error || "เปิดดูสื่อไม่สำเร็จ (สิทธิ์อาจหมดอายุแล้ว)");
      }
      const blob = await res.blob();
      revokeActiveBlob();
      const url = URL.createObjectURL(blob);
      activeBlobUrlRef.current = url;
      const matched = listingMap.get(license.listingId);
      setPreviewLicense({
        license,
        title: license.title || matched?.title || `สื่อลิขสิทธิ์ #${license.id}`,
        blobUrl: url,
      });
    } catch (cause) {
      feedback.error(apiErrorMessage(cause, "ไม่สามารถเปิดอ่านไฟล์ได้", apiUrl));
    } finally {
      setLoadingPreviewId(null);
    }
  };

  return (
    <div className="min-w-0 w-full max-w-full space-y-5 overflow-x-hidden">
      {/* Header summary */}
      <section className="cosmo-card min-w-0 overflow-x-hidden rounded-3xl p-4 sm:p-6">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 sm:text-lg">
              <Store className="h-5 w-5 text-teal-600" />
              คลังสื่อการสอน (เช่าใช้ & เผยแพร่)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              ลิขสิทธิ์เช่าใช้รายเทอม (180 วัน) อัตรา 9–15 บาท/คน · ส่วนแบ่งรายได้ 75% ครูเจ้าของผลงาน / 25% แพลตฟอร์ม
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2">
            <Wallet className="h-4 w-4 text-emerald-700" />
            <div className="text-right">
              <p className="text-[10px] font-bold text-emerald-800">รายได้สะสมจากสื่อของฉัน (75%)</p>
              <p className="text-sm font-extrabold text-emerald-950">{totalEarningsThb.toLocaleString()} บาท</p>
            </div>
          </div>
        </div>
      </section>

      {loading ? (
        <section className="cosmo-card flex items-center gap-2 rounded-3xl p-6 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> กำลังโหลดคลังสื่อการสอน…
        </section>
      ) : (
        <>
          {/* Section A: คลังสื่อกลางให้เช่า */}
          <section className="cosmo-card min-w-0 overflow-x-hidden rounded-3xl p-4 sm:p-6">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
              <BookOpen className="h-4 w-4 shrink-0 text-blue-600" />
              (ก) คลังสื่อกลางให้เช่า ({listings.filter((l) => l.active).length} รายการ)
            </h3>
            {listings.filter((l) => l.active).length === 0 ? (
              <p className="mt-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center text-xs text-slate-500">
                ยังไม่มีสื่อในคลังกลางขณะนี้
              </p>
            ) : (
              <div className="mt-3 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">
                {listings.filter((l) => l.active).map((listing) => (
                  <article key={listing.id} className="flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4">
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                        <h4 className="min-w-0 break-words text-sm font-extrabold text-slate-900">{listing.title}</h4>
                        <span className="shrink-0 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold text-teal-800">
                          {listing.pricePerStudentThb} บาท/คน
                        </span>
                      </div>
                      <p className="mt-1 break-words text-[11px] text-slate-500">
                        โดย {listing.ownerTeacherName || "ครูผู้สอน"}
                        {listing.subjectName ? ` · ${listing.subjectName}` : ""}
                        {listing.gradeLevel ? ` (${listing.gradeLevel})` : ""}
                      </p>
                      {listing.description && (
                        <p className="mt-2 line-clamp-2 break-words text-xs text-slate-600">{listing.description}</p>
                      )}
                    </div>

                    <div className="mt-3 flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                      <span className="text-[10px] font-semibold text-slate-500">สัญญาเช่า 180 วัน · ลายน้ำดิจิทัล</span>
                      <button
                        type="button"
                        disabled={!classroomId}
                        onClick={() => setRentTarget(listing)}
                        className="rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        {classroomId ? "เช่าใช้ 180 วัน" : "เลือกห้องก่อนเช่า"}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* Section B: สื่อที่ฉันเผยแพร่ */}
          <section className="cosmo-card min-w-0 overflow-x-hidden rounded-3xl p-4 sm:p-6">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
              <FileText className="h-4 w-4 shrink-0 text-teal-600" />
              (ข) สื่อที่ฉันเผยแพร่ ({myListings.length} รายการ)
            </h3>

            <form onSubmit={handlePublish} className="mt-3 min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-extrabold text-slate-800">เผยแพร่ไฟล์ PDF จากเอกสารในห้องเรียนนี้</p>
              {documents.length === 0 ? (
                <p className="text-xs text-slate-500">
                  ห้องเรียนนี้ยังไม่มีเอกสาร PDF — กรุณาอัปโหลดไฟล์ PDF ที่แท็บ &ldquo;ตั้งค่า AI &amp; เอกสาร&rdquo; ก่อนเผยแพร่
                </p>
              ) : (
                <>
                  <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-bold text-slate-700">เลือกเอกสาร PDF *</label>
                      <select
                        value={effectiveDocId}
                        onChange={(e) => setSelectedDocId(e.target.value)}
                        className="w-full min-w-0 max-w-full truncate rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-900 sm:text-xs"
                      >
                        {documents.map((doc) => (
                          <option key={doc.id} value={String(doc.id)}>
                            {doc.fileName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-bold text-slate-700">ชื่อสื่อในคลังกลาง *</label>
                      <input
                        type="text"
                        value={pubTitle}
                        onChange={(e) => setPubTitle(e.target.value)}
                        placeholder={effectiveDoc ? effectiveDoc.fileName.replace(/\.pdf$/i, "") : "ชื่อสื่อการสอน"}
                        maxLength={200}
                        className="w-full min-w-0 max-w-full truncate rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-900 sm:text-xs"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-bold text-slate-700">ราคาเช่า (9–15 บาท/คน)</label>
                      <input
                        type="number"
                        min={9}
                        max={15}
                        value={pubPrice}
                        onChange={(e) => setPubPrice(Number(e.target.value))}
                        required
                        className="w-full min-w-0 max-w-full truncate rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-900 sm:text-xs"
                      />
                    </div>
                  </div>
                  <div className="min-w-0">
                    <label className="mb-1 block text-[11px] font-bold text-slate-700">คำอธิบายสื่อการสอน</label>
                    <textarea
                      rows={2}
                      value={pubDesc}
                      onChange={(e) => setPubDesc(e.target.value)}
                      placeholder="สรุปจุดเด่น เนื้อหา และระดับชั้นที่เหมาะสม..."
                      className="w-full min-w-0 max-w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-900 sm:text-xs"
                    />
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">
                      ส่วนแบ่งรายได้: <strong>75% ครูเจ้าของผลงาน</strong> / 25% แพลตฟอร์ม
                    </span>
                    <button
                      type="submit"
                      disabled={publishing}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                    >
                      {publishing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                      เผยแพร่สื่อ
                    </button>
                  </div>
                </>
              )}
            </form>

            {myListings.length > 0 && (
              <div className="mt-3 space-y-2">
                {myListings.map((item) => (
                  <div
                    key={item.id}
                    className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-bold text-slate-900">{item.title}</p>
                      <p className="text-[11px] text-slate-500">
                        ราคา {item.pricePerStudentThb} บาท/คน · สถานะ:{" "}
                        <span className={item.active ? "font-bold text-emerald-700" : "font-bold text-slate-500"}>
                          {item.active ? "กำลังเผยแพร่" : "ปิดเผยแพร่แล้ว"}
                        </span>
                      </p>
                    </div>
                    {item.active && (
                      <button
                        type="button"
                        onClick={() => void handleDeactivate(item)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> ปิดเผยแพร่
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Section C: สื่อที่เช่าใช้อยู่ */}
          <section className="cosmo-card min-w-0 overflow-x-hidden rounded-3xl p-4 sm:p-6">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
              <BadgeCheck className="h-4 w-4 shrink-0 text-indigo-600" />
              (ค) สื่อที่เช่าใช้อยู่ ({myLicenses.length} รายการ)
            </h3>
            {myLicenses.length === 0 ? (
              <p className="mt-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center text-xs text-slate-500">
                ยังไม่มีสื่อที่เช่าใช้งาน
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {myLicenses.map((lic) => {
                  const matched = listingMap.get(lic.listingId);
                  const daysLeft = getDaysRemaining(lic.expiresAt, lic.expired);
                  const isExpired = Boolean(lic.expired) || !lic.active || daysLeft <= 0;
                  const title = lic.title || matched?.title || `สื่อลิขสิทธิ์ #${lic.listingId}`;
                  return (
                    <div
                      key={lic.id}
                      className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <p className="break-words font-extrabold text-slate-900">{title}</p>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                              isExpired
                                ? "border-rose-200 bg-rose-50 text-rose-700"
                                : "border-emerald-200 bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            <CalendarClock className="h-3 w-3" />
                            {isExpired ? "หมดอายุแล้ว" : `เหลือ ${daysLeft} / 180 วัน`}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500">
                          ห้องเรียน #{lic.targetClassroomId} · นักเรียน {lic.enrolledStudentCount} คน · ค่าเช่ารวม{" "}
                          {lic.totalFeeThb} บาท (ครู {lic.teacherShareThb} / แพลตฟอร์ม {lic.platformFeeThb})
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={isExpired || loadingPreviewId === lic.id}
                        onClick={() => void handleOpenWatermarkedPreview(lic)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        {loadingPreviewId === lic.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                        เปิดดู (Read-only ลายน้ำ)
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* Rent 180-Day Breakdown Modal */}
      {rentTarget && typeof document !== "undefined"
        ? createPortal(
            <div
              className="animate-modal-backdrop fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
              role="presentation"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget && !renting) setRentTarget(null);
              }}
            >
              <section
                role="dialog"
                aria-modal="true"
                aria-labelledby="rent-modal-title"
                className="animate-modal-pop max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 id="rent-modal-title" className="text-base font-extrabold text-slate-900">
                    ยืนยันการเช่าสื่อการสอน 180 วัน
                  </h3>
                  <button
                    type="button"
                    disabled={renting}
                    onClick={() => setRentTarget(null)}
                    className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"
                    aria-label="ปิดหน้าต่าง"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-3 space-y-2.5 text-xs text-slate-700">
                  <p className="font-bold text-slate-900">{rentTarget.title}</p>
                  <div className="space-y-1.5 rounded-2xl border border-blue-200 bg-blue-50/70 p-3">
                    <p>
                      <strong>อัตราค่าเช่า:</strong> {rentTarget.pricePerStudentThb} บาท/คน (เรตคลังกลาง 9–15 บาท/คน)
                    </p>
                    <p>
                      <strong>การจัดสรรรายได้:</strong> 75% ครูเจ้าของผลงาน / 25% แพลตฟอร์ม
                    </p>
                    <p>
                      <strong>ระยะเวลาสิทธิ์:</strong> 180 วัน สำหรับห้องเรียน #{classroomId}
                    </p>
                  </div>
                  <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-teal-600" />
                    ไฟล์ที่เช่าจะแสดงผลแบบมีลายน้ำดิจิทัลเพื่อคุ้มครองลิขสิทธิ์ผู้สร้างสื่อ
                  </p>
                </div>

                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={renting}
                    onClick={() => setRentTarget(null)}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    disabled={renting}
                    onClick={() => void handleConfirmRent()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {renting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    ยืนยันเช่าใช้ 180 วัน
                  </button>
                </div>
              </section>
            </div>,
            document.body,
          )
        : null}

      {/* Read-only Watermarked PDF Preview Modal */}
      {previewLicense && typeof document !== "undefined"
        ? createPortal(
            <div
              className="animate-modal-backdrop fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs sm:p-6"
              role="presentation"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) closePreviewModal();
              }}
            >
              <section
                role="dialog"
                aria-modal="true"
                aria-labelledby="watermark-preview-title"
                className="animate-modal-pop flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
              >
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 sm:px-6">
                  <div className="min-w-0 flex-1">
                    <h3 id="watermark-preview-title" className="truncate text-sm font-extrabold text-slate-900">
                      {previewLicense.title}
                    </h3>
                    <p className="mt-0.5 flex items-center gap-1 text-[11px] font-bold text-amber-700">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                      แสดงผลแบบลายน้ำดิจิทัล ไม่อนุญาตให้ดาวน์โหลดไฟล์ต้นฉบับ
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => window.open(previewLicense.blobUrl, "_blank", "noopener,noreferrer")}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" /> เปิดแท็บใหม่
                    </button>
                    <button
                      type="button"
                      onClick={closePreviewModal}
                      className="rounded-xl p-2 text-slate-500 hover:bg-slate-100"
                      aria-label="ปิดหน้าต่างแสดงตัวอย่าง"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-100 bg-amber-50/70 px-4 py-2 text-[11px] text-amber-900 sm:px-6">
                  <span>หากบน iPhone/iPad แสดงผลไม่ครบทุกหน้า กด &ldquo;เปิดแท็บใหม่&rdquo; เพื่ออ่านเต็มจอได้</span>
                  <button
                    type="button"
                    onClick={() => window.open(previewLicense.blobUrl, "_blank", "noopener,noreferrer")}
                    className="inline-flex items-center gap-1 font-bold text-indigo-700 underline underline-offset-2"
                  >
                    <ExternalLink className="h-3 w-3 shrink-0" /> เปิดแท็บใหม่
                  </button>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto bg-slate-100">
                  <iframe
                    src={`${previewLicense.blobUrl}#toolbar=0`}
                    title={previewLicense.title}
                    className="h-[min(60dvh,520px)] w-full border-0"
                  />
                </div>
              </section>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
