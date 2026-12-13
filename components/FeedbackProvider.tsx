"use client";

import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Trash2,
  X,
} from "lucide-react";

type ToastTone = "success" | "error" | "warning" | "info";

interface ToastItem {
  id: number;
  tone: ToastTone;
  title?: string;
  message: string;
  durationMs: number;
}

interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
}

interface PendingConfirm {
  options: ConfirmOptions;
  resolve: (accepted: boolean) => void;
}

interface FeedbackContextValue {
  notify: (message: string, tone?: ToastTone, title?: string) => void;
  success: (message: string, title?: string) => void;
  error: (message: string, title?: string) => void;
  warning: (message: string, title?: string) => void;
  info: (message: string, title?: string) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const FeedbackContext = createContext<FeedbackContextValue | null>(null);

const TONE_META: Record<
  ToastTone,
  {
    defaultTitle: string;
    border: string;
    iconBg: string;
    iconColor: string;
    barColor: string;
    Icon: typeof CheckCircle2;
  }
> = {
  success: {
    defaultTitle: "สำเร็จ",
    border: "border-emerald-200/90",
    iconBg: "bg-emerald-100",
    iconColor: "text-emerald-600",
    barColor: "bg-emerald-500",
    Icon: CheckCircle2,
  },
  error: {
    defaultTitle: "เกิดข้อผิดพลาด",
    border: "border-rose-200/90",
    iconBg: "bg-rose-100",
    iconColor: "text-rose-600",
    barColor: "bg-rose-500",
    Icon: AlertCircle,
  },
  warning: {
    defaultTitle: "ข้อควรระวัง",
    border: "border-amber-200/90",
    iconBg: "bg-amber-100",
    iconColor: "text-amber-600",
    barColor: "bg-amber-500",
    Icon: AlertTriangle,
  },
  info: {
    defaultTitle: "แจ้งเตือน",
    border: "border-violet-200/90",
    iconBg: "bg-violet-100",
    iconColor: "text-violet-600",
    barColor: "bg-violet-500",
    Icon: Info,
  },
};

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const pendingConfirmRef = useRef<PendingConfirm | null>(null);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, number>>(new Map());

