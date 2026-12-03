"use client";

import { AUTH_CHANGE_EVENT } from "@/lib/auth";

const COOKIE_CONSENT_STORAGE_KEY = "learnzy-cookie-consent-v1";
export const COOKIE_CONSENT_CHANGE_EVENT = "learnzy-cookie-consent-changed";
export const OPEN_COOKIE_SETTINGS_EVENT = "learnzy-open-cookie-settings";
const COOKIE_PREF_NAME = "learnzy_cookie_pref";
const COOKIE_CONSENT_VERSION = "1.0";

export type CookieConsentSnapshot = "ssr" | "undecided" | "necessary" | "all";

interface StoredCookieConsent {
  version: string;
  necessary: true;
  preferences: boolean;
  updatedAt: string;
}

function readStoredConsent(): StoredCookieConsent | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredCookieConsent>;
    if (parsed.version !== COOKIE_CONSENT_VERSION || typeof parsed.preferences !== "boolean") {
      return null;
    }
    return {
      version: parsed.version,
      necessary: true,
      preferences: parsed.preferences,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
  } catch {
    return null;
  }
}

export function getCookieConsentSnapshot(): CookieConsentSnapshot {
  if (typeof window === "undefined") return "ssr";
  const stored = readStoredConsent();
  if (!stored) return "undecided";
  return stored.preferences ? "all" : "necessary";
}

/**
 * อนุญาตให้เก็บข้อมูลหมวด "การตั้งค่าและประสบการณ์การเรียน" (ธีม, เสียง, ประวัติแชตเก่า, คอมโบ)
 * เฉพาะเมื่อผู้ใช้งานกดอนุญาตแล้วเท่านั้น (Opt-in ตาม PDPA)
 */
export function hasPreferenceStorageConsent(): boolean {
  const stored = readStoredConsent();
  return Boolean(stored?.preferences);
}

export function subscribeCookieConsent(callback: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onChange = () => callback();
  window.addEventListener("storage", onChange);
  window.addEventListener(COOKIE_CONSENT_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(COOKIE_CONSENT_CHANGE_EVENT, onChange);
  };
}

function purgePreferenceStorage(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem("learnzy-theme-v2");
    window.localStorage.removeItem("learnzy-sound-fx-v1");
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (
        key &&
        (key.startsWith("learnzy-chat-archives-v1:") ||
          key.startsWith("learnzy-archive-cursor-v1:") ||
          key.startsWith("learnzy-gamify-v1:"))
      ) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => window.localStorage.removeItem(key));
  } catch {
    // ignore storage errors
  }
}

export function saveCookieConsent(allowPreferences: boolean): void {
  if (typeof window === "undefined") return;
  const payload: StoredCookieConsent = {
    version: COOKIE_CONSENT_VERSION,
    necessary: true,
    preferences: allowPreferences,
    updatedAt: new Date().toISOString(),
  };
  try {
    window.localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, JSON.stringify(payload));
    const secureFlag = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${COOKIE_PREF_NAME}=${allowPreferences ? "all" : "necessary"}; path=/; max-age=15552000; SameSite=Lax${secureFlag}`;
    if (!allowPreferences) {
      purgePreferenceStorage();
    }
  } catch {
    // ignore storage/cookie errors
  }
  window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_CHANGE_EVENT));
}

/**
 * ล้างข้อมูล Learnzy ทั้งหมดในอุปกรณ์นี้ (เหมาะสำหรับเครื่องคอมพิวเตอร์ห้องแล็บ/ส่วนรวม)
 */
export function clearAllLearnzyDeviceData(): void {
  if (typeof window === "undefined") return;
  try {
    const lsKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith("learnzy-")) lsKeys.push(k);
    }
    lsKeys.forEach((k) => window.localStorage.removeItem(k));

    const ssKeys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith("learnzy-")) ssKeys.push(k);
    }
    ssKeys.forEach((k) => window.sessionStorage.removeItem(k));

    document.cookie = `${COOKIE_PREF_NAME}=; path=/; max-age=0; SameSite=Lax`;
    delete document.documentElement.dataset.theme;
  } catch {
    // ignore cleanup errors
  }
  window.dispatchEvent(new CustomEvent(AUTH_CHANGE_EVENT));
  window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_CHANGE_EVENT));
  window.dispatchEvent(new Event("learnzy-theme-change"));
}

export function openCookieSettingsModal(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_COOKIE_SETTINGS_EVENT));
  }
}
