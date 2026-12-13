"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, RotateCcw, Send, Sparkles, X } from "lucide-react";

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

const INITIAL_TEACHER_SUGGESTIONS = [
  "ใจเย็น เป็นกันเอง ไม่กดดันเด็ก",
  "สนุก มีมุกชวนคุยให้ห้องคึกคัก",
  "จริงจัง ชัดเจน เป็นขั้นเป็นตอน",
  "เหมือนโค้ช คอยเชียร์และกระตุ้นให้ลองคิด",
];

function buildInitialTeacherMessage(teacherName: string): ChatTurn {
  const trimmed = teacherName.trim();
  const hasTitle = /^(?:คุณครู|ครู|อาจารย์|ดร\.?|นาย|นางสาว|นาง|Mr\.?|Ms\.?|Mrs\.?)/i.test(trimmed);
  const greetingName = !trimmed ? "คุณครู" : hasTitle ? trimmed : `คุณครู${trimmed}`;
  return {
    role: "assistant",
    content: `สวัสดีครับ ${greetingName}! พี่ LZ ขอชวนคุยถาม-ตอบสั้น ๆ 3 คำถาม เพื่อเก็บบุคลิกและสไตล์การสอนของคุณครูไว้เป็น Persona ประจำตัวครับ — เวลาสอนในห้องจริง บรรยากาศและน้ำเสียงของคุณครูเป็นแบบไหนมากที่สุดครับ?`,
  };
}