  const clearToastTimer = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  const dismissToast = useCallback((id: number) => {
    clearToastTimer(id);
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, [clearToastTimer]);

  const notify = useCallback(
    (rawMessage: string, tone: ToastTone = "info", title?: string) => {
      const message = rawMessage.trim();
      if (!message) return;
      const durationMs = tone === "error" ? 6000 : 4200;
      const id = nextIdRef.current++;

      setToasts((prev) => {
        const deduped = prev.filter((item) => {
          const isDup = item.message === message && item.tone === tone;
          if (isDup) clearToastTimer(item.id);
          return !isDup;
        });
        const kept = deduped.slice(-3);
        const keptIds = new Set(kept.map((item) => item.id));
        deduped.forEach((item) => {
          if (!keptIds.has(item.id)) clearToastTimer(item.id);
        });
        return [...kept, { id, tone, title, message, durationMs }];
      });

      const timer = window.setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, durationMs);
      timersRef.current.set(id, timer);
    },
    [clearToastTimer],
  );

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      const prev = pendingConfirmRef.current;
      if (prev) prev.resolve(false);
      const next: PendingConfirm = { options, resolve };
      pendingConfirmRef.current = next;
      setPendingConfirm(next);
    });
  }, []);

  const finishConfirm = useCallback((accepted: boolean) => {
    const current = pendingConfirmRef.current;
    pendingConfirmRef.current = null;
    setPendingConfirm(null);
    if (current) current.resolve(accepted);
  }, []);

  useEffect(() => {
    if (!pendingConfirm) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finishConfirm(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingConfirm, finishConfirm]);

  useEffect(() => {
    const map = timersRef.current;
    return () => {
      map.forEach((timer) => window.clearTimeout(timer));
      map.clear();
      const pending = pendingConfirmRef.current;
      pendingConfirmRef.current = null;
      if (pending) pending.resolve(false);
    };
  }, []);

  const value = useMemo<FeedbackContextValue>(
    () => ({
      notify,
      success: (msg, title) => notify(msg, "success", title),
      error: (msg, title) => notify(msg, "error", title),
      warning: (msg, title) => notify(msg, "warning", title),
      info: (msg, title) => notify(msg, "info", title),
      confirm,
    }),
    [notify, confirm],
  );

  return (
    <FeedbackContext.Provider value={value}>
      {children}

      {/* Floating Cosmo Toast Stack (Top-Right) */}
      {toasts.length > 0 && (
        <div
          className="pointer-events-none fixed inset-x-3 top-[max(4.25rem,calc(env(safe-area-inset-top)+3.5rem))] z-[90] flex flex-col gap-2 sm:inset-x-auto sm:right-4 sm:top-4 sm:w-[23rem] sm:gap-2.5"
          aria-live="polite"
          aria-label="การแจ้งเตือนของระบบ"
        >
          {toasts.map((toast) => {
            const meta = TONE_META[toast.tone];
            const Icon = meta.Icon;
            return (
              <div
                key={toast.id}
                role={toast.tone === "error" ? "alert" : "status"}
                className={`animate-toast-in pointer-events-auto relative overflow-hidden rounded-2xl border ${meta.border} bg-white/95 p-3.5 shadow-[0_18px_40px_rgba(24,18,68,0.18)] backdrop-blur-md`}
              >
                <div className="flex items-start gap-3">
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${meta.iconBg} ${meta.iconColor}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <p className="text-xs font-extrabold text-slate-900">
                      {toast.title || meta.defaultTitle}
                    </p>
                    <p className="mt-0.5 text-xs leading-5 text-slate-600 break-words">
                      {toast.message}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissToast(toast.id)}
                    className="-mr-1 -mt-1 inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-full p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                    aria-label="ปิดการแจ้งเตือน"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="absolute inset-x-0 bottom-0 h-1 bg-slate-100/80">
                  <div
                    className={`animate-toast-progress h-full ${meta.barColor}`}
                    style={{ animationDuration: `${toast.durationMs}ms` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Custom Cosmo Confirm Modal (แทน window.confirm เดิมของเบราว์เซอร์) */}
      {pendingConfirm && (() => {
        const isDanger = (pendingConfirm.options.tone || "danger") === "danger";
        return (
          <div
            className="animate-modal-backdrop fixed inset-0 z-[95] flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) finishConfirm(false);
            }}
          >
            <section
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="cosmo-confirm-title"
              className="animate-modal-pop max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-indigo-100 bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl sm:p-6"
            >
              <div className="flex items-start gap-3.5">
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
                    isDanger ? "bg-rose-100 text-rose-600" : "bg-violet-100 text-violet-700"
                  }`}
                >
                  {isDanger ? <Trash2 className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
                </div>
                <div className="min-w-0 flex-1">
                  <h2 id="cosmo-confirm-title" className="text-base font-extrabold text-slate-900">
                    {pendingConfirm.options.title}
                  </h2>
                  {pendingConfirm.options.description && (
                    <p className="mt-1.5 text-xs leading-5 text-slate-600 break-words">
                      {pendingConfirm.options.description}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-6 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => finishConfirm(false)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  {pendingConfirm.options.cancelLabel || "ยกเลิก"}
                </button>
                <button
                  type="button"
                  onClick={() => finishConfirm(true)}
                  className={`rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition ${
                    isDanger
                      ? "bg-rose-600 hover:bg-rose-700"
                      : "cosmo-user-bubble hover:brightness-105"
                  }`}
                >
                  {pendingConfirm.options.confirmLabel || (isDanger ? "ยืนยันลบ" : "ยืนยัน")}
                </button>
              </div>
            </section>
          </div>
        );
      })()}
    </FeedbackContext.Provider>
  );
}

export function useFeedback(): FeedbackContextValue {
  const ctx = useContext(FeedbackContext);
  if (!ctx) {
    throw new Error("useFeedback must be used within FeedbackProvider");
  }
  return ctx;
}
