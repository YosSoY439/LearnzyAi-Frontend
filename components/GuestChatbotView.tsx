"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUp, HelpCircle, Info, Lock, LogIn, RotateCcw, ShieldAlert } from "lucide-react";
import { API_URL } from "@/lib/auth";
import { apiErrorMessage } from "@/lib/apiError";
import { LearnZyMascotAvatar, LearnZyMascotFull } from "@/components/LearnZyMascot";
import { RichMarkdown } from "@/components/RichMarkdown";
import { useFeedback } from "@/components/FeedbackProvider";

interface GuestMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  requiresLogin?: boolean;
  reason?: string;
}

const GUEST_QUICK_QUESTIONS = [
  "Learnzy คืออะไร และต่างจาก AI ทั่วไปยังไง?",
  "นักเรียนต้องเข้าสู่ระบบและขอเข้าห้องเรียนยังไง?",
  "ครูผู้สอนทำอะไรในระบบ Learnzy ได้บ้าง?",
  "ใครเป็นคนเพิ่มหรือลบบัญชีนักเรียนและครู?",
];

const INITIAL_WELCOME_MESSAGE: GuestMessage = {
  id: "guest-welcome",
  role: "assistant",
  content:
    "สวัสดีครับ! ผมคือผู้ช่วยแนะนำระบบ **Learnzy** (โหมดผู้เยี่ยมชม)\n\n" +
    "คุณสามารถสอบถามข้อมูลเกี่ยวกับการใช้งานระบบนี้ได้เลยโดย **ไม่เก็บประวัติแชต** เช่น วิธีเข้าสู่ระบบ การขอเข้าห้องเรียนด้วยรหัส 6 หลัก หรือฟีเจอร์สำหรับนักเรียน ครู และผู้ดูแลโรงเรียน\n\n" +
    "หากต้องการเริ่มเรียนทีละขั้นกับพี่ LZ ผู้ช่วยสอน AI ทำโจทย์ หรือทำควิซทวนความเข้าใจในห้องเรียน กรุณากด **เข้าสู่ระบบ** ก่อนนะครับ",
};

