"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Check, Cookie, ShieldCheck, SlidersHorizontal, Trash2, X } from "lucide-react";
import {
  clearAllLearnzyDeviceData,
  CookieConsentSnapshot,
  getCookieConsentSnapshot,
  OPEN_COOKIE_SETTINGS_EVENT,
  saveCookieConsent,
  subscribeCookieConsent,
} from "@/lib/cookieConsent";
import { useFeedback } from "@/components/FeedbackProvider";

export function CookieConsentBanner() {
  const router = useRouter();
  const feedback = useFeedback();
  const snapshot = useSyncExternalStore(
    subscribeCookieConsent,
    getCookieConsentSnapshot,
    (): CookieConsentSnapshot => "ssr",
  );

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [prefToggle, setPrefToggle] = useState(false);
  const [confirmClearStep, setConfirmClearStep] = useState(false);

  useEffect(() => {
    const handleOpen = () => {
      const current = getCookieConsentSnapshot();
      setPrefToggle(current === "all");
      setConfirmClearStep(false);
      setIsSettingsOpen(true);
    };
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, handleOpen);
    return () => window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, handleOpen);
  }, []);

  useEffect(() => {
    if (!isSettingsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsSettingsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isSettingsOpen]);

  if (snapshot === "ssr") return null;

  const showBanner = snapshot === "undecided" && !isSettingsOpen;

  const handleAcceptAll = () => {
    saveCookieConsent(true);
    setIsSettingsOpen(false);
    feedback.success("บันทึกการอนุญาตคุกกี้ทั้งหมดแล้ว ระบบจะจดจำธีม เสียง และประวัติแชตเก่าให้", "ตั้งค่าคุกกี้");
  };

  const handleNecessaryOnly = () => {
    saveCookieConsent(false);
    setIsSettingsOpen(false);
    feedback.info("เลือกใช้เฉพาะคุกกี้ที่จำเป็นแล้ว ระบบจะไม่บันทึกการตั้งค่าเสริมและประวัติแชตลงเครื่องถาวร", "ตั้งค่าคุกกี้");
  };

  const handleSaveCustom = () => {
    saveCookieConsent(prefToggle);
    setIsSettingsOpen(false);
    feedback.success(
      prefToggle
        ? "บันทึกการตั้งค่าคุกกี้แล้ว (เปิดใช้งานหมวดการตั้งค่าและประสบการณ์การเรียน)"
        : "บันทึกการตั้งค่าคุกกี้แล้ว (ใช้เฉพาะหมวดที่จำเป็นเท่านั้น)",
      "ตั้งค่าคุกกี้",
    );
  };

  const handleClearAllDeviceData = () => {
    if (!confirmClearStep) {
      setConfirmClearStep(true);
      return;
    }
    clearAllLearnzyDeviceData();
    setConfirmClearStep(false);
    setIsSettingsOpen(false);
    feedback.info("ล้างข้อมูล Learnzy ทั้งหมดในเครื่องนี้และออกจากระบบเรียบร้อยแล้ว", "ล้างข้อมูลอุปกรณ์");
    router.replace("/login");
  };

  return (
    <>
      {/* แถบขออนุญาตใช้คุกกี้ด้านล่างหน้าจอ (กะทัดรัดบนมือถือ ไม่บังช่องพิมพ์มากเกินไป) */}
      {showBanner && (
        <aside
          role="region"
          aria-label="การขออนุญาตใช้คุกกี้และการจัดเก็บข้อมูลในอุปกรณ์"
          className="animate-card-rise fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-[80] mx-auto max-w-3xl rounded-2xl border border-amber-300 bg-[#FFFDF8] p-3 shadow-2xl sm:inset-x-5 sm:bottom-5 sm:rounded-3xl sm:border-2 sm:p-5"
        >
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3.5">
            <div className="flex items-start gap-2.5 sm:gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-amber-300 bg-amber-100 text-amber-800 sm:h-10 sm:w-10 sm:rounded-2xl">
                <Cookie className="h-4 w-4 sm:h-5 sm:w-5" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-xs font-extrabold text-slate-900 sm:text-sm">
                    ขออนุญาตใช้คุกกี้
                  </p>
                  <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-800">
                    <ShieldCheck className="h-3 w-3" /> ไม่มีโฆษณา
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-4 text-slate-600 sm:mt-1 sm:text-xs sm:leading-5">
                  ใช้เฉพาะข้อมูลจำเป็นสำหรับเข้าสู่ระบบ และจดจำธีม/เสียง/ประวัติแชตเมื่อคุณอนุญาต
                </p>
              </div>
            </div>

            <div className="grid shrink-0 grid-cols-3 gap-1.5 sm:flex sm:flex-nowrap sm:items-center sm:gap-2">
              <button
                type="button"
                onClick={() => {
                  setPrefToggle(false);
                  setConfirmClearStep(false);
                  setIsSettingsOpen(true);
                }}
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-2 text-[11px] font-bold text-slate-700 transition hover:bg-slate-50 sm:rounded-2xl sm:px-3 sm:text-xs"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                <span>ตั้งค่า</span>
              </button>
              <button
                type="button"
                onClick={handleNecessaryOnly}
                className="rounded-xl border border-slate-200 bg-white px-2 py-2 text-[11px] font-bold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 sm:rounded-2xl sm:px-3.5 sm:text-xs"
              >
                เฉพาะจำเป็น
              </button>
              <button
                type="button"
                onClick={handleAcceptAll}
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-blue-600 px-2.5 py-2 text-[11px] font-bold text-white shadow-xs transition hover:bg-blue-700 sm:rounded-2xl sm:px-4 sm:text-xs"
              >
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>ยอมรับ</span>
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* หน้าต่างตั้งค่าคุกกี้ละเอียด + ล้างข้อมูลอุปกรณ์ (Bottom sheet บนมือถือ) */}
      {isSettingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cookie-settings-title"
          className="animate-modal-backdrop fixed inset-0 z-[95] flex items-end justify-center bg-slate-900/65 p-0 backdrop-blur-xs sm:items-center sm:p-5"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsSettingsOpen(false);
          }}
        >
          <div className="animate-modal-pop flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border-t-2 border-amber-200 bg-[#FFFDF8] shadow-2xl sm:rounded-[2rem] sm:border-2">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-amber-200/80 bg-amber-50/75 px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-amber-300 bg-amber-100 text-amber-800">
                  <Cookie className="h-5 w-5" />
                </span>
                <div>
                  <h2 id="cookie-settings-title" className="text-sm font-extrabold text-slate-900 sm:text-base">
                    ตั้งค่าคุกกี้และข้อมูลในเบราว์เซอร์
                  </h2>
                  <p className="text-[11px] text-slate-600">
                    เลือกอนุญาตได้ตามต้องการตามหลัก PDPA
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className="rounded-xl p-1.5 text-slate-500 transition hover:bg-white hover:text-slate-800"
                aria-label="ปิดหน้าต่างตั้งค่าคุกกี้"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4 text-xs leading-5 text-slate-700">
              {/* หมวดที่ 1: จำเป็น */}
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold text-slate-900 sm:text-sm">
                    1. คุกกี้และข้อมูลที่จำเป็น (Strictly Necessary)
                  </h3>
                  <span className="shrink-0 rounded-full border border-teal-300 bg-teal-100 px-2.5 py-0.5 text-[10px] font-extrabold text-teal-900">
                    เปิดตลอดเวลา
                  </span>
                </div>
                <p className="mt-1.5 text-slate-600">
                  จำเป็นต่อการเข้าสู่ระบบ การรักษาความปลอดภัยของเซสชัน การเลือกห้องเรียนปัจจุบัน และบันทึกการยอมรับข้อกำหนด PDPA
                </p>
              </div>

              {/* หมวดที่ 2: การตั้งค่าและประสบการณ์การเรียน */}
              <div className="rounded-2xl border border-blue-200 bg-blue-50/40 p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-xs font-extrabold text-blue-950 sm:text-sm">
                    2. การจดจำการตั้งค่าและประสบการณ์การเรียน
                  </h3>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefToggle}
                    aria-label="อนุญาตการจดจำการตั้งค่าและประสบการณ์การเรียน"
                    onClick={() => setPrefToggle((prev) => !prev)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition ${
                      prefToggle ? "bg-blue-600" : "bg-slate-300"
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition ${
                        prefToggle ? "translate-x-6" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>
                <p className="mt-1.5 text-slate-600">
                  ใช้จดจำโหมดมืด/สว่าง, การเปิด-ปิดเสียงเอฟเฟกต์, ประวัติแชตเก่าใน Sidebar และสถิติคอมโบ/เหรียญตราบนอุปกรณ์นี้
                  (หากปิด ระบบจะยังใช้งานได้ปกติ แต่ไม่จดจำค่าเหล่านี้ข้ามรอบเปิดเบราว์เซอร์)
                </p>
              </div>

              {/* หมวดที่ 3: โฆษณาและการติดตาม */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold text-slate-800 sm:text-sm">
                    3. คุกกี้โฆษณาและการติดตามข้ามเว็บไซต์
                  </h3>
                  <span className="shrink-0 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[10px] font-bold text-slate-500">
                    ไม่ใช้งาน (0 รายการ)
                  </span>
                </div>
                <p className="mt-1 text-slate-500">
                  Learnzy ไม่มีการติดตั้งคุกกี้โฆษณาหรือส่งข้อมูลพฤติกรรมไปให้แพลตฟอร์มโฆษณาภายนอก
                </p>
              </div>

              {/* ล้างข้อมูลสำหรับคอมพิวเตอร์ส่วนรวม / ห้องแล็บ */}
              <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-3.5">
                <p className="text-xs font-extrabold text-rose-900">
                  ใช้งานบนคอมพิวเตอร์ห้องแล็บ / เครื่องส่วนรวม?
                </p>
                <p className="mt-1 text-[11px] text-rose-800/90">
                  กดปุ่มด้านล่างเพื่อล้างประวัติแชตเก่า การตั้งค่า คุกกี้ และออกจากระบบบนเครื่องนี้ทันที
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleClearAllDeviceData}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                      confirmClearStep
                        ? "bg-rose-600 text-white hover:bg-rose-700"
                        : "border border-rose-300 bg-white text-rose-700 hover:bg-rose-100"
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {confirmClearStep ? "กดอีกครั้งเพื่อยืนยันล้างข้อมูลทั้งหมด" : "ล้างข้อมูล Learnzy ในเครื่องนี้ทั้งหมด"}
                  </button>
                  {confirmClearStep && (
                    <button
                      type="button"
                      onClick={() => setConfirmClearStep(false)}
                      className="text-[11px] font-semibold text-slate-500 hover:text-slate-700"
                    >
                      ยกเลิก
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid shrink-0 grid-cols-3 gap-1.5 border-t border-slate-200 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:flex sm:flex-wrap sm:items-center sm:justify-end sm:gap-2 sm:px-5 sm:py-3.5">
              <button
                type="button"
                onClick={handleNecessaryOnly}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-50 sm:rounded-2xl sm:px-3.5 sm:py-2 sm:text-xs"
              >
                เฉพาะจำเป็น
              </button>
              <button
                type="button"
                onClick={handleSaveCustom}
                className="rounded-xl bg-teal-600 px-2.5 py-2.5 text-[11px] font-bold text-white transition hover:bg-teal-700 sm:rounded-2xl sm:px-4 sm:py-2 sm:text-xs"
              >
                บันทึกที่เลือก
              </button>
              <button
                type="button"
                onClick={handleAcceptAll}
                className="rounded-xl bg-blue-600 px-2.5 py-2.5 text-[11px] font-bold text-white transition hover:bg-blue-700 sm:rounded-2xl sm:px-4 sm:py-2 sm:text-xs"
              >
                ยอมรับทั้งหมด
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