export function TeacherPersonaChatModal({
  classroomId,
  subjectName,
  teacherName,
  currentPersona,
  apiUrl,
  authFetch,
  onClose,
  onApplyPersona,
}: {
  classroomId: number | null;
  subjectName: string;
  teacherName: string;
  currentPersona: string;
  apiUrl: string;
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onClose: () => void;
  onApplyPersona: (personaText: string, saveImmediately: boolean) => Promise<void> | void;
}) {
  const [messages, setMessages] = useState<ChatTurn[]>(() => [buildInitialTeacherMessage(teacherName)]);
  const [suggestedReplies, setSuggestedReplies] = useState<string[]>(INITIAL_TEACHER_SUGGESTIONS);
  const [traits, setTraits] = useState<string[]>([]);
  const [step, setStep] = useState<number>(1);
  const [totalSteps, setTotalSteps] = useState<number>(3);
  const [draftPersona, setDraftPersona] = useState<string>(currentPersona || "");
  const [sampleLine, setSampleLine] = useState<string>("");
  const [readyToSave, setReadyToSave] = useState<boolean>(false);
  const [chatInput, setChatInput] = useState<string>("");
  const [sending, setSending] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const resetInterview = () => {
    setMessages([buildInitialTeacherMessage(teacherName)]);
    setSuggestedReplies(INITIAL_TEACHER_SUGGESTIONS);
    setTraits([]);
    setDraftPersona("");
    setSampleLine("");
    setStep(1);
    setTotalSteps(3);
    setReadyToSave(false);
    setErrorMsg("");
    setChatInput("");
  };

  const sendTurn = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    const nextMessages: ChatTurn[] = [...messages, { role: "user", content: trimmed }];
    setMessages(nextMessages);
    setChatInput("");
    setErrorMsg("");
    setSending(true);
    try {
      const res = await authFetch(`${apiUrl}/teacher/personas/profile-chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classroomId,
          messages: nextMessages,
          currentPersona: draftPersona.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        reply?: string;
        teacherPersona?: string;
        traits?: string[];
        suggestedReplies?: string[];
        step?: number;
        totalSteps?: number;
        readyToSave?: boolean;
        sampleLine?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.message || data.error || "ไม่สามารถสัมภาษณ์สร้าง Persona ได้ในขณะนี้");
      }
      if (data.reply) {
        setMessages((cur) => [...cur, { role: "assistant", content: data.reply! }]);
      }
      if (typeof data.teacherPersona === "string" && data.teacherPersona.trim()) {
        setDraftPersona(data.teacherPersona.trim().slice(0, 500));
      }
      if (typeof data.sampleLine === "string" && data.sampleLine.trim()) {
        setSampleLine(data.sampleLine.trim());
      }
      if (Array.isArray(data.traits)) {
        setTraits(data.traits.filter((t): t is string => typeof t === "string" && t.trim().length > 0));
      }
      if (Array.isArray(data.suggestedReplies)) {
        setSuggestedReplies(data.suggestedReplies.filter((s): s is string => typeof s === "string" && s.trim().length > 0));
      } else {
        setSuggestedReplies([]);
      }
      if (typeof data.step === "number" && data.step > 0) setStep(data.step);
      if (typeof data.totalSteps === "number" && data.totalSteps > 0) setTotalSteps(data.totalSteps);
      if (typeof data.readyToSave === "boolean") setReadyToSave(data.readyToSave);
    } catch (cause) {
      setMessages(messages);
      setChatInput(trimmed);
      setErrorMsg(cause instanceof Error ? cause.message : "เกิดข้อผิดพลาดระหว่างการสัมภาษณ์");
    } finally {
      setSending(false);
    }
  };

  const handleApply = async (saveImmediately: boolean) => {
    const clean = draftPersona.trim();
    if (!clean || saving) return;
    setSaving(true);
    setErrorMsg("");
    try {
      await onApplyPersona(clean, saveImmediately);
      onClose();
    } catch (cause) {
      setErrorMsg(cause instanceof Error ? cause.message : "บันทึก Persona ไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="teacher-persona-chat-title"
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-h-[88dvh] sm:rounded-3xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="teacher-persona-chat-title" className="text-base font-extrabold text-slate-900">
                  สัมภาษณ์สร้าง Persona บุคลิกครู
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    readyToSave
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-violet-100 text-violet-800"
                  }`}
                >
                  {readyToSave ? "พร้อมบันทึก Persona" : `คำถามที่ ${step}/${totalSteps}`}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                ตอบคำถามสั้น ๆ เพื่อถอดสไตล์การสอนของคุณครูในวิชา{subjectName} ให้พี่ LZ ใช้ร่วมกับห้องเรียน
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => { if (!saving) onClose(); }}
            className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 disabled:opacity-45"
            aria-label="ปิด"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3.5 sm:px-6">
          {/* Chat thread */}
          <div className="max-h-60 space-y-2.5 overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            {messages.map((msg, idx) => (
              <div key={idx} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                    msg.role === "user"
                      ? "bg-violet-600 text-white"
                      : "border border-slate-200 bg-white text-slate-800"
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            ))}
            {sending && (
              <div className="flex justify-start">
                <span className="rounded-2xl border border-slate-200 bg-white px-3.5 py-2 text-[11px] text-slate-500">
                  พี่ LZ กำลังถอดสไตล์การสอน…
                </span>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Dynamic quick-answer pills */}
          {suggestedReplies.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-slate-600">เลือกตอบด่วน (หรือพิมพ์ตอบด้านล่าง):</p>
              <div className="flex flex-wrap gap-1.5">
                {suggestedReplies.map((pill) => (
                  <button
                    key={pill}
                    type="button"
                    disabled={sending}
                    onClick={() => void sendTurn(pill)}
                    className="rounded-full border border-violet-200 bg-violet-50/80 px-3 py-1.5 text-left text-[11px] font-semibold text-violet-900 transition hover:border-violet-400 hover:bg-violet-100 disabled:opacity-50"
                  >
                    {pill}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Free text input */}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void sendTurn(chatInput);
            }}
            className="flex items-center gap-2"
          >
            <input
              value={chatInput}
              onChange={(event) => setChatInput(event.target.value)}
              maxLength={350}
              placeholder="พิมพ์ตอบในสไตล์ของคุณครูได้เลย..."
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-base text-slate-900 outline-none focus:border-violet-400 sm:text-xs"
            />
            <button
              type="submit"
              disabled={sending || !chatInput.trim()}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-white transition hover:bg-violet-700 disabled:opacity-45"
              aria-label="ส่งคำตอบ"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>

          {errorMsg && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {errorMsg}
            </p>
          )}

          {/* Synthesized Persona Card */}
          <div className={`space-y-2.5 rounded-2xl border p-3.5 ${readyToSave ? "border-emerald-300 bg-emerald-50/40" : "border-slate-200 bg-white"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-extrabold text-slate-800">Persona บุคลิกครูที่วิเคราะห์ได้ (แก้ไขได้ทันที)</p>
              <span className="text-[11px] text-slate-400">{draftPersona.length}/500</span>
            </div>
            {traits.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {traits.map((trait) => (
                  <span
                    key={trait}
                    className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800"
                  >
                    #{trait}
                  </span>
                ))}
              </div>
            )}
            <textarea
              value={draftPersona}
              onChange={(event) => setDraftPersona(event.target.value)}
              rows={3}
              maxLength={500}
              placeholder="ตอบคำถามด้านบนแล้วพี่ LZ จะสรุปบุคลิกและสไตล์การสอนของคุณครูไว้ตรงนี้"
              className="w-full resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-normal text-slate-900 outline-none focus:border-violet-500 sm:text-xs"
            />
            {sampleLine && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-[11px] leading-5 text-indigo-950">
                <span className="font-bold text-indigo-800">ตัวอย่างน้ำเสียงพี่ LZ เมื่อใช้ Persona นี้: </span>
                <span>“{sampleLine}”</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
          <button
            type="button"
            disabled={sending || saving}
            onClick={resetInterview}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-45"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            เริ่มถามใหม่
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={sending || saving || !draftPersona.trim()}
              onClick={() => void handleApply(false)}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-45"
            >
              นำข้อความไปใส่ในฟอร์ม
            </button>
            <button
              type="button"
              disabled={sending || saving || !draftPersona.trim()}
              onClick={() => void handleApply(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-violet-700 disabled:opacity-45"
            >
              <Check className="h-3.5 w-3.5" />
              {saving ? "กำลังบันทึก…" : "บันทึก Persona ลงโปรไฟล์ทันที"}
            </button>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