export function GuestChatbotView() {
  // เก็บเฉพาะในหน่วยความจำชั่วคราว (ไม่บันทึกลง localStorage, sessionStorage หรือฐานข้อมูล)
  const [messages, setMessages] = useState<GuestMessage[]>([INITIAL_WELCOME_MESSAGE]);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [loginAlertText, setLoginAlertText] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextIdRef = useRef(1);
  const feedback = useFeedback();
  const requestAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      requestAbortRef.current?.abort();
      requestAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, isSending]);

  const sendGuestQuestion = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || isSending || requestAbortRef.current) return;

    const controller = new AbortController();
    requestAbortRef.current = controller;

    const userMsg: GuestMessage = {
      id: `guest-u-${nextIdRef.current++}`,
      role: "user",
      content: clean,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setIsSending(true);

    try {
      const response = await fetch(`${API_URL}/guest/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: clean }),
        signal: controller.signal,
      });
      const data = (await response.json().catch(() => ({}))) as {
        reply?: string;
        requiresLogin?: boolean;
        reason?: string;
        message?: string;
        error?: string;
      };
      if (controller.signal.aborted) return;
      if (!response.ok) {
        throw new Error(data.message || data.error || "ไม่สามารถส่งคำถามได้ในขณะนี้");
      }

      const requiresLogin = Boolean(data.requiresLogin);
      const replyText = (data.reply || "").trim() || "ขออภัยครับ ไม่สามารถตอบคำถามนี้ได้ในขณะนี้";
      const assistantMsg: GuestMessage = {
        id: `guest-a-${nextIdRef.current++}`,
        role: "assistant",
        content: replyText,
        requiresLogin,
        reason: data.reason,
      };
      setMessages((prev) => [...prev, assistantMsg]);

      if (requiresLogin) {
        const alertMsg =
          data.reason === "USAGE_REQUIRES_LOGIN"
            ? "กรุณาเข้าสู่ระบบก่อนเริ่มติวบทเรียน ทำโจทย์ หรือใช้งานห้องเรียน"
            : "โหมดผู้เยี่ยมชมถามได้เฉพาะข้อมูลเกี่ยวกับระบบ Learnzy กรุณาเข้าสู่ระบบก่อนใช้งาน";
        setLoginAlertText(alertMsg);
        feedback.warning(alertMsg, "กรุณาเข้าสู่ระบบก่อน");
      } else {
        setLoginAlertText("");
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      const errMsg = apiErrorMessage(cause, "เชื่อมต่อแชทบอทผู้เยี่ยมชมไม่ได้", API_URL);
      feedback.error(errMsg);
      setMessages((prev) => [
        ...prev,
        {
          id: `guest-err-${nextIdRef.current++}`,
          role: "assistant",
          content: `ขออภัยครับ ระบบเชื่อมต่อไม่สำเร็จ (${errMsg}) กรุณาลองส่งคำถามอีกครั้ง`,
        },
      ]);
    } finally {
      if (requestAbortRef.current === controller) {
        requestAbortRef.current = null;
        setIsSending(false);
        inputRef.current?.focus();
      }
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendGuestQuestion(input);
  };

  const resetGuestChat = () => {
    requestAbortRef.current?.abort();
    requestAbortRef.current = null;
    setIsSending(false);
    setMessages([INITIAL_WELCOME_MESSAGE]);
    setLoginAlertText("");
    setInput("");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* แถบต้อนรับโหมดผู้เยี่ยมชม + แจ้งขอบเขตการใช้งาน (แถวเดียวกะทัดรัดบนมือถือ) */}
      <section className="flex items-center justify-between gap-2 border-b border-amber-200/80 bg-amber-50/70 px-3 py-2 sm:px-6 sm:py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2.5 py-1 text-[11px] font-extrabold text-amber-950">
            <Info className="h-3.5 w-3.5" /> ผู้เยี่ยมชม
          </span>
          <p className="hidden truncate text-xs font-medium text-slate-700 sm:block">
            ถามได้เฉพาะข้อมูลเกี่ยวกับระบบ Learnzy · <strong>ไม่เก็บประวัติแชต</strong>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {messages.length > 1 && (
            <button
              type="button"
              onClick={resetGuestChat}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-50 sm:px-3"
            >
              <RotateCcw className="h-3 w-3" /> เริ่มใหม่
            </button>
          )}
          <Link
            href="/login"
            className="cosmo-user-bubble inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold text-white shadow-xs sm:px-3.5"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span className="sm:hidden">เข้าสู่ระบบ</span>
            <span className="hidden sm:inline">เข้าสู่ระบบเพื่อเริ่มเรียน</span>
          </Link>
        </div>
      </section>

      {/* แถบแจ้งเตือนเด่นชัดเมื่อผู้เยี่ยมชมถามนอกเรื่องหรือต้องการใช้งานจริง */}
      {loginAlertText && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900 sm:px-6"
        >
          <span className="flex items-center gap-2 font-bold">
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600" />
            {loginAlertText}
          </span>
          <Link
            href="/login"
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-600 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-rose-700"
          >
            <Lock className="h-3 w-3" /> ไปหน้าเข้าสู่ระบบ
          </Link>
        </div>
      )}

      {/* พื้นที่สนทนาชั่วคราว (ไม่เก็บประวัติ) */}
      <div className="flex-1 space-y-3.5 overflow-y-auto px-3 py-3.5 sm:space-y-4 sm:px-6 sm:py-5">
        {/* การ์ดแนะนำสั้น ๆ ด้านบนตอนเริ่มเข้าเว็บ (ซ่อนอัตโนมัติบนมือถือเมื่อเริ่มถามแล้ว) */}
        <div className={`mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs sm:rounded-3xl sm:p-5 ${messages.length > 1 ? "hidden sm:block" : ""}`}>
          <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:text-left">
            <LearnZyMascotFull size={64} className="shrink-0 animate-mascot-float sm:h-[74px] sm:w-[74px]" />
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-extrabold text-slate-900 sm:text-lg">
                ยินดีต้อนรับสู่ Learnzy — ลองถามข้อมูลเกี่ยวกับระบบนี้ได้เลย
              </h2>
              <p className="mt-1 text-xs leading-5 text-slate-600">
                ผู้ช่วยแชทบอทหน้านี้ตอบเฉพาะคำถามเกี่ยวกับระบบ Learnzy โดยไม่บันทึกประวัติการคุย หากต้องการเข้าห้องเรียน เรียนทีละขั้น หรือทำควิซทวนความเข้าใจกับพี่ LZ กรุณาเข้าสู่ระบบก่อน
              </p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3 sm:mt-3.5 sm:gap-2">
            {GUEST_QUICK_QUESTIONS.map((question) => (
              <button
                key={question}
                type="button"
                disabled={isSending}
                onClick={() => void sendGuestQuestion(question)}
                className="cosmo-action-chip inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-left text-xs font-semibold disabled:opacity-40"
              >
                <HelpCircle className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                <span>{question}</span>
              </button>
            ))}
          </div>
        </div>

        {/* รายการข้อความในรอบปัจจุบัน */}
        <div className="mx-auto max-w-2xl space-y-3 sm:space-y-3.5">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex items-start gap-2.5 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              {msg.role === "assistant" && (
                <LearnZyMascotAvatar size={34} className="mt-0.5 hidden shrink-0 sm:block" />
              )}
              <div
                className={`rounded-2xl px-3.5 py-2.5 text-[14.5px] shadow-xs sm:rounded-3xl sm:px-4 sm:py-3 sm:text-sm ${
                  msg.role === "user"
                    ? "cosmo-user-bubble max-w-[86%] rounded-tr-md text-white sm:max-w-[80%]"
                    : msg.requiresLogin
                      ? "w-full rounded-tl-md border-2 border-amber-300 bg-amber-50/90 text-slate-800 sm:w-auto sm:max-w-[85%]"
                      : "w-full rounded-tl-md border border-slate-200 bg-white text-slate-800 sm:w-auto sm:max-w-[85%]"
                }`}
              >
                {msg.role === "assistant" && (
                  <div className="mb-1.5 flex items-center gap-1.5 border-b border-slate-100 pb-1 sm:hidden">
                    <LearnZyMascotAvatar size={20} className="shrink-0" />
                    <span className="text-[11px] font-extrabold text-blue-700">Learnzy Assistant</span>
                  </div>
                )}
                {msg.role === "user" ? (
                  <p className="whitespace-pre-wrap leading-6 font-medium">{msg.content}</p>
                ) : (
                  <>
                    {msg.requiresLogin && (
                      <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-950">
                        <Lock className="h-3 w-3" /> ต้องเข้าสู่ระบบก่อนใช้งาน
                      </div>
                    )}
                    <RichMarkdown content={msg.content} />
                    {msg.requiresLogin && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-amber-200/80 pt-2.5">
                        <Link
                          href="/login"
                          className="cosmo-user-bubble inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-xs"
                        >
                          <LogIn className="h-3.5 w-3.5" /> เข้าสู่ระบบ Learnzy
                        </Link>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          ))}

          {isSending && (
            <div className="flex items-start gap-2.5">
              <LearnZyMascotAvatar size={34} className="mt-0.5 hidden shrink-0 sm:block" />
              <div className="rounded-2xl rounded-tl-md border border-slate-200 bg-white px-4 py-3 text-xs font-semibold text-slate-500 shadow-xs sm:rounded-3xl">
                กำลังตรวจสอบคำตอบเกี่ยวกับระบบ Learnzy…
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* ช่องพิมพ์คำถามสำหรับผู้เยี่ยมชม */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-slate-200 bg-white/95 px-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-2 sm:px-6 sm:py-3"
      >
        <div className="mx-auto flex max-w-2xl items-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-1.5 focus-within:border-blue-500 focus-within:bg-white sm:gap-2">
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={600}
            disabled={isSending}
            placeholder="ถามเกี่ยวกับระบบ Learnzy..."
            className="min-w-0 flex-1 bg-transparent px-2.5 py-1.5 text-base text-slate-900 outline-none placeholder:text-slate-400 sm:px-3 sm:py-2 sm:text-sm"
          />
          <button
            type="submit"
            disabled={isSending || !input.trim()}
            aria-label="ส่งคำถาม"
            className="cosmo-user-bubble flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white transition disabled:opacity-40 sm:h-10 sm:w-10"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </div>
      </form>
    </div>
  );
}
