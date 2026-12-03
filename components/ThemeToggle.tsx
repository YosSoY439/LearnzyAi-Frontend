"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { COOKIE_CONSENT_CHANGE_EVENT, hasPreferenceStorageConsent } from "@/lib/cookieConsent";

const THEME_STORAGE_KEY = "learnzy-theme-v2";
const THEME_EVENT = "learnzy-theme-change";
type LearnZyTheme = "light" | "dark";

let memoryTheme: LearnZyTheme | null = null;

function applyTheme(theme: LearnZyTheme) {
  if (typeof document === "undefined") return;
  if (theme === "dark") {
    document.documentElement.dataset.theme = "dark";
  } else {
    delete document.documentElement.dataset.theme;
  }
}

function getThemeSnapshot(): LearnZyTheme {
  if (typeof window === "undefined") return "light";
  if (hasPreferenceStorageConsent()) {
    try {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === "dark" || stored === "light") return stored;
      return "light";
    } catch {
      return memoryTheme ?? "light";
    }
  }
  return memoryTheme ?? "light";
}

function getServerSnapshot(): LearnZyTheme {
  return "light";
}

function subscribeTheme(callback: () => void) {
  const onExternalReset = () => {
    memoryTheme = null;
    callback();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === THEME_STORAGE_KEY || event.key === "learnzy-cookie-consent-v1") {
      memoryTheme = null;
      callback();
    }
  };
  const onThemeEvent = (event: Event) => {
    if (!(event instanceof CustomEvent) || !event.detail?.local) {
      memoryTheme = null;
    }
    callback();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(COOKIE_CONSENT_CHANGE_EVENT, onExternalReset);
  window.addEventListener(THEME_EVENT, onThemeEvent);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(COOKIE_CONSENT_CHANGE_EVENT, onExternalReset);
    window.removeEventListener(THEME_EVENT, onThemeEvent);
  };
}

function setStoredTheme(next: LearnZyTheme) {
  memoryTheme = next;
  applyTheme(next);
  try {
    if (hasPreferenceStorageConsent()) {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } else {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: { local: true } }));
}

export function ThemeSync() {
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerSnapshot);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  return null;
}

export function ThemeToggle({ className = "", variant = "glass" }: { className?: string; variant?: "glass" | "surface" }) {
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerSnapshot);

  const toggle = () => {
    setStoredTheme(theme === "light" ? "dark" : "light");
  };

  if (variant === "surface") {
    return (
      <button
        type="button"
        onClick={toggle}
        title={theme === "light" ? "สลับเป็นโหมดกลางคืน (Dark)" : "สลับเป็นโหมดสว่าง (Light)"}
        aria-label={theme === "light" ? "สลับเป็นโหมดกลางคืน" : "สลับเป็นโหมดสว่าง"}
        className={`flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-xs transition hover:bg-slate-50 hover:text-slate-900 ${className}`}
      >
        {theme === "light" ? <Moon className="h-4 w-4 text-slate-600" /> : <Sun className="h-4 w-4 text-amber-500" />}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      title={theme === "light" ? "สลับเป็นโหมดกลางคืน (Dark)" : "สลับเป็นโหมดสว่าง (Light)"}
      aria-label={theme === "light" ? "สลับเป็นโหมดกลางคืน" : "สลับเป็นโหมดสว่าง"}
      className={`inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20 ${className}`}
    >
      {theme === "light" ? (
        <>
          <Moon className="h-3.5 w-3.5 text-slate-200" />
          <span className="hidden sm:inline">โหมดกลางคืน</span>
        </>
      ) : (
        <>
          <Sun className="h-3.5 w-3.5 text-amber-300" />
          <span className="hidden sm:inline">โหมดสว่าง</span>
        </>
      )}
    </button>
  );
}
