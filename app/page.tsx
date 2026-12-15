"use client";

import { ChangeEvent, ClipboardEvent, DragEvent, FormEvent, KeyboardEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, ArrowUp, Award, BookOpen, Camera, Check, CheckCheck, ClipboardList, Clock3, Compass, Cookie, Copy, Download, Flame, GraduationCap, Heart, HelpCircle, History, Image as ImageIcon, KeyRound, Loader2, Lock, LockOpen, LogIn, LogOut,
  Menu, MessageSquarePlus, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Paperclip, Plus, QrCode, RefreshCw, School, Send, ShieldAlert, Sparkles, Square, Swords, ThumbsDown, ThumbsUp, Trash2, Trophy, Undo2, UploadCloud, UserRound, FileText,
  MessageCircle, Volume2, VolumeX, X, UserRoundCog,
} from "lucide-react";
import { apiErrorMessage, readJsonSafe } from "@/lib/apiError";
import {
  API_URL, authFetch, AuthUser, clearAuthSession, getAuthToken, getStoredUser, saveAuthSession,
} from "@/lib/auth";
import { setBackdropSubject, triggerStudyCelebration } from "@/lib/backdropEvents";
import { formatChatTime, optimizeChatImageFile } from "@/lib/chatMedia";
import { GRADE_LEVELS, isAllowedChatDocFile, isAllowedChatImageFile, openBlobSafely } from "@/lib/constants";
import { COOKIE_CONSENT_CHANGE_EVENT, hasPreferenceStorageConsent, openCookieSettingsModal } from "@/lib/cookieConsent";
import {
  isSoundEnabled, playBossHitSound, playComboChime, playCorrectChime, playVictoryFanfare, playWrongTone, setSoundEnabled,
} from "@/lib/studySounds";
import type { LightboxImage } from "@/components/ChatImageLightbox";
import {
  buildAchievements,
  GoalItemArtwork,
  GoalItemData,
  LessonMedalItem,
  LessonMedalShelf,
  ProgressHubTab,
  TopicProgressEntry,
} from "@/components/GoalItemWidget";
import { GuestChatbotView } from "@/components/GuestChatbotView";
import { LearnZyLoadingCard } from "@/components/LearnZyLoadingCard";
import { LearnZyMascotAvatar, LearnZyMascotFull } from "@/components/LearnZyMascot";
import { QuotaStatusBanner, QuotaStatusData } from "@/components/QuotaStatusBanner";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useFeedback } from "@/components/FeedbackProvider";
import { cleanLatexMath } from "@/lib/formatMath";

const ChatImageLightbox = dynamic(
  () => import("@/components/ChatImageLightbox").then((m) => m.ChatImageLightbox),
  { ssr: false },
);
const ProgressHubModal = dynamic(
  () => import("@/components/GoalItemWidget").then((m) => m.ProgressHubModal),
  { ssr: false },
);
const CareerPersonaModal = dynamic(
  () => import("@/components/GoalItemWidget").then((m) => m.CareerPersonaModal),
  { ssr: false },
);
const QrScannerModal = dynamic(
  () => import("@/components/QrScannerModal").then((m) => m.QrScannerModal),
  { ssr: false },
);
const StudentAssignmentsDrawer = dynamic(
  () => import("@/components/StudentAssignmentsDrawer").then((m) => m.StudentAssignmentsDrawer),
  { ssr: false },
);

const MAX_HISTORY_MESSAGES = 40;
const CHAT_ARCHIVES_KEY = "learnzy-chat-archives-v1";
const CHAT_ARCHIVE_CURSOR_KEY = "learnzy-archive-cursor-v1";
const MAX_SAVED_ARCHIVES = 15;

interface SavedChatSession {
  id: string;
  title: string;
  savedAt: string;
  messageCount: number;
  messages: ChatMessage[];
  fingerprint?: string;
}

function parseDbMessageId(id: string): number {
  const match = /^db-(\d+)$/.exec(id || "");
  return match ? Number(match[1]) : 0;
}

function buildArchiveFingerprint(turns: ChatMessage[]): string {
  if (turns.length === 0) return "";
  const first = turns[0];
  const last = turns[turns.length - 1];
  return `${turns.length}|${first.role}:${first.content.trim().slice(0, 48)}|${last.role}:${last.content.trim().slice(0, 48)}`;
}

function createSavedSession(turns: ChatMessage[], fallbackTitle: string): SavedChatSession {
  const firstUserTurn = turns.find((m) => m.role === "user" && m.content.trim());
  const rawTitle = firstUserTurn?.content.trim() || fallbackTitle || "แชตทบทวนบทเรียน";
  const cleanTitle = rawTitle.replace(/\s+/g, " ").slice(0, 44) + (rawTitle.length > 44 ? "…" : "");
  const compactMessages: ChatMessage[] = turns.map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    hasImage: m.hasImage,
    isError: m.isError,
  }));
  return {
    id: `arch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: cleanTitle,
    savedAt: new Date().toISOString(),
    messageCount: compactMessages.length,
    messages: compactMessages,
    fingerprint: buildArchiveFingerprint(compactMessages),
  };
}

type ChatRole = "user" | "assistant";

type SuggestedActionId =
  | "NEXT_STEP"
  | "EXPLAIN_SIMPLER"
  | "HINT"
  | "ANALOGY_EXAMPLE"
  | "PRACTICE_PROBLEM"
  | "QUICK_CHECK"
  | "EXPLAIN_EASIER";

const VALID_SUGGESTED_ACTIONS = new Set<SuggestedActionId>([
  "NEXT_STEP",
  "EXPLAIN_SIMPLER",
  "HINT",
  "ANALOGY_EXAMPLE",
  "PRACTICE_PROBLEM",
  "QUICK_CHECK",
  "EXPLAIN_EASIER",
]);

interface QuickQuizData {
  question: string;
  options: string[];
  correctIndex: number | null;
}

interface ChatMessageMeta {
  routingTier?: string;
  contextCached?: boolean;
  faqCached?: boolean;
  riskWarning?: string;
  questionPivoted?: boolean;
  riskScore?: number;
  quickQuiz?: QuickQuizData;
  suggestedActions?: SuggestedActionId[];
  suggestedQuestions?: string[];
  referencedSources?: Array<{ fileName: string; pages?: number[] }>;
}

interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  hasImage?: boolean;
  imagePreview?: string;
  isError?: boolean;
  retryText?: string;
  retryImage?: string | null;
  meta?: ChatMessageMeta;
}

interface ChatConfig {
  subjectName: string;
  schoolName: string;
  gradeLevel: string;
  roomName: string;
  teacherName: string;
  teacherAvatarData: string;
  teacherPhotoData?: string;
  teacherStyle: string;
  schoolScope: string;
  lessonScope?: string;
  coreProblemSet?: string;
  hasCoreProblemSet?: boolean;
  scaffoldingLevel?: number;
}

interface StudentProfile {
  name: string;
  gradeLevel: string;
  interests?: string;
}

interface StudentClassroom {
  id: number;
  joinCode?: string;
  schoolName: string;
  subjectName: string;
  gradeLevel: string;
  roomName: string;
  teacherName: string;
  locked?: boolean;
}

interface StudentJoinRequest {
  id: number;
  classroomId: number;
  joinCode: string;
  subjectName: string;
  gradeLevel: string;
  roomName: string;
  teacherName: string;
  schoolName: string;
  status: string;
  requestedAt: string;
}

interface HintEvent {
  topic: string;
  level: number;
  at: string;
}

interface StudentActivity {
  pasteCount: number;
  editCount: number;
  deleteCount: number;
  answerCount: number;
  tabSwitchCount?: number;
  activeSeconds: number;
  hintRequestCount: number;
  cheatAlertCount: number;
  selfSolvedCount: number;
  riskScore: number;
  riskFlags: string[];
  hintSequence: HintEvent[];
}

interface StudentDocument {
  id: number;
  fileName: string;
  uploadedAt: string;
  viewUrl?: string;
}

interface TeacherMessage {
  id: number;
  classroomId?: number;
  studentName: string;
  gradeLevel: string;
  sender: "STUDENT" | "TEACHER";
  messageText: string;
  hasAttachment?: boolean;
  attachmentName?: string;
  attachmentKind?: "IMAGE" | "DOCUMENT" | "";
  attachmentMimeType?: string;
  attachmentPreviewUrl?: string;
  createdAt: string;
  readAt?: string | null;
  unsent?: boolean;
  unsentAt?: string | null;
}

const defaultStudentProfile: StudentProfile = { name: "นักเรียน", gradeLevel: "ม.5", interests: "" };
const INTEREST_PRESETS = ["ฟุตบอล", "เกม / อีสปอร์ต", "อวกาศ", "ดนตรี", "ทำอาหาร", "รถแข่ง", "อนิเมะ", "การเงิน / ธุรกิจ"];
const defaultActivity: StudentActivity = {
  pasteCount: 0,
  editCount: 0,
  deleteCount: 0,
  answerCount: 0,
  activeSeconds: 0,
  hintRequestCount: 0,
  cheatAlertCount: 0,
  selfSolvedCount: 0,
  riskScore: 0,
  riskFlags: [],
  hintSequence: [],
};

const PERSONA_STYLE_MAP: Array<{ match: RegExp; src: string; gradient: string }> = [
  { match: /ใจเย็น|calm/i, src: "/personas/calm.svg", gradient: "from-sky-100 to-blue-50" },
  { match: /เกม|gamer/i, src: "/personas/gamer.svg", gradient: "from-violet-100 to-fuchsia-50" },
  { match: /สำรวจ|explorer/i, src: "/personas/explorer.svg", gradient: "from-emerald-100 to-lime-50" },
  { match: /พี่เลี้ยง|เป็นกันเอง|mentor/i, src: "/personas/mentor.svg", gradient: "from-pink-100 to-rose-50" },
  { match: /เล่าเรื่อง|storyteller/i, src: "/personas/storyteller.svg", gradient: "from-orange-100 to-amber-50" },
  { match: /ทดลอง|experimenter/i, src: "/personas/experimenter.svg", gradient: "from-cyan-100 to-teal-50" },
  { match: /ตรรกะ|logic/i, src: "/personas/logic.svg", gradient: "from-amber-100 to-yellow-50" },
  { match: /พลังบวก|positive/i, src: "/personas/positive.svg", gradient: "from-rose-100 to-orange-50" },
];

function resolvePersonaAvatar(avatarData: string, teacherStyle: string) {
  const matched = PERSONA_STYLE_MAP.find((item) => item.match.test(teacherStyle || "") || item.match.test(avatarData || ""));
  const src = avatarData && avatarData.trim()
    ? avatarData.trim()
    : (matched?.src || "");
  const gradient = matched?.gradient || "from-indigo-100 to-violet-50";
  return { src, gradient };
}

const welcomeMessage: ChatMessage = {
  id: "welcome",
  role: "assistant",
  content: "สวัสดีครับ อยากเรียนหรือสงสัยเรื่องไหน พิมพ์ถามได้เลยครับ เราค่อย ๆ คิดไปด้วยกัน",
};

interface LearningTopic { key: string; label: string }
interface TopicProgressMap { [topicKey: string]: number }

const GENERAL_TOPIC: LearningTopic = { key: "general-math", label: "คณิตศาสตร์ทั่วไป" };
const TOPIC_MATCHERS: Array<{ key: string; label: string; pattern: RegExp }> = [
  { key: "quadratic-equations", label: "สมการกำลังสอง", pattern: /สมการ.{0,10}(?:กำลังสอง|quadratic)|quadratic equation/i },
  { key: "trigonometry", label: "ตรีโกณมิติ", pattern: /ตรีโกณ|trigon|\b(?:sin|cos|tan|sine|cosine|tangent)\b/i },
  { key: "exponents", label: "เลขยกกำลัง", pattern: /เลขยกกำลัง|ยกกำลัง|เลขชี้กำลัง|exponent|\bpower\b/i },
  { key: "geometric-sequences", label: "ลำดับเรขาคณิต", pattern: /ลำดับเรขาคณิต|อนุกรมเรขาคณิต|geometric sequence|geometric series/i },
  { key: "arithmetic-sequences", label: "ลำดับเลขคณิต", pattern: /ลำดับเลขคณิต|อนุกรมเลขคณิต|arithmetic sequence|arithmetic series/i },
  { key: "sequences", label: "ลำดับและอนุกรม", pattern: /ลำดับ|อนุกรม|sequence|series/i },
  { key: "fractions", label: "เศษส่วน", pattern: /เศษส่วน|fraction/i },
  { key: "percentages", label: "ร้อยละและเปอร์เซ็นต์", pattern: /ร้อยละ|เปอร์เซ็นต์|เปอร์เซนต์|percent(?:age)?/i },
  { key: "multiplication", label: "การคูณ", pattern: /การคูณ|คูณ|multiplication|\bmultiply\b/i },
  { key: "division", label: "การหาร", pattern: /การหาร|หาร|division|\bdivide\b/i },
  { key: "linear-equations", label: "สมการ", pattern: /สมการ|equation/i },
  { key: "geometry", label: "เรขาคณิต", pattern: /เรขาคณิต|สามเหลี่ยม|วงกลม|พื้นที่|เส้นรอบรูป|geometry|triangle|circle/i },
  { key: "probability", label: "ความน่าจะเป็น", pattern: /ความน่าจะเป็น|probability/i },
  { key: "statistics", label: "สถิติ", pattern: /สถิติ|ค่าเฉลี่ย|มัธยฐาน|ฐานนิยม|statistics|mean|median|mode/i },
  { key: "calculus", label: "แคลคูลัส", pattern: /แคลคูลัส|อนุพันธ์|ปริพันธ์|integral|derivative|calculus/i },
  { key: "logarithms", label: "ลอการิทึม", pattern: /ลอการิทึม|logarithm|\blog\b/i },
  { key: "roots", label: "รากที่สองและกรณฑ์", pattern: /รากที่สอง|กรณฑ์|square root|\bsqrt\b|√/i },
  { key: "integers", label: "จำนวนเต็ม", pattern: /จำนวนเต็ม|integer/i },
  { key: "decimals", label: "ทศนิยม", pattern: /ทศนิยม|decimal/i },
  { key: "ratio-proportion", label: "อัตราส่วนและสัดส่วน", pattern: /อัตราส่วน|สัดส่วน|ratio|proportion/i },
  { key: "algebra", label: "พีชคณิต", pattern: /พีชคณิต|ตัวแปร|algebra/i },
  { key: "addition-subtraction", label: "การบวกและการลบ", pattern: /การบวก|การลบ|บวกเลข|ลบเลข|addition|subtraction/i },
];

const TOPIC_LABELS: Record<string, string> = Object.fromEntries(
  TOPIC_MATCHERS.map(({ key, label }) => [key, label]),
);

function identifyTopic(text: string, previous: LearningTopic | null = null): LearningTopic | null {
  const matched = TOPIC_MATCHERS.find((topic) => topic.pattern.test(text));
  if (matched) return { key: matched.key, label: matched.label };

  const trimmed = text.trim();
  const isFollowUp = /^(?:แล้ว|ถ้า|ทำไม|อย่างไร|ยังไง|ต่อ|คำตอบ|ตอบ|ใช่|ไม่ใช่|ได้|ไม่ได้|ขอคำใบ้|ช่วยต่อ|ไม่เข้าใจ|เข้าใจแล้ว|เพราะ|ดังนั้น)/i.test(trimmed)
    || /^[\d\s.,+\-*/=()]+(?:องศา|บาท|คน|ข้อ)?$/i.test(trimmed);
  if (isFollowUp) return previous;

  // Create a new custom topic only when the student clearly asks to study it.
  const intent = trimmed.match(/^(?:อยาก(?:เรียน|ศึกษา|ทบทวน|เข้าใจ|รู้เรื่อง)|ขอ(?:เรียน|ทบทวน)|ช่วยสอน|สอนเรื่อง|เรียนเรื่อง|อธิบายเรื่อง|ถามเรื่อง)\s*(?:เรื่อง)?\s*(.{2,64})$/i);
  if (!intent) return null;
  const extracted = intent[1]
    .replace(/(?:หน่อย|ด้วย|ให้หน่อย|ได้ไหม|ได้มั้ย|ครับ|ค่ะ|นะครับ|นะคะ)[.!?？]*$/i, "")
    .replace(/[0-9\s+\-*/=()]+/g, " ")
    .replace(/[.,!?？:;"'“”‘’]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 42);
  if (extracted.length < 3 || /^(?:เรื่องนี้|ข้อนี้|โจทย์นี้|คณิตศาสตร์ทั่วไป)$/i.test(extracted)) return previous;
  const keyPart = extracted.toLocaleLowerCase("th-TH").replace(/\s+/g, "-");
  return { key: `lesson-${keyPart}`, label: extracted };
}

function getCurrentTopic(messages: ChatMessage[]) {
  let topic: LearningTopic | null = null;
  let turnCount = 0;
  for (const message of messages) {
    if (message.role !== "user") continue;
    const nextTopic = identifyTopic(message.content, topic);
    if (nextTopic) {
      topic = nextTopic;
      turnCount += 1;
    }
  }
  return { ...(topic || GENERAL_TOPIC), turnCount };
}

function makeContext(messages: ChatMessage[]) {
  const conversation = messages.filter((message) => message.id !== "welcome" && !message.isError && message.content.trim().length > 0);
  let context = conversation.slice(-MAX_HISTORY_MESSAGES);
  while (context.length > 0 && context[0].role !== "user") context = context.slice(1);
  return context.map(({ role, content, meta }) => {
    let text = content.trim();
    const quiz = role === "assistant" ? meta?.quickQuiz : undefined;
    if (quiz?.question && !text.includes(quiz.question)) {
      text = `${text}\n[คำถามเช็กความเข้าใจ: ${quiz.question} | ตัวเลือก: ${quiz.options.join(" / ")}]`;
    }
    return { role, content: text.slice(0, 3800) };
  });
}

function decodeHtmlEntities(text: string) {
  const namedEntities: Record<string, string> = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  };
  let decoded = text;
  for (let pass = 0; pass < 2; pass += 1) {
    decoded = decoded.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
      if (code[0] !== "#") return namedEntities[code.toLowerCase()] ?? entity;
      const isHex = code[1]?.toLowerCase() === "x";
      const value = Number.parseInt(code.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (!Number.isInteger(value) || value < 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) return "�";
      if (value === 10 || value === 13) return "\n";
      if (value === 9) return "\t";
      if (value < 32) return "";
      return String.fromCodePoint(value);
    });
  }
  return decoded;
}

function sanitizeStreamingChunkText(rawText: string, studentName?: string): string {
  const safeName = (studentName || "").trim() || defaultStudentProfile.name;
  let cleaned = rawText.replace(/\{\{STUDENT_NAME\}\}/g, safeName);
  cleaned = cleaned.replace(/\{\{(?:S|ST|STU|STUD|STUDE|STUDEN|STUDENT|STUDENT_|STUDENT_N|STUDENT_NA|STUDENT_NAM|STUDENT_NAME|STUDENT_NAME\})$/, "");
  cleaned = cleaned.replace(/\s*(?:```(?:json)?\s*)?\[{1,2}LEARNZY_META[\s\S]*$/i, "");
  cleaned = cleaned.replace(/\s*(?:```(?:json)?\s*)?(?:\[\[|\[{1,2}(?:L|LE|LEA|LEAR|LEARN|LEARNZ|LEARNZY|LEARNZY_|LEARNZY_M|LEARNZY_ME|LEARNZY_MET))$/i, "");
  return cleaned;
}

function formatMathText(text: string) {
  return cleanLatexMath(text);
}

function renderInlineContent(content: string, highlightSequence: { value: number }) {
  const highlightStyles = [
    "bg-yellow-100 text-amber-950 ring-amber-300/80",
    "bg-emerald-100 text-emerald-950 ring-emerald-300/80",
    "bg-sky-100 text-sky-950 ring-sky-300/80",
    "bg-rose-100 text-rose-950 ring-rose-300/80",
  ];
  const inlinePattern = /(`[^`\n]+`|\*\*[^*]+?\*\*|\*[^*\n]+?\*|\$[^$\n]+\$|(?<![\p{L}\p{N}])(?:\(?-?\d+(?:\/\d+)?\)?(?:[²³]|\^\d+)?|√\s*\d+)(?:\s*(?:×|x|÷|\+|−|-|=)\s*(?:\(?-?\d+(?:\/\d+)?\)?(?:[²³]|\^\d+)?|√\s*\d+))+(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])\d+\/\d+(?:[²³]|\^\d+)?(?![\p{L}\p{N}]))/gu;
  return content.split(inlinePattern).map((part, index) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      return <code key={index} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.9em] text-slate-800">{part.slice(1, -1)}</code>;
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length >= 4) {
      const colors = highlightStyles[highlightSequence.value % highlightStyles.length];
      highlightSequence.value += 1;
      return <strong key={index} className={`rounded-md px-1.5 py-0.5 font-semibold ring-1 ring-inset ${colors}`}>{formatMathText(part.slice(2, -2))}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length >= 3) {
      return <em key={index} className="font-medium text-indigo-800 not-italic">{formatMathText(part.slice(1, -1))}</em>;
    }
    if (part.startsWith("$") && part.endsWith("$")) {
      const colors = highlightStyles[highlightSequence.value % highlightStyles.length];
      highlightSequence.value += 1;
      return <span key={index} className={`${part.length <= 24 ? "whitespace-nowrap " : ""}rounded-md px-1.5 py-0.5 font-semibold ring-1 ring-inset ${colors}`}>{formatMathText(part)}</span>;
    }
    const isBareNumberRange = /^\d+(?:-\d+)+$/.test(part);
    if (!isBareNumberRange && /^(?:\(?-?\d|√)/u.test(part) && /(?:\/|[²³^]|×|x|÷|\+|−|-|=)/u.test(part)) {
      const colors = highlightStyles[highlightSequence.value % highlightStyles.length];
      highlightSequence.value += 1;
      return <strong key={index} className={`${part.length <= 24 ? "whitespace-nowrap " : ""}rounded-md px-1.5 py-0.5 font-semibold ring-1 ring-inset ${colors}`}>{formatMathText(part)}</strong>;
    }
    // Don't expose dangling Markdown markers if a provider unexpectedly cuts off a response.
    return formatMathText(part.replace(/\*\*/g, ""));
  });
}

const QUICK_ACTION_CONFIG: Record<
  SuggestedActionId,
  { label: string; prompt: string; tone: "primary" | "practice" | "quiz" | "hint" | "neutral" | "rose" }
> = {
  NEXT_STEP: {
    label: "เข้าใจแล้ว ไป Step ถัดไป →",
    prompt: "เข้าใจแล้ว ไป Step ถัดไปได้เลย",
    tone: "primary",
  },
  EXPLAIN_SIMPLER: {
    label: "ยังไม่ค่อยเข้าใจ Step นี้",
    prompt: "ยังไม่ค่อยเข้าใจ Step นี้ ช่วยอธิบายด้วยตัวอย่างง่าย ๆ อีกนิดได้ไหม",
    tone: "neutral",
  },
  HINT: {
    label: "ขอคำใบ้เพิ่ม",
    prompt: "ขอคำใบ้เพิ่มอีกนิดสำหรับขั้นนี้ได้ไหม",
    tone: "hint",
  },
  ANALOGY_EXAMPLE: {
    label: "ขอตัวอย่างใกล้ตัวเพิ่ม",
    prompt: "ช่วยยกตัวอย่างใกล้ตัวแบบง่าย ๆ ให้เห็นภาพชัดขึ้นหน่อยครับ",
    tone: "neutral",
  },
  PRACTICE_PROBLEM: {
    label: "ลองทำโจทย์",
    prompt: "ขอลองทำโจทย์ฝึกคิด 1 ข้อแบบสถานการณ์ใกล้ตัวหน่อยครับ ค่อย ๆ พาฉันคิดทีละขั้นนะ",
    tone: "practice",
  },
  QUICK_CHECK: {
    label: "ทวนความเข้าใจ",
    prompt: "ขอควิซเล็ก ๆ ทวนความเข้าใจเรื่องที่เพิ่งคุย 1 ข้อหน่อยครับ",
    tone: "quiz",
  },
  EXPLAIN_EASIER: {
    label: "อธิบายใหม่ง่ายกว่านี้",
    prompt: "ยังไม่ค่อยเข้าใจ ช่วยอธิบายใหม่แบบสั้นและง่ายกว่านี้หน่อย",
    tone: "rose",
  },
};

const FALLBACK_FOLLOWUP_QUESTIONS = [
  "ขอยกตัวอย่างใกล้ตัวเพิ่มได้ไหม?",
  "จุดไหนที่คนมักพลาดบ่อย?",
];

const THAI_CHOICE_LETTERS = ["ก", "ข", "ค", "ง", "จ"] as const;
const EN_CHOICE_LETTERS = ["A", "B", "C", "D", "E"] as const;

interface ParsedChoiceLine {
  lineIndex: number;
  scheme: "th" | "en";
  seqIndex: number;
  formattedOption: string;
}

function parseQuizChoiceLine(rawLine: string, lineIndex: number): ParsedChoiceLine | null {
  const thMatch = rawLine.match(/^\s*(?:[-*•]\s*)?(?:\*\*)?([กขคงจ])[.)]\s+(.+?)(?:\*\*)?\s*$/);
  if (thMatch) {
    const letter = thMatch[1];
    const seqIndex = THAI_CHOICE_LETTERS.indexOf(letter as (typeof THAI_CHOICE_LETTERS)[number]);
    const text = thMatch[2].replace(/\*\*\s*$/, "").trim();
    if (seqIndex >= 0 && text) {
      return { lineIndex, scheme: "th", seqIndex, formattedOption: `${letter}. ${text}` };
    }
  }
  const enMatch = rawLine.match(/^\s*(?:[-*•]\s*)?(?:\*\*)?([A-Ea-e])[.)]\s+(.+?)(?:\*\*)?\s*$/);
  if (enMatch) {
    const letter = enMatch[1].toUpperCase();
    const seqIndex = EN_CHOICE_LETTERS.indexOf(letter as (typeof EN_CHOICE_LETTERS)[number]);
    const text = enMatch[2].replace(/\*\*\s*$/, "").trim();
    if (seqIndex >= 0 && text) {
      return { lineIndex, scheme: "en", seqIndex, formattedOption: `${letter}. ${text}` };
    }
  }
  return null;
}

function extractTextChoiceQuiz(rawContent: string): { bodyContent: string; quiz: QuickQuizData } | null {
  if (!rawContent) return null;
  const lines = rawContent.split(/\r?\n/);

  // Scan for the last valid sequential choice block (starting at ก or A with 2-5 items)
  let bestGroup: ParsedChoiceLine[] | null = null;
  let idx = 0;
  while (idx < lines.length) {
    const first = parseQuizChoiceLine(lines[idx], idx);
    if (!first || first.seqIndex !== 0) {
      idx++;
      continue;
    }
    const group: ParsedChoiceLine[] = [first];
    let scan = idx + 1;
    let blanksAllowed = 1;
    while (scan < lines.length && group.length < 5) {
      const line = lines[scan];
      if (!line.trim()) {
        if (blanksAllowed > 0 && scan + 1 < lines.length && parseQuizChoiceLine(lines[scan + 1], scan + 1)) {
          blanksAllowed = 0;
          scan++;
          continue;
        }
        break;
      }
      const next = parseQuizChoiceLine(line, scan);
      if (next && next.scheme === first.scheme && next.seqIndex === group.length) {
        group.push(next);
        blanksAllowed = 1;
        scan++;
      } else {
        break;
      }
    }
    if (group.length >= 2) {
      bestGroup = group;
      idx = scan;
    } else {
      idx++;
    }
  }

  if (!bestGroup) return null;

  const firstChoiceLine = bestGroup[0].lineIndex;
  const lastChoiceLine = bestGroup[bestGroup.length - 1].lineIndex;
  const removedLines = new Set<number>();
  for (let i = firstChoiceLine; i <= lastChoiceLine; i++) {
    removedLines.add(i);
  }

  let questionLineIdx = firstChoiceLine - 1;
  while (questionLineIdx >= 0 && !lines[questionLineIdx].trim()) {
    questionLineIdx--;
  }

  let questionText = "เลือกคำตอบที่ถูกต้องที่สุด";
  if (questionLineIdx >= 0) {
    const candidate = lines[questionLineIdx].trim();
    const cleanedSummary = candidate
      .replace(/^(?:\*\*)?คำถามเช็กความเข้าใจ:\s*(?:\*\*)?\s*/, "")
      .replace(/^\*\*(.+)\*\*$/, "$1")
      .trim();
    const isSummaryMarker = candidate.includes("คำถามเช็กความเข้าใจ:");
    const looksLikeQuestion = isSummaryMarker
      || /^(?:\*\*)?คำถาม[:\s]/.test(candidate)
      || /[?:：]$/.test(cleanedSummary)
      || /(?:ข้อใด|อะไร|ไหม|มั้ย|เท่าไร|เท่าไหร่|อย่างไร|ยังไง|ถูกต้อง)[?"'”’]*$/.test(cleanedSummary);
    if (looksLikeQuestion && cleanedSummary) {
      questionText = cleanedSummary.replace(/^(?:\*\*)?คำถาม[:\s]*(?:\*\*)?\s*/, "").trim() || cleanedSummary;
      removedLines.add(questionLineIdx);
    }
  }

  const remaining = lines.filter((_, lineIdx) => !removedLines.has(lineIdx));
  const bodyContent = remaining.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return {
    bodyContent,
    quiz: {
      question: questionText,
      options: bestGroup.map((item) => item.formattedOption),
      correctIndex: null,
    },
  };
}

function inferHistoryQuizAnswerIndex(options: string[], nextMsg?: ChatMessage): number | null {
  if (!nextMsg || nextMsg.role !== "user" || !nextMsg.content) return null;
  const trimmed = nextMsg.content.trim();
  if (!trimmed.startsWith("ตอบ:")) return null;
  const answerBody = trimmed.slice(4).trim();
  if (!answerBody) return null;
  const normAnswer = answerBody.replace(/\s+/g, " ").toLowerCase();
  const exactIdx = options.findIndex((opt) => opt.trim().replace(/\s+/g, " ").toLowerCase() === normAnswer);
  if (exactIdx >= 0) return exactIdx;
  const prefixMatch = answerBody.match(/^([กขคงจA-Ea-e])[.)\s]/);
  if (prefixMatch) {
    const pickedLetter = prefixMatch[1].toUpperCase();
    const prefixIdx = options.findIndex((opt) => {
      const m = opt.trim().match(/^([กขคงจA-Ea-e])[.)\s]/);
      return m ? m[1].toUpperCase() === pickedLetter : false;
    });
    if (prefixIdx >= 0) return prefixIdx;
  }
  return null;
}

function resolveContextualQuickActions(
  message: ChatMessage,
  feedback: "up" | "down" | undefined,
  quizAnswered: boolean,
  bossActive: boolean,
): { modeLabel: string; actions: SuggestedActionId[] } {
  const text = (message.content || "").trim();
  if (message.role !== "assistant" || message.isError || !text) {
    return { modeLabel: "", actions: [] };
  }

  // ปฏิเสธเรื่องนอกวิชา / ขอบเขต — ไม่ต้องเด้งปุ่มช่วยเรียน
  if (/(ช่วยได้เฉพาะวิชา|นอกขอบเขตบทเรียน|นอกเรื่องวิชา|ไม่สามารถช่วยเรื่องนอกวิชา)/.test(text)) {
    return { modeLabel: "", actions: [] };
  }

  const hasQuickQuiz = Boolean(message.meta?.quickQuiz);
  const hasUnansweredQuiz = hasQuickQuiz && !quizAnswered;
  const isPivoted = Boolean(message.meta?.questionPivoted);
  const isCorrectionOrHint = /(ยังไม่ถูก|ยังไม่ค่อยตรง|คลาดเคลื่อน|ลองคิดใหม่|ลองดูอีกที|เกือบถูก|คำใบ้|ใบ้เพิ่ม)/.test(text);
  const isTransitionOffer = !hasUnansweredQuiz && !bossActive && !isCorrectionOrHint && !isPivoted
    && /(อยากให้พี่.*พาไป|ต่อเลย(?:ไหม|มั้ย)|พร้อมไปต่อ|ไปเรื่อง.*ต่อ|ลุยเรื่อง.*ต่อ|อยากลองทำโจทย์|อยากเริ่ม.*ไหน|อยากเจาะลึก.*ไหน)/.test(text);
  const isAskingQuestion = !isTransitionOffer
    && /(\?|ลองคิด|ลองตอบ|ลองคำนวณ|ลองหาค่า|ได้เท่าไร|ได้เท่าไหร่|ข้อไหน|สูตรไหน|คิดว่าเป็น|ช่วยพี่.*คิด|ลองทาย|ลองอธิบาย|ลองดูสิ|คำตอบคือ)/.test(text);
  const isProblemSolving = /(โจทย์|คำนวณ|สูตร|หาค่า|สมการ|แทนค่า|ดวลบอส)/.test(text);
  const isPraisedCompletion = /(เยี่ยมมาก|เยี่ยมยอด|เก่งมาก|ตอบได้ถูก|ถูกต้องเลย|ถูกต้องครับ|ถูกต้องนะ|ครบทุก\s*Step|ครบถ้วนแล้ว|พิชิตบอส|ผ่านด่าน)/.test(text);
  const isExplanation = /(Step\s*\d+|ขั้นที่\s*\d+|หลักการ|ความหมาย|สรุป|\*\*[^*]+\*\*|\n[-•]\s)/i.test(text);
  const canSuggestPractice = !hasUnansweredQuiz && !bossActive && !isCorrectionOrHint && !isPivoted;
  const canSuggestQuickCheck = canSuggestPractice && !hasQuickQuiz;

  let actions: SuggestedActionId[] = [];

  if (Array.isArray(message.meta?.suggestedActions)) {
    // ใช้ผลการประเมินบริบทจาก AI โดยตรง
    actions = [...message.meta.suggestedActions];
  } else {
    // Fallback ประเมินบริบทอัตโนมัติ (เช่น ข้อความจากประวัติเก่าหรือ FAQ Cache)
    if (text.length < 45 && !isExplanation && !isAskingQuestion && !isCorrectionOrHint && !isTransitionOffer) {
      actions = [];
    } else if (hasUnansweredQuiz || bossActive) {
      actions = isProblemSolving ? ["HINT", "ANALOGY_EXAMPLE"] : ["HINT", "EXPLAIN_SIMPLER"];
    } else if (isCorrectionOrHint) {
      actions = ["HINT", "ANALOGY_EXAMPLE"];
    } else if (isTransitionOffer) {
      actions = ["PRACTICE_PROBLEM", "QUICK_CHECK", "NEXT_STEP"];
    } else if (isPraisedCompletion && !isAskingQuestion) {
      actions = /(ครบทุก\s*Step|ครบถ้วนแล้ว|พิชิตบอส)/.test(text)
        ? ["QUICK_CHECK", "PRACTICE_PROBLEM"]
        : ["NEXT_STEP", "QUICK_CHECK", "PRACTICE_PROBLEM"];
    } else if (isAskingQuestion && isProblemSolving) {
      actions = ["HINT", "ANALOGY_EXAMPLE", "EXPLAIN_SIMPLER"];
    } else if (isAskingQuestion && isExplanation) {
      actions = ["PRACTICE_PROBLEM", "QUICK_CHECK", "EXPLAIN_SIMPLER"];
    } else if (isAskingQuestion) {
      actions = ["HINT", "EXPLAIN_SIMPLER"];
    } else if (isExplanation) {
      actions = ["NEXT_STEP", "PRACTICE_PROBLEM", "QUICK_CHECK"];
    }
  }

  // ถ้าข้อความยังไม่ได้เริ่ม Step N: จริง ๆ ให้สลับ "ไม่เข้าใจ Step นี้" เป็น "อธิบายใหม่ง่ายกว่านี้" แทนการลบหาย
  const hasExplicitStep = /(?:Step\s*\d+|ขั้นที่\s*\d+)/i.test(text);
  if (!hasExplicitStep) {
    actions = actions
      .filter((id) => isTransitionOffer || id !== "NEXT_STEP")
      .map((id) => (id === "EXPLAIN_SIMPLER" ? "EXPLAIN_EASIER" : id));
  }

  // กฎความปลอดภัยเชิงการสอน: ห้ามเด้งปุ่มข้าม Step ระหว่างที่ยังมีควิซค้าง ดวลบอส สุ่มปรับโจทย์ กำลังถาม หรือเพิ่งตอบผิด
  if (hasUnansweredQuiz || bossActive || isCorrectionOrHint || isAskingQuestion || isPivoted) {
    const hadNextStep = actions.includes("NEXT_STEP");
    actions = actions.filter((id) => id !== "NEXT_STEP");
    if (actions.length === 0 && (hasUnansweredQuiz || bossActive || isCorrectionOrHint || hadNextStep)) {
      actions = isProblemSolving
        ? ["HINT", "ANALOGY_EXAMPLE"]
        : ["HINT", hasExplicitStep ? "EXPLAIN_SIMPLER" : "EXPLAIN_EASIER"];
    }
  }

  // ข้อความชวนไปหัวข้อถัดไปหรือลองทำโจทย์ — ห้ามขึ้นปุ่มขอคำใบ้ และให้มีปุ่มไปต่อ/ฝึกทำเสมอ
  if (isTransitionOffer) {
    actions = actions.filter((id) => id !== "HINT");
    const hasForwardAction = actions.some(
      (id) => id === "PRACTICE_PROBLEM" || id === "QUICK_CHECK" || id === "NEXT_STEP",
    );
    if (!hasForwardAction) {
      actions = ["PRACTICE_PROBLEM", "QUICK_CHECK", "NEXT_STEP"];
    }
  }

  // หลังอธิบายแนวคิด ให้มีปุ่ม "ลองทำโจทย์" และ "ทวนความเข้าใจ" พร้อมกดได้ (ยกเว้นระหว่างมีควิซ ดวลบอส เพิ่งตอบผิด หรือสุ่มปรับโจทย์)
  if (canSuggestPractice && isExplanation && !isProblemSolving) {
    const insertIdx = actions[0] === "NEXT_STEP" ? 1 : 0;
    if (canSuggestQuickCheck && !actions.includes("QUICK_CHECK")) {
      actions = [...actions.slice(0, insertIdx), "QUICK_CHECK", ...actions.slice(insertIdx)];
    }
    if (!actions.includes("PRACTICE_PROBLEM")) {
      actions = [...actions.slice(0, insertIdx), "PRACTICE_PROBLEM", ...actions.slice(insertIdx)];
    }
  } else if (!canSuggestPractice) {
    actions = actions.filter((id) => id !== "PRACTICE_PROBLEM" && id !== "QUICK_CHECK");
  }
  if (hasQuickQuiz) {
    actions = actions.filter((id) => id !== "QUICK_CHECK");
  }

  if (feedback === "down" && !actions.includes("EXPLAIN_EASIER")) {
    actions = [...actions.filter((id) => id !== "NEXT_STEP").slice(0, 2), "EXPLAIN_EASIER"];
  }

  // ลบซ้ำและจำกัดสูงสุด 3 ปุ่มเพื่อไม่ให้รกหน้าจอ
  const uniqueActions = Array.from(new Set(actions)).slice(0, 3);
  if (uniqueActions.length === 0) {
    return { modeLabel: "", actions: [] };
  }

  const modeLabel = hasUnansweredQuiz || bossActive
    ? "ตัวช่วยสำหรับคำถามนี้:"
    : isCorrectionOrHint || feedback === "down"
      ? "ตัวช่วยอธิบายเพิ่ม:"
      : isTransitionOffer
        ? "ไปต่อกันเลย:"
        : isAskingQuestion && isProblemSolving
          ? "ตัวช่วยสำหรับคำถามนี้:"
          : "ไปต่อหรือฝึกทำ:";

  return { modeLabel, actions: uniqueActions };
}

function resolveFollowUpQuestions(
  message: ChatMessage,
  quizAnswered: boolean,
  bossActive: boolean,
): string[] {
  const text = (message.content || "").trim();
  if (message.role !== "assistant" || message.isError || !text) return [];
  if (/(ช่วยได้เฉพาะวิชา|นอกขอบเขตบทเรียน|นอกเรื่องวิชา|ไม่สามารถช่วยเรื่องนอกวิชา)/.test(text)) {
    return [];
  }
  const serverQuestions = message.meta?.suggestedQuestions;
  if (Array.isArray(serverQuestions) && serverQuestions.length > 0) {
    return serverQuestions.slice(0, 3);
  }
  const hasUnansweredQuiz = Boolean(message.meta?.quickQuiz) && !quizAnswered;
  const isPivoted = Boolean(message.meta?.questionPivoted);
  const isExplanation = /(Step\s*\d+|ขั้นที่\s*\d+|หลักการ|ความหมาย|สรุป|\*\*[^*]+\*\*|\n[-•]\s)/i.test(text);
  if (!hasUnansweredQuiz && !bossActive && !isPivoted && isExplanation && text.length >= 80) {
    return FALLBACK_FOLLOWUP_QUESTIONS;
  }
  return [];
}

function isThoughtProvokingQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 360) return false;
  if (/(ช่วยได้เฉพาะวิชา|นอกขอบเขตบทเรียน|นอกเรื่องวิชา|การ์ดด้านล่าง)/.test(trimmed)) {
    return false;
  }
  if (/\?["'”’)\]]*$/.test(trimmed)) return true;
  return /(ลองคิด|ลองเดา|ลองตอบ|ลองเล่า|ลองทาย|ลองคำนวณ|ลองปรับคำตอบ|คิดว่า.*(?:ไหม|มั้ย|ยังไง|อย่างไร|เท่าไหร่|เท่าไร|อะไร|ทำไม)|เกิดอะไรขึ้น|จะเป็นยังไง|จะเป็นอย่างไร|ไหมครับ|มั้ยครับ|หรือเปล่า)/.test(trimmed);
}

function stripRawHtmlOutsideCode(raw: string): string {
  if (!raw || !raw.includes("<")) return raw;
  const codeSplitter = /(```[\s\S]*?```|`[^`\n]+`)/g;
  const cleaned = raw
    .split(codeSplitter)
    .map((part, index) => {
      // Odd indices are captured code fences/spans — preserve verbatim
      if (index % 2 === 1) return part;
      return part
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<(?:strong|b)(?:\s[^>]*)?>([\s\S]*?)<\/(?:strong|b)>/gi, "**$1**")
        .replace(/<(?:em|i)(?:\s[^>]*)?>([\s\S]*?)<\/(?:em|i)>/gi, "$1")
        .replace(/<code(?:\s[^>]*)?>([\s\S]*?)<\/code>/gi, "`$1`")
        .replace(/<li(?:\s[^>]*)?>/gi, "\n- ")
        .replace(/<\/li>/gi, "")
        .replace(/<\/?(?:div|p|section|article|blockquote|aside|header|footer|ul|ol|h[1-6]|hr)(?:\s[^>]*)?\/?>/gi, "\n")
        .replace(/<\/?(?:span|u|mark|small|font|sub|sup|center|a|strong|b|em|i)(?:\s[^>]*)?>/gi, "")
        .replace(/<(?:div|p|span|strong|em|br|li|ul|ol|blockquote|code|section|article|aside)\b[^>]*$/i, "");
    })
    .join("");
  return cleaned.replace(/\n{3,}/g, "\n\n").trim();
}

function AssistantContent({ content, onExplainStep }: { content: string; onExplainStep?: (stepNumber: string, text: string) => void }) {
  const blocks: ReactNode[] = [];
  const displayContent = stripRawHtmlOutsideCode(decodeHtmlEntities(content));
  const highlightSequence = { value: 0 };
  let paragraph: string[] = [];
  let pendingStepNumber: string | null = null;
  let codeBlock: { lang: string; lines: string[] } | null = null;

  const isTableLine = (trimmed: string) => trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.length >= 3;
  const splitTableRow = (trimmed: string) => trimmed.slice(1, -1).split("|").map((cell) => cell.trim());
  const isSeparatorRow = (cells: string[]) => cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));

  const pushStepBlock = (stepNum: string, text: string) => {
    blocks.push(
      <div key={`n-${blocks.length}`} className="rounded-2xl border border-teal-200/80 bg-teal-50/45 px-3 py-2.5 sm:px-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-2">
              <span className="cosmo-step-pill inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide shadow-xs">
                Step {stepNum}
              </span>
            </div>
            <p className="leading-[1.68] text-slate-800 sm:leading-7">{renderInlineContent(text, highlightSequence)}</p>
          </div>
          {onExplainStep && (
            <button
              type="button"
              onClick={() => onExplainStep(stepNum, text)}
              title={`ขอคำอธิบายเพิ่มสำหรับ Step ${stepNum}`}
              className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white shadow-xs transition hover:scale-105 hover:bg-blue-700"
              aria-label={`อธิบาย Step ${stepNum} เพิ่มเติม`}
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>,
    );
  };

  const flushCodeBlock = () => {
    if (!codeBlock) return;
    const { lang, lines } = codeBlock;
    blocks.push(
      <div key={`code-${blocks.length}`} className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900 text-slate-100 shadow-xs">
        {lang && (
          <div className="border-b border-slate-700/80 bg-slate-800/80 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wide text-slate-300">
            {lang}
          </div>
        )}
        <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed sm:text-[13px]">
          <code>{lines.join("\n")}</code>
        </pre>
      </div>,
    );
    codeBlock = null;
  };

  const flushParagraph = (isFinalBlock = false) => {
    if (paragraph.length === 0) return;
    const text = paragraph.join("\n");
    if (isFinalBlock && blocks.length >= 1 && isThoughtProvokingQuestion(text)) {
      blocks.push(
        <div key={`pq-${blocks.length}`} className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-slate-800">
          <p className="whitespace-pre-line leading-[1.68] sm:leading-7">
            <Sparkles className="mr-1.5 inline h-3.5 w-3.5 align-[-2px] text-amber-600" />
            {renderInlineContent(text, highlightSequence)}
          </p>
        </div>,
      );
    } else {
      blocks.push(
        <p key={`p-${blocks.length}`} className="whitespace-pre-line leading-[1.68] text-slate-800 sm:leading-7">
          {renderInlineContent(text, highlightSequence)}
        </p>,
      );
    }
    paragraph = [];
  };

  const rawLines = displayContent.split("\n");
  while (rawLines.length > 0 && !rawLines[rawLines.length - 1].trim()) {
    rawLines.pop();
  }
  for (let i = 0; i < rawLines.length; i += 1) {
    const rawLine = rawLines[i];
    const line = rawLine.trim();

    if (line.startsWith("```")) {
      if (!codeBlock) {
        flushParagraph();
        pendingStepNumber = null;
        codeBlock = { lang: line.slice(3).trim(), lines: [] };
      } else {
        flushCodeBlock();
      }
      continue;
    }

    if (codeBlock) {
      codeBlock.lines.push(rawLine);
      continue;
    }

    if (!line) {
      flushParagraph();
      continue;
    }

    if (isTableLine(line) && i + 1 < rawLines.length && isTableLine(rawLines[i + 1].trim())) {
      const sepCells = splitTableRow(rawLines[i + 1].trim());
      if (isSeparatorRow(sepCells)) {
        flushParagraph();
        pendingStepNumber = null;
        const headerCells = splitTableRow(line);
        const bodyRows: string[][] = [];
        let j = i + 2;
        while (j < rawLines.length && isTableLine(rawLines[j].trim())) {
          bodyRows.push(splitTableRow(rawLines[j].trim()));
          j += 1;
        }
        blocks.push(
          <div key={`t-${blocks.length}`} className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 text-slate-700">
                <tr>
                  {headerCells.map((cell, cIdx) => (
                    <th key={cIdx} className="whitespace-nowrap border-b border-slate-200 px-3 py-2 font-semibold [overflow-wrap:normal] break-normal">
                      {renderInlineContent(cell, highlightSequence)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                {bodyRows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50/70">
                    {headerCells.map((_, cIdx) => (
                      <td key={cIdx} className="px-3 py-2 align-top [overflow-wrap:normal] break-normal">
                        {renderInlineContent(row[cIdx] ?? "", highlightSequence)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        i = j - 1;
        continue;
      }
    }

    const heading = line.match(/^#{1,3}\s+(.+)$/);
    if (heading) {
      flushParagraph();
      pendingStepNumber = null;
      blocks.push(
        <h3 key={`h-${blocks.length}`} className="border-b border-teal-100 pb-1 text-sm font-bold text-blue-800">
          {renderInlineContent(heading[1], highlightSequence)}
        </h3>,
      );
      continue;
    }

    const quoteMatch = line.match(/^>\s+(.+)$/);
    if (quoteMatch) {
      flushParagraph();
      pendingStepNumber = null;
      blocks.push(
        <blockquote key={`q-${blocks.length}`} className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-slate-800">
          <p className="leading-[1.68] sm:leading-7">
            <Sparkles className="mr-1.5 inline h-3.5 w-3.5 align-[-2px] text-amber-600" />
            {renderInlineContent(quoteMatch[1], highlightSequence)}
          </p>
        </blockquote>,
      );
      continue;
    }

    const explicitStep = line.match(/^(?:\*\*)?Step\s+(\d+)(?:\s*\(([^)]+)\))?\s*[:.]\s*(.+?)(?:\*\*)?$/i);
    if (explicitStep) {
      flushParagraph();
      pendingStepNumber = null;
      const badgeLabel = explicitStep[2] ? `${explicitStep[1]} · ${explicitStep[2].trim()}` : explicitStep[1];
      const stepBody = explicitStep[3].replace(/^\*\*\s*/, "").replace(/\s*\*\*$/, "").trim();
      pushStepBlock(badgeLabel, stepBody);
      continue;
    }

    const numbered = line.match(/^(\d+)[.)]\s+(.+)$/);
    if (numbered) {
      flushParagraph();
      pendingStepNumber = null;
      blocks.push(
        <div key={`ol-${blocks.length}`} className="flex items-start gap-2 sm:gap-2.5">
          <span className="mt-1 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-blue-100 px-1.5 text-[11px] font-bold text-blue-800">
            {numbered[1]}
          </span>
          <p className="min-w-0 flex-1 leading-[1.68] text-slate-800 sm:leading-7">{renderInlineContent(numbered[2], highlightSequence)}</p>
        </div>,
      );
      continue;
    }

    const standaloneNumber = line.match(/^\*\*(\d+)[.)]?\*\*$/);
    if (standaloneNumber) {
      flushParagraph();
      pendingStepNumber = standaloneNumber[1];
      continue;
    }

    const bullet = line.match(/^(?:[-*•])\s+(.+)$/);
    if (bullet) {
      flushParagraph();
      pendingStepNumber = null;
      blocks.push(
        <div key={`b-${blocks.length}`} className="flex items-start gap-2 sm:gap-2.5">
          <span className="mt-2.5 h-2 w-2 shrink-0 rounded-full bg-teal-500" />
          <p className="min-w-0 flex-1 leading-[1.68] text-slate-800 sm:leading-7">{renderInlineContent(bullet[1], highlightSequence)}</p>
        </div>,
      );
      continue;
    }

    if (pendingStepNumber) {
      pushStepBlock(pendingStepNumber, line);
      pendingStepNumber = null;
    } else {
      paragraph.push(line);
    }
  }
  flushCodeBlock();
  flushParagraph(true);
  if (pendingStepNumber) {
    blocks.push(<span key={`n-${blocks.length}`} className="cosmo-step-pill inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold">Step {pendingStepNumber}</span>);
  }

  return <div className="space-y-2.5">{blocks}</div>;
}

function nowMillis() {
  return Date.now();
}

export default function ChatPage() {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([welcomeMessage]);
  const isChatRestored = true;
  const [config, setConfig] = useState<ChatConfig>({
    subjectName: "คณิตศาสตร์",
    schoolName: "",
    gradeLevel: "ม.5",
    roomName: "",
    teacherName: "ครูประจำวิชา",
    teacherAvatarData: "",
    teacherStyle: "ครูชวนคิด",
    schoolScope: "",
  });
  const [studentProfile, setStudentProfile] = useState<StudentProfile>(defaultStudentProfile);
  const [classrooms, setClassrooms] = useState<StudentClassroom[]>([]);
  const [classroomId, setClassroomId] = useState<number | null>(null);
  const [classroomsLoading, setClassroomsLoading] = useState(false);
  const [classroomsLoaded, setClassroomsLoaded] = useState(false);
  const [isProfileEditorOpen, setIsProfileEditorOpen] = useState(false);
  const [profileDraft, setProfileDraft] = useState<StudentProfile>(defaultStudentProfile);
  const [careerDraft, setCareerDraft] = useState("");
  const [styleDraft, setStyleDraft] = useState("");
  const [personaSummaryDraft, setPersonaSummaryDraft] = useState("");
  const [activity, setActivity] = useState<StudentActivity>(defaultActivity);
  const [topicProgress, setTopicProgress] = useState<TopicProgressMap>({});
  const [otherRoomsMedals, setOtherRoomsMedals] = useState<LessonMedalItem[]>([]);
  const [isMasteryCelebrationOpen, setIsMasteryCelebrationOpen] = useState(false);
  const [newlyMasteredTopicLabel, setNewlyMasteredTopicLabel] = useState("");
  const [studentDocuments, setStudentDocuments] = useState<StudentDocument[]>([]);
  const [documentsLoadedForRoomId, setDocumentsLoadedForRoomId] = useState<number | null>(null);
  const [activeDocumentId, setActiveDocumentId] = useState<number | null>(null);
  const [activeDocumentPage, setActiveDocumentPage] = useState<number | null>(null);
  const [isDocumentOpen, setIsDocumentOpen] = useState(false);
  const [loadingDocumentId, setLoadingDocumentId] = useState<number | null>(null);
  const [documentError, setDocumentError] = useState("");
  const fetchingDocIdsRef = useRef<Set<number>>(new Set());
  const [isTeacherChatOpen, setIsTeacherChatOpen] = useState(false);
  const [teacherMessages, setTeacherMessages] = useState<TeacherMessage[]>([]);
  const [teacherInput, setTeacherInput] = useState("");
  const [teacherChatError, setTeacherChatError] = useState("");
  const [isSendingTeacherMessage, setIsSendingTeacherMessage] = useState(false);
  const [studentChatAttachment, setStudentChatAttachment] = useState<{ file: File; kind: "IMAGE" | "DOCUMENT"; previewUrl?: string } | null>(null);
  const [isStudentAttachMenuOpen, setIsStudentAttachMenuOpen] = useState(false);
  const [studentMsgActionMenu, setStudentMsgActionMenu] = useState<{ message: TeacherMessage; x: number; y: number } | null>(null);
  const [teacherChatLightbox, setTeacherChatLightbox] = useState<LightboxImage | null>(null);
  const [isTeacherChatDragOver, setIsTeacherChatDragOver] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [joinRequests, setJoinRequests] = useState<StudentJoinRequest[]>([]);
  const [openClassrooms, setOpenClassrooms] = useState<StudentClassroom[]>([]);
  const [joiningOpenRoomId, setJoiningOpenRoomId] = useState<number | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [isQrScannerOpen, setIsQrScannerOpen] = useState(false);
  const [submittingJoinRequest, setSubmittingJoinRequest] = useState(false);
  const [cancellingRequestId, setCancellingRequestId] = useState<number | null>(null);
  const [goalItem, setGoalItem] = useState<GoalItemData | null>(null);
  const [progressHubTab, setProgressHubTab] = useState<ProgressHubTab | null>(null);
  const feedback = useFeedback();
  const setGoalBanner = useCallback((msg: string) => {
    if (!msg.trim()) return;
    if (msg.startsWith("+") || msg.startsWith("ยินดีด้วย")) {
      feedback.success(msg, "ไอเทมเป้าหมาย");
    } else {
      feedback.info(msg, "ไอเทมเป้าหมาย");
    }
  }, [feedback]);
  const setRiskBanner = useCallback((msg: string) => {
    if (msg.trim()) feedback.warning(msg, "ตรวจสอบความซื่อสัตย์ทางวิชาการ");
  }, [feedback]);
  const [messageFeedback, setMessageFeedback] = useState<Record<string, "up" | "down">>({});
  const [quizAnswers, setQuizAnswers] = useState<Record<string, { selectedIndex: number; isCorrect: boolean | null }>>({});
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({});
  const [isAskHelperOpen, setIsAskHelperOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [learningMode, setLearningMode] = useState<"NORMAL" | "STORY" | "BONUS">("NORMAL");
  const [bonusDirection, setBonusDirection] = useState<"AUTO" | "APPLY" | "BRIDGE">("AUTO");
  const [showPersonaModal, setShowPersonaModal] = useState(false);
  const [isAssignmentsDrawerOpen, setIsAssignmentsDrawerOpen] = useState(false);
  const [pendingAssignmentCount, setPendingAssignmentCount] = useState(0);
  const [quotaStatus, setQuotaStatus] = useState<QuotaStatusData | null>(null);
  const [bossBattle, setBossBattle] = useState<{ active: boolean; hp: number; maxHp: number; round: number; hitShake: boolean }>({
    active: false,
    hp: 3,
    maxHp: 3,
    round: 1,
    hitShake: false,
  });
  const [comboStreak, setComboStreak] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [defeatedBossCount, setDefeatedBossCount] = useState(0);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [savedChatSessions, setSavedChatSessions] = useState<SavedChatSession[]>([]);
  const [viewingArchiveId, setViewingArchiveId] = useState<string | null>(null);
  const [isNewChatModalOpen, setIsNewChatModalOpen] = useState(false);
  const [saveCurrentBeforeReset, setSaveCurrentBeforeReset] = useState(true);
  const [resetProgressWithChat, setResetProgressWithChat] = useState(false);
  const [serverActiveTopic, setServerActiveTopic] = useState<LearningTopic | null>(null);
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [savingStudentAvatar, setSavingStudentAvatar] = useState(false);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const setError = useCallback((msg: string) => {
    if (msg.trim()) feedback.error(msg);
  }, [feedback]);
  const bottomRef = useRef<HTMLDivElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const studentAvatarInputRef = useRef<HTMLInputElement>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const teacherChatEndRef = useRef<HTMLDivElement>(null);
  const teacherChatPhotoRef = useRef<HTMLInputElement>(null);
  const teacherChatGalleryRef = useRef<HTMLInputElement>(null);
  const teacherChatDocRef = useRef<HTMLInputElement>(null);
  const studentAttachMenuRef = useRef<HTMLDivElement>(null);
  const requestControllerRef = useRef<AbortController | null>(null);
  const messageWasPastedRef = useRef(false);
  const pastedCharsThisTurnRef = useRef(0);
  const turnEditCountRef = useRef(0);
  const turnStartMillisRef = useRef<number>(0);
  const turnTabSwitchCountRef = useRef(0);
  const turnAwaySecondsRef = useRef(0);
  const awayStartedAtRef = useRef<number>(0);
  const loadedProgressKeyRef = useRef("");
  const activityRef = useRef<StudentActivity>(defaultActivity);
  const activitySyncTimerRef = useRef<number | null>(null);
  const docBlobUrlsRef = useRef<string[]>([]);
  const docReqSeqRef = useRef(0);
  const bossBattleRef = useRef(bossBattle);
  const topicProgressRef = useRef(topicProgress);
  const comboStreakRef = useRef(comboStreak);
  const bestComboRef = useRef(bestCombo);
  const defeatedBossCountRef = useRef(defeatedBossCount);
  const isSidebarOpenRef = useRef(isSidebarOpen);
  const isTeacherChatOpenRef = useRef(isTeacherChatOpen);
  const changeClassroomRef = useRef<(nextId: number) => void>(() => undefined);
  const authUserId = authUser?.id ?? null;
  const authUserRole = authUser?.role ?? null;

  const revokeDocumentBlobUrls = useCallback(() => {
    for (const url of docBlobUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    docBlobUrlsRef.current = [];
  }, []);

  useEffect(() => {
    activityRef.current = activity;
  }, [activity]);

  useEffect(() => {
    bossBattleRef.current = bossBattle;
  }, [bossBattle]);

  useEffect(() => {
    topicProgressRef.current = topicProgress;
  }, [topicProgress]);

  useEffect(() => {
    comboStreakRef.current = comboStreak;
  }, [comboStreak]);

  useEffect(() => {
    bestComboRef.current = bestCombo;
  }, [bestCombo]);

  useEffect(() => {
    defeatedBossCountRef.current = defeatedBossCount;
  }, [defeatedBossCount]);

  useEffect(() => {
    isSidebarOpenRef.current = isSidebarOpen;
  }, [isSidebarOpen]);

  useEffect(() => {
    isTeacherChatOpenRef.current = isTeacherChatOpen;
  }, [isTeacherChatOpen]);

  useEffect(() => () => {
    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    if (activitySyncTimerRef.current !== null) {
      window.clearTimeout(activitySyncTimerRef.current);
      activitySyncTimerRef.current = null;
    }
    revokeDocumentBlobUrls();
  }, [revokeDocumentBlobUrls]);

  const resetTurnTelemetry = useCallback(() => {
    messageWasPastedRef.current = false;
    pastedCharsThisTurnRef.current = 0;
    turnEditCountRef.current = 0;
    turnStartMillisRef.current = 0;
    turnTabSwitchCountRef.current = 0;
    turnAwaySecondsRef.current = 0;
    awayStartedAtRef.current = 0;
  }, []);

  useEffect(() => {
    if (!authUser || !classroomId) return;
    const markAway = () => {
      if (awayStartedAtRef.current > 0) return;
      awayStartedAtRef.current = nowMillis();
      turnTabSwitchCountRef.current += 1;
      setActivity((cur) => ({ ...cur, tabSwitchCount: (cur.tabSwitchCount || 0) + 1 }));
    };
    const markReturned = () => {
      if (awayStartedAtRef.current <= 0) return;
      const elapsedSec = Math.max(0, Math.round((nowMillis() - awayStartedAtRef.current) / 1000));
      awayStartedAtRef.current = 0;
      turnAwaySecondsRef.current += elapsedSec;
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") markAway();
      else markReturned();
    };
    window.addEventListener("blur", markAway);
    window.addEventListener("focus", markReturned);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", markAway);
      window.removeEventListener("focus", markReturned);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [authUser, classroomId]);

  useEffect(() => {
    const el = chatInputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [input]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(async () => {
      const stored = getStoredUser();
      const token = getAuthToken();
      if (!token) {
        if (!cancelled) setAuthChecked(true);
        return;
      }
      if (stored && !cancelled) {
        setAuthUser(stored);
        const initialProfile = {
          name: stored.displayName,
          gradeLevel: stored.gradeLevel || "ม.5",
          interests: stored.interests || "",
        };
        setStudentProfile(initialProfile);
        setProfileDraft(initialProfile);
      }
      try {
        const res = await authFetch(`${API_URL}/auth/me`);
        if (!res.ok) {
          if (res.status === 401 && !cancelled) {
            clearAuthSession();
            setAuthUser(null);
          }
          return;
        }
        const me = (await res.json()) as AuthUser;
        if (cancelled) return;
        setAuthUser(me);
        // ซิงก์ข้อมูลผู้ใช้กลับ localStorage เสมอเพื่อให้ PrivacyConsentGate และแท็บอื่นเห็นสถานะล่าสุด
        if (token) saveAuthSession(token, me);
        const synced = {
          name: me.displayName,
          gradeLevel: me.gradeLevel || "ม.5",
          interests: me.interests || "",
        };
        setStudentProfile(synced);
        setProfileDraft(synced);
      } catch {
        // ignore
      } finally {
        if (!cancelled) setAuthChecked(true);
      }
    });
    return () => { cancelled = true; };
  }, [router]);

  useEffect(() => {
    if (!isProfileEditorOpen) return;
    void Promise.resolve().then(() => {
      setCareerDraft(goalItem?.dreamCareer || "");
      setStyleDraft(goalItem?.learningStyle || "");
      setPersonaSummaryDraft(goalItem?.personaSummary || "");
    });
  }, [isProfileEditorOpen, goalItem?.dreamCareer, goalItem?.learningStyle, goalItem?.personaSummary]);

  useEffect(() => {
    if (!authUser || !isChatRestored || !classroomId) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      void authFetch(`${API_URL}/student/goal-item?studentName=${encodeURIComponent(studentProfile.name)}&classroomId=${classroomId}`)
        .then(async (res) => {
          if (!res.ok || cancelled) return;
          const data = (await res.json()) as GoalItemData;
          if (!cancelled) setGoalItem(data);
        })
        .catch(() => undefined);
    }, 250 + Math.floor(Math.random() * 350));
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [authUser, isChatRestored, studentProfile.name, classroomId]);

  // โหลดประวัติแชตและความคืบหน้าจากฐานข้อมูล (แยกตามบัญชี authUser.id และห้องเรียน 100%)
  useEffect(() => {
    if (!authUserId || !classroomId) return;
    let cancelled = false;
    loadedProgressKeyRef.current = "";
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setMessages([welcomeMessage]);
      setTopicProgress({});
      setOtherRoomsMedals([]);
      setServerActiveTopic(null);
      setActivity(defaultActivity);
    });
    void authFetch(`${API_URL}/chat/history?classroomId=${classroomId}`)
      .then(async (res) => {
        if (!res.ok || cancelled) return;
        const data = await readJsonSafe<{
          messages?: ChatMessage[];
          progressByTopic?: TopicProgressMap;
          activity?: Partial<StudentActivity>;
          otherRoomsMasteredMedals?: Array<LessonMedalItem & { topicKey?: string }>;
        }>(res);
        if (cancelled) return;
        // เมื่อกลับมาเข้าเว็บ/เปิดห้องเรียน ให้เริ่มแชตใหม่เสมอ และย้ายประวัติแชตเดิมไปเก็บฝั่งซ้าย (คงความคืบหน้าไว้ครบ)
        if (Array.isArray(data.messages) && data.messages.length > 0) {
          const roomArchiveKey = `${CHAT_ARCHIVES_KEY}:${authUserId}:${classroomId}`;
          const roomCursorKey = `${CHAT_ARCHIVE_CURSOR_KEY}:${authUserId}:${classroomId}`;
          let storedArchives: SavedChatSession[] = [];
          let storedCursor = 0;
          if (hasPreferenceStorageConsent()) {
            try {
              const raw = window.localStorage.getItem(roomArchiveKey);
              const parsed = raw ? (JSON.parse(raw) as SavedChatSession[]) : [];
              if (Array.isArray(parsed)) storedArchives = parsed;
              storedCursor = Number(window.localStorage.getItem(roomCursorKey)) || 0;
            } catch {
              storedArchives = [];
            }
          }
          const maxArchivedDbId = storedArchives.reduce((maxId, session) => {
            const sessionMax = session.messages.reduce((mMax, msg) => Math.max(mMax, parseDbMessageId(msg.id)), 0);
            return Math.max(maxId, sessionMax);
          }, storedCursor);
          const unarchivedTurns = data.messages.filter((msg) => {
            if (msg.id === "welcome") return false;
            const dbId = parseDbMessageId(msg.id);
            return dbId > maxArchivedDbId || (dbId === 0 && maxArchivedDbId === 0);
          });
          if (unarchivedTurns.length > 0) {
            const fp = buildArchiveFingerprint(unarchivedTurns);
            const alreadySaved = storedArchives.some(
              (s) => (s.fingerprint || buildArchiveFingerprint(s.messages)) === fp,
            );
            const nextCursor = unarchivedTurns.reduce(
              (mMax, msg) => Math.max(mMax, parseDbMessageId(msg.id)),
              maxArchivedDbId,
            );
            if (!alreadySaved) {
              const archived = createSavedSession(unarchivedTurns, "แชตครั้งก่อน");
              const nextArchives = [archived, ...storedArchives].slice(0, MAX_SAVED_ARCHIVES);
              setSavedChatSessions(nextArchives);
              if (hasPreferenceStorageConsent()) {
                try {
                  window.localStorage.setItem(roomArchiveKey, JSON.stringify(nextArchives));
                } catch {
                  // ignore storage quota errors
                }
              }
            }
            if (nextCursor > storedCursor && hasPreferenceStorageConsent()) {
              try {
                window.localStorage.setItem(roomCursorKey, String(nextCursor));
              } catch {
                // ignore
              }
            }
          }
        }
        setViewingArchiveId(null);
        const nextProgress: TopicProgressMap = {};
        if (data.progressByTopic && typeof data.progressByTopic === "object") {
          for (const [k, v] of Object.entries(data.progressByTopic)) {
            if (typeof v === "number" && Number.isFinite(v)) {
              nextProgress[k] = Math.max(0, Math.min(100, v));
            }
          }
        }
        setTopicProgress(nextProgress);
        setOtherRoomsMedals(
          Array.isArray(data.otherRoomsMasteredMedals)
            ? data.otherRoomsMasteredMedals
                .filter(
                  (m): m is LessonMedalItem & { topicKey?: string } =>
                    Boolean(m && typeof m.key === "string" && typeof m.label === "string" && m.label.trim()),
                )
                .map((m) => ({
                  key: m.key,
                  label: (m.topicKey && TOPIC_LABELS[m.topicKey]) || m.label,
                  ...(m.subjectName ? { subjectName: m.subjectName } : {}),
                }))
            : [],
        );
        if (data.activity && typeof data.activity === "object" && Object.keys(data.activity).length > 0) {
          setActivity({
            ...defaultActivity,
            pasteCount: Number(data.activity.pasteCount) || 0,
            editCount: Number(data.activity.editCount) || 0,
            deleteCount: Number(data.activity.deleteCount) || 0,
            answerCount: Number(data.activity.answerCount) || 0,
            tabSwitchCount: Number(data.activity.tabSwitchCount) || 0,
            activeSeconds: Number(data.activity.activeSeconds) || 0,
            hintRequestCount: Number(data.activity.hintRequestCount) || 0,
            cheatAlertCount: Number(data.activity.cheatAlertCount) || 0,
            selfSolvedCount: Number(data.activity.selfSolvedCount) || 0,
            riskScore: Number(data.activity.riskScore) || 0,
          });
        }
        loadedProgressKeyRef.current = `db:${authUserId}:${classroomId}`;
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [authUserId, classroomId]);

  const handleLogout = () => {
    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    if (activitySyncTimerRef.current !== null) {
      window.clearTimeout(activitySyncTimerRef.current);
      activitySyncTimerRef.current = null;
    }
    revokeDocumentBlobUrls();
    clearAuthSession();
    loadedProgressKeyRef.current = "";
    setIsLoading(false);
    setPendingImage(null);
    setMessageFeedback({});
    setQuizAnswers({});
    setExpandedSources({});
    setIsAskHelperOpen(false);
    setBossBattle({ active: false, hp: 3, maxHp: 3, round: 1, hitShake: false });
    setComboStreak(0);
    setBestCombo(0);
    setDefeatedBossCount(0);
    setStudentDocuments([]);
    setDocumentsLoadedForRoomId(null);
    setActiveDocumentId(null);
    setActiveDocumentPage(null);
    setAuthUser(null);
    setClassrooms([]);
    setClassroomId(null);
    setClassroomsLoaded(false);
    setIsTeacherChatOpen(false);
    setTeacherMessages([]);
    setGoalItem(null);
    setMessages([welcomeMessage]);
    setTopicProgress({});
    setOtherRoomsMedals([]);
    setServerActiveTopic(null);
    setActivity(defaultActivity);
    setStudentProfile(defaultStudentProfile);
    setProfileDraft(defaultStudentProfile);
  };

  const loadStudentClassrooms = useCallback(async (showFeedback = false, autoSelect = true) => {
    if (!authUserId) {
      setClassrooms([]);
      setJoinRequests([]);
      setOpenClassrooms([]);
      setClassroomId(null);
      if (authChecked) setClassroomsLoaded(true);
      setClassroomsLoading(false);
      return;
    }
    setClassroomsLoading(true);
    try {
      const [response, reqResponse, openResponse] = await Promise.all([
        authFetch(`${API_URL}/student/classrooms`),
        authUserRole === "STUDENT" ? authFetch(`${API_URL}/student/join-requests`) : Promise.resolve(null),
        authUserRole === "STUDENT" ? authFetch(`${API_URL}/student/open-classrooms`) : Promise.resolve(null),
      ]);
      if (reqResponse && reqResponse.ok) {
        const reqData = (await reqResponse.json()) as StudentJoinRequest[];
        setJoinRequests(Array.isArray(reqData) ? reqData : []);
      }
      if (openResponse && openResponse.ok) {
        const openData = (await openResponse.json()) as StudentClassroom[];
        setOpenClassrooms(Array.isArray(openData) ? openData : []);
      }
      if (!response.ok) return;
      const data = (await response.json()) as StudentClassroom[];
      const list = Array.isArray(data) ? data : [];
      setClassrooms(list);
      setClassroomsLoaded(true);

      const sessionKey = `learnzy-active-room:${authUserId}`;
      let sessionRoomId = 0;
      try {
        sessionRoomId = Number(window.sessionStorage.getItem(sessionKey)) || 0;
      } catch {
        sessionRoomId = 0;
      }

      if (list.length === 0) {
        setClassroomId(null);
        if (showFeedback) {
          feedback.info("ยังไม่พบห้องเรียนที่อนุมัติแล้ว คุณสามารถกรอกรหัสห้อง 6 หลักเพื่อส่งคำขอให้ครูอนุมัติได้");
        }
        return;
      }

      if (showFeedback) {
        feedback.success(`พบห้องเรียนของคุณแล้ว ${list.length} ห้อง กรุณาเลือกห้องเรียนเพื่อเริ่มแชต`);
      }

      setClassroomId((current) => {
        if (current && list.some((room) => room.id === current)) return current;
        if (!autoSelect) return null;
        if (sessionRoomId && list.some((room) => room.id === sessionRoomId)) return sessionRoomId;
        // สำหรับนักเรียน: ต้องเลือกห้องเรียนเองก่อนเริ่มแชต ไม่เข้าห้องอัตโนมัติตอนล็อกอินใหม่
        if (authUserRole === "STUDENT") return null;
        return list[0].id;
      });
    } catch {
      // ignore transient network error
    } finally {
      setClassroomsLoading(false);
    }
  }, [authChecked, authUserId, authUserRole, feedback]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadStudentClassrooms(false);
    });
    return () => { cancelled = true; };
  }, [loadStudentClassrooms]);

  const submitJoinCodeValue = useCallback(async (rawCode: string) => {
    const cleanCode = rawCode.trim().toUpperCase();
    if (!cleanCode || submittingJoinRequest) return;
    setSubmittingJoinRequest(true);
    try {
      const response = await authFetch(`${API_URL}/student/join-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ joinCode: cleanCode }),
      });
      const data = (await response.json().catch(() => ({}))) as StudentJoinRequest & { autoApproved?: boolean; alreadyEnrolled?: boolean; message?: string; error?: string };
      if (!response.ok) {
        throw new Error(data.message || data.error || "ส่งคำขอเข้าห้องเรียนไม่สำเร็จ");
      }
      setJoinCodeInput("");
      if (data.autoApproved && data.classroomId) {
        feedback.success(
          `เข้าสู่ห้องเรียน "${data.subjectName}" เรียบร้อยแล้ว!`,
          data.alreadyEnrolled ? "เข้าห้องเรียน" : "ห้องเรียนเปิดอิสระ",
        );
        await loadStudentClassrooms(false);
        changeClassroomRef.current(data.classroomId);
      } else {
        feedback.success(
          `ส่งคำขอเข้าห้อง "${data.subjectName}" ไปยัง ${data.teacherName} แล้ว กรุณารอครูอนุมัติ`,
          "ส่งคำขอเข้าห้องเรียนแล้ว",
        );
        await loadStudentClassrooms(false);
      }
    } catch (cause) {
      setError(apiErrorMessage(cause, "ส่งคำขอเข้าห้องเรียนไม่ได้", API_URL));
    } finally {
      setSubmittingJoinRequest(false);
    }
  }, [feedback, loadStudentClassrooms, setError, submittingJoinRequest]);

  // รับรหัสห้องเรียนที่สแกนมาจาก QR Code (/login?code=XXXXXX หรือ /?code=XXXXXX):
  // - ยังไม่ล็อกอิน: พาไปหน้า /login?code=XXXXXX เพื่อถาม PIN ก่อน แล้วค่อยเข้าห้องเรียนอัตโนมัติ
  // - ล็อกอินแล้ว: เพิ่มสิทธิ์เข้าห้องเรียนและเปิดหน้าแชตของห้องนั้นทันที (หรือส่งคำขอหากห้องล็อก)
  useEffect(() => {
    if (!authChecked) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const rawUrlCode = (params.get("code") || "").trim().toUpperCase();
      const urlCode = /^[A-Z0-9]{4,12}$/.test(rawUrlCode) ? rawUrlCode : "";
      if (!authUser) {
        if (urlCode) {
          window.sessionStorage.setItem("learnzy-pending-join-code", urlCode);
          router.replace(`/login?code=${encodeURIComponent(urlCode)}`);
        }
        return;
      }
      if (authUser.role !== "STUDENT") return;
      const rawStoredCode = (window.sessionStorage.getItem("learnzy-pending-join-code") || "").trim().toUpperCase();
      const storedCode = /^[A-Z0-9]{4,12}$/.test(rawStoredCode) ? rawStoredCode : "";
      const candidate = urlCode || storedCode;
      if (candidate) {
        window.sessionStorage.removeItem("learnzy-pending-join-code");
        if (urlCode) {
          params.delete("code");
          const nextSearch = params.toString();
          window.history.replaceState(
            window.history.state,
            "",
            `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`,
          );
        }
        void Promise.resolve().then(() => {
          void submitJoinCodeValue(candidate);
        });
      }
    } catch {
      // ignore storage error
    }
  }, [authChecked, authUser, router, submitJoinCodeValue]);

  const submitJoinCodeRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await submitJoinCodeValue(joinCodeInput);
  };

  const joinOpenClassroom = async (room: StudentClassroom) => {
    if (!room.id || joiningOpenRoomId !== null) return;
    setJoiningOpenRoomId(room.id);
    try {
      const response = await authFetch(`${API_URL}/student/join-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classroomId: room.id }),
      });
      const data = (await response.json().catch(() => ({}))) as StudentJoinRequest & { autoApproved?: boolean; message?: string; error?: string };
      if (!response.ok) {
        throw new Error(data.message || data.error || "เข้าห้องเรียนไม่สำเร็จ");
      }
      feedback.success(`เข้าห้องเรียน "${room.subjectName}" เรียบร้อยแล้ว!`, "ห้องเรียนเปิดอิสระ");
      await loadStudentClassrooms(false);
      changeClassroom(room.id);
    } catch (cause) {
      setError(apiErrorMessage(cause, "เข้าห้องเรียนไม่ได้", API_URL));
    } finally {
      setJoiningOpenRoomId(null);
    }
  };

  const cancelJoinRequest = async (req: StudentJoinRequest) => {
    if (cancellingRequestId !== null) return;
    setCancellingRequestId(req.id);
    try {
      const response = await authFetch(`${API_URL}/student/join-requests/${req.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { message?: string };
        throw new Error(data.message || "ยกเลิกคำขอไม่สำเร็จ");
      }
      setJoinRequests((prev) => prev.filter((item) => item.id !== req.id));
      feedback.info(`ยกเลิกคำขอเข้าห้อง "${req.subjectName}" แล้ว`);
    } catch (cause) {
      setError(apiErrorMessage(cause, "ยกเลิกคำขอไม่ได้", API_URL));
    } finally {
      setCancellingRequestId(null);
    }
  };

  // ระหว่างนักเรียนรอครูอนุมัติ/เพิ่มเข้าห้องเรียน ให้ระบบตรวจสอบห้องเรียนและสถานะคำขอให้อัตโนมัติแบบเว้นจังหวะ
  useEffect(() => {
    if (!authUser || authUser.role !== "STUDENT" || classroomId !== null) return;
    if (classrooms.length > 0 && joinRequests.length === 0) return;
    const poll = () => { void loadStudentClassrooms(false); };
    const timer = window.setInterval(poll, 12_000 + Math.floor(Math.random() * 4_000));
    window.addEventListener("focus", poll);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", poll);
    };
  }, [authUser, classroomId, classrooms.length, joinRequests.length, loadStudentClassrooms]);

  const refreshRoomAssignmentsAndQuota = useCallback(async (roomId: number | null, options?: { skipQuota?: boolean }) => {
    if (!authUserId || !roomId) {
      setQuotaStatus(null);
      setPendingAssignmentCount(0);
      return;
    }
    const [quotaRes, assignRes] = await Promise.all([
      options?.skipQuota ? Promise.resolve(null) : authFetch(`${API_URL}/student/quota?classroomId=${roomId}`).catch(() => null),
      authUserRole === "STUDENT"
        ? authFetch(`${API_URL}/student/assignments?classroomId=${roomId}`).catch(() => null)
        : Promise.resolve(null),
    ]);
    if (quotaRes && quotaRes.ok) {
      const q = await readJsonSafe<QuotaStatusData>(quotaRes);
      if (q && typeof q.studentUsed === "number") {
        setQuotaStatus(q as QuotaStatusData);
      }
    }
    if (assignRes && assignRes.ok) {
      const list = (await assignRes.json().catch(() => [])) as Array<{
        status?: string;
        submission?: unknown;
        mySubmission?: unknown;
      }>;
      if (Array.isArray(list)) {
        setPendingAssignmentCount(
          list.filter((a) => !a.submission && !a.mySubmission && a.status !== "CLOSED").length,
        );
      }
    }
  }, [authUserId, authUserRole]);

  useEffect(() => {
    if (!authUserId || !classroomId) return;
    let cancelled = false;
    let lastFetchAt = 0;
    let initialAssignTimer: number | null = null;
    const roomIdAtMount = classroomId;
    const loadConfig = (syncDefaultGrade: boolean) => {
      if (typeof document !== "undefined" && document.hidden && !syncDefaultGrade) return;
      lastFetchAt = Date.now();
      void authFetch(`${API_URL}/chat/config?classroomId=${roomIdAtMount}`)
        .then(async (response) => {
          if (!response.ok || cancelled) return;
          const data = await readJsonSafe<Partial<ChatConfig> & { quotaStatus?: QuotaStatusData }>(response);
          if (cancelled) return;
          setConfig((current) => ({ ...current, ...data }));
          if (data.quotaStatus && typeof data.quotaStatus.studentUsed === "number") {
            setQuotaStatus(data.quotaStatus);
          }
          if (syncDefaultGrade) {
            setStudentProfile((current) => current.name === defaultStudentProfile.name
              ? { ...current, gradeLevel: data.gradeLevel || current.gradeLevel }
              : current);
          }
        })
        .catch(() => undefined);
      if (syncDefaultGrade) {
        initialAssignTimer = window.setTimeout(() => {
          initialAssignTimer = null;
          if (!cancelled) void refreshRoomAssignmentsAndQuota(roomIdAtMount, { skipQuota: true });
        }, 400 + Math.floor(Math.random() * 600));
      } else {
        void refreshRoomAssignmentsAndQuota(roomIdAtMount, { skipQuota: true });
      }
    };
    loadConfig(true);
    const refreshConfig = () => {
      if (Date.now() - lastFetchAt < 10_000) return;
      loadConfig(false);
    };
    const timer = window.setInterval(() => loadConfig(false), 45_000 + Math.floor(Math.random() * 15_000));
    window.addEventListener("focus", refreshConfig);
    return () => {
      cancelled = true;
      if (initialAssignTimer !== null) window.clearTimeout(initialAssignTimer);
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshConfig);
    };
  }, [authUserId, classroomId, refreshRoomAssignmentsAndQuota]);

  const syncActivityToServer = useCallback((snapshot: StudentActivity) => {
    if (!authUserId || !classroomId || !isChatRestored) return;
    if (loadedProgressKeyRef.current !== `db:${authUserId}:${classroomId}`) return;
    void authFetch(`${API_URL}/student/activity`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        studentName: studentProfile.name,
        gradeLevel: studentProfile.gradeLevel,
        classroomId,
        pasteCount: snapshot.pasteCount,
        editCount: snapshot.editCount,
        deleteCount: snapshot.deleteCount,
        answerCount: snapshot.answerCount,
        tabSwitchCount: snapshot.tabSwitchCount || 0,
        activeSeconds: snapshot.activeSeconds,
      }),
    }).catch(() => undefined);
  }, [authUserId, classroomId, isChatRestored, studentProfile.name, studentProfile.gradeLevel]);

  useEffect(() => {
    if (!isChatRestored || !authUserId || !classroomId) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      setActivity((current) => ({ ...current, activeSeconds: current.activeSeconds + 60 }));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [isChatRestored, authUserId, classroomId]);

  // Debounce activity sync (15s) instead of firing POST on every keystroke
  useEffect(() => {
    if (!isChatRestored || !authUserId || !classroomId) return;
    if (loadedProgressKeyRef.current !== `db:${authUserId}:${classroomId}`) return;
    if (activitySyncTimerRef.current !== null) {
      window.clearTimeout(activitySyncTimerRef.current);
    }
    activitySyncTimerRef.current = window.setTimeout(() => {
      activitySyncTimerRef.current = null;
      syncActivityToServer(activityRef.current);
    }, 15_000);
    return () => {
      if (activitySyncTimerRef.current !== null) {
        window.clearTimeout(activitySyncTimerRef.current);
        activitySyncTimerRef.current = null;
      }
    };
  }, [authUserId, activity, isChatRestored, classroomId, syncActivityToServer]);

  useEffect(() => {
    if (!authUserId || !classroomId || !isChatRestored || !studentProfile.name.trim()) return;
    let cancelled = false;
    let lastFetchAt = 0;
    let initialTimer: number | null = null;
    const loadMessages = (force = false) => {
      if (!force && typeof document !== "undefined" && document.hidden) return Promise.resolve();
      lastFetchAt = Date.now();
      return authFetch(`${API_URL}/student/teacher-chat?studentName=${encodeURIComponent(studentProfile.name)}&classroomId=${classroomId}`)
        .then(async (response) => {
          if (!response.ok || cancelled) return;
          const data = (await response.json().catch(() => null)) as TeacherMessage[] | null;
          if (cancelled || !Array.isArray(data)) return;
          const hasUnreadFromTeacher = data.some((m) => m.sender === "TEACHER" && !m.unsent && !m.readAt);
          if (isTeacherChatOpen && hasUnreadFromTeacher) {
            const nowIso = new Date().toISOString();
            setTeacherMessages(data.map((m) => (
              m.sender === "TEACHER" && !m.unsent && !m.readAt ? { ...m, readAt: nowIso } : m
            )));
            void authFetch(`${API_URL}/teacher-chat/read`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ classroomId, studentName: studentProfile.name, markUnread: false }),
            }).catch(() => undefined);
          } else {
            setTeacherMessages(data);
          }
        }).catch(() => undefined);
    };
    if (isTeacherChatOpen) {
      void loadMessages(true);
    } else {
      initialTimer = window.setTimeout(() => {
        initialTimer = null;
        if (!cancelled) void loadMessages(true);
      }, 800 + Math.floor(Math.random() * 800));
    }
    const pollIntervalMs = isTeacherChatOpen ? 5_000 : 25_000 + Math.floor(Math.random() * 10_000);
    const timer = window.setInterval(() => void loadMessages(false), pollIntervalMs);
    const onVis = () => {
      if (!document.hidden && (isTeacherChatOpen || Date.now() - lastFetchAt >= 10_000)) {
        void loadMessages(true);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      if (initialTimer !== null) window.clearTimeout(initialTimer);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [authUserId, isTeacherChatOpen, isChatRestored, studentProfile.name, classroomId]);

  useEffect(() => {
    if (!isTeacherChatOpen) return;
    teacherChatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [isTeacherChatOpen, teacherMessages.length]);

  useEffect(() => {
    if (!studentMsgActionMenu) return;
    const close = () => setStudentMsgActionMenu(null);
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") close(); };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [studentMsgActionMenu]);

  useEffect(() => {
    if (!isStudentAttachMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (studentAttachMenuRef.current && !studentAttachMenuRef.current.contains(event.target as Node)) {
        setIsStudentAttachMenuOpen(false);
      }
    };
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") setIsStudentAttachMenuOpen(false); };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [isStudentAttachMenuOpen]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: isLoading ? "auto" : "smooth", block: "end" });
  }, [messages, isLoading]);

  const recordActivity = (updater: Partial<StudentActivity> | ((cur: StudentActivity) => Partial<StudentActivity>), sync = true) => {
    const current = activityRef.current;
    const patch = typeof updater === "function" ? updater(current) : updater;
    const next: StudentActivity = { ...current, ...patch };
    activityRef.current = next;
    setActivity(next);
    if (authUserId && sync) {
      if (activitySyncTimerRef.current !== null) {
        window.clearTimeout(activitySyncTimerRef.current);
        activitySyncTimerRef.current = null;
      }
      syncActivityToServer(next);
    }
  };

  const saveStudentProfile = () => {
    const next: StudentProfile = {
      name: profileDraft.name.trim() || defaultStudentProfile.name,
      gradeLevel: profileDraft.gradeLevel.trim() || config.gradeLevel,
      interests: (profileDraft.interests || "").trim(),
    };
    const nextCareer = careerDraft.trim();
    const nextStyle = styleDraft.trim();
    const nextSummary = personaSummaryDraft.trim();
    const personaChanged = Boolean(
      classroomId && (
        nextCareer !== (goalItem?.dreamCareer || "").trim() ||
        nextStyle !== (goalItem?.learningStyle || "").trim() ||
        nextSummary !== (goalItem?.personaSummary || "").trim()
      ),
    );
    setStudentProfile(next);
    setProfileDraft(next);
    setIsProfileEditorOpen(false);
    if (authUser) {
      void authFetch(`${API_URL}/auth/me`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: next.name,
          gradeLevel: next.gradeLevel,
          interests: next.interests,
        }),
      }).then(async (res) => {
        if (res.ok) {
          const updated = await readJsonSafe<AuthUser>(res);
          if (updated.id) {
            setAuthUser(updated as AuthUser);
            const token = getAuthToken();
            if (token) saveAuthSession(token, updated as AuthUser);
          }
          if (!personaChanged) {
            feedback.success(
              next.interests
                ? `บันทึกโปรไฟล์และความสนใจ "${next.interests}" แล้ว พี่ LZ จะปรับตัวอย่างโจทย์ให้เข้ากับคุณ!`
                : "บันทึกโปรไฟล์เรียบร้อยแล้ว",
              "อัปเดตโปรไฟล์",
            );
          }
        }
      }).catch(() => undefined);
      if (personaChanged) {
        void saveGoalItem(
          goalItem?.targetMajor || "คณะวิทยาศาสตร์ / วิศวกรรมศาสตร์",
          goalItem?.itemTheme || "rocket",
          { dreamCareer: nextCareer, learningStyle: nextStyle, personaSummary: nextSummary },
        ).catch((cause) => {
          setError(apiErrorMessage(cause, "บันทึก Persona ไม่สำเร็จ", API_URL));
        });
      }
      syncActivityToServer(activityRef.current);
    }
  };

  const saveStudentAvatar = async (nextAvatarData: string) => {
    if (!authUser) {
      setError("กรุณาเข้าสู่ระบบก่อนเปลี่ยนรูปโปรไฟล์");
      return;
    }
    setSavingStudentAvatar(true);
    try {
      const res = await authFetch(`${API_URL}/auth/me/avatar`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarData: nextAvatarData }),
      });
      const data = await readJsonSafe<AuthUser & { message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "บันทึกรูปโปรไฟล์ไม่สำเร็จ");
      const updatedUser: AuthUser = { ...authUser, ...data, avatarData: nextAvatarData };
      setAuthUser(updatedUser);
      const token = getAuthToken();
      if (token) saveAuthSession(token, updatedUser);
      feedback.success(
        nextAvatarData ? "อัปเดตรูปโปรไฟล์เรียบร้อยแล้ว" : "ลบรูปโปรไฟล์เรียบร้อยแล้ว",
        "รูปโปรไฟล์",
      );
    } catch (cause) {
      setError(apiErrorMessage(cause, "อัปเดตรูปโปรไฟล์ไม่ได้", API_URL));
    } finally {
      setSavingStudentAvatar(false);
    }
  };

  const handleSelectStudentAvatar = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!isAllowedChatImageFile(file)) {
      setError("กรุณาเลือกไฟล์รูปภาพ (JPG, PNG, WebP หรือ GIF)");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError("ไฟล์รูปภาพขนาดไม่เกิน 15 MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = typeof reader.result === "string" ? reader.result : "";
      if (!rawUrl) return;
      const img = new window.Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, size, size);
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        const compressed = canvas.toDataURL("image/jpeg", 0.86);
        void saveStudentAvatar(compressed);
      };
      img.onerror = () => setError("ไม่สามารถอ่านไฟล์รูปภาพนี้ได้");
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const saveGoalItem = async (
    targetMajor: string,
    itemTheme: string,
    extras?: { dreamCareer?: string; learningStyle?: string; personaSummary?: string },
  ) => {
    if (!authUser) return;
    const res = await authFetch(`${API_URL}/student/goal-item`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        studentName: studentProfile.name,
        classroomId,
        targetMajor,
        itemTheme,
        ...(extras?.dreamCareer !== undefined ? { dreamCareer: extras.dreamCareer } : {}),
        ...(extras?.learningStyle !== undefined ? { learningStyle: extras.learningStyle } : {}),
        ...(extras?.personaSummary !== undefined ? { personaSummary: extras.personaSummary } : {}),
      }),
    });
    const updated = await readJsonSafe<GoalItemData & { message?: string; error?: string }>(res);
    if (!res.ok) {
      throw new Error(updated.message || updated.error || "บันทึกเป้าหมายไม่สำเร็จ");
    }
    setGoalItem(updated as GoalItemData);
    setGoalBanner(updated.notice || "อัปเดตเป้าหมายประจำตัวแล้ว");
  };

  const changeClassroom = (nextId: number) => {
    if (!nextId || nextId === classroomId) return;
    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    revokeDocumentBlobUrls();
    setIsLoading(false);
    setPendingImage(null);
    setMessageFeedback({});
    setQuizAnswers({});
    setExpandedSources({});
    setIsAskHelperOpen(false);
    setBossBattle({ active: false, hp: 3, maxHp: 3, round: 1, hitShake: false });
    setComboStreak(0);
    setGoalItem(null);
    setShowPersonaModal(false);
    setClassroomId(nextId);
    if (authUser) {
      try {
        window.sessionStorage.setItem(`learnzy-active-room:${authUser.id}`, String(nextId));
      } catch {
        // ignore
      }
    }
    const selectedClassroom = classrooms.find((classroom) => classroom.id === nextId);
    if (selectedClassroom?.gradeLevel) {
      setStudentProfile((current) => ({ ...current, gradeLevel: selectedClassroom.gradeLevel }));
    }
    docReqSeqRef.current += 1;
    resetTurnTelemetry();
    setStudentDocuments([]);
    setDocumentsLoadedForRoomId(null);
    setActiveDocumentId(null);
    setActiveDocumentPage(null);
    setIsDocumentOpen(false);
    setProgressHubTab(null);
    setMessages([welcomeMessage]);
    setTopicProgress({});
    setOtherRoomsMedals([]);
    setServerActiveTopic(null);
    setIsTeacherChatOpen(false);
    setTeacherMessages([]);
    setTeacherInput("");
    setStudentChatAttachment(null);
    setTeacherChatError("");
    setTeacherChatLightbox(null);
    setStudentMsgActionMenu(null);
    setViewingArchiveId(null);
    setIsNewChatModalOpen(false);
    try {
      const url = `${window.location.pathname}${window.location.search}`;
      const baseState = (window.history.state && typeof window.history.state === "object") ? window.history.state : {};
      if (window.history.state?.learnzyView === "room") {
        window.history.replaceState({ ...baseState, learnzyView: "room", roomId: nextId }, "", url);
      } else {
        window.history.pushState({ ...baseState, learnzyView: "room", roomId: nextId }, "", url);
      }
    } catch {
      // ignore history errors
    }
  };

  useEffect(() => {
    changeClassroomRef.current = changeClassroom;
  });

  const leaveClassroomSelection = useCallback(() => {
    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    docReqSeqRef.current += 1;
    resetTurnTelemetry();
    revokeDocumentBlobUrls();
    setIsLoading(false);
    setPendingImage(null);
    setMessageFeedback({});
    setQuizAnswers({});
    setExpandedSources({});
    setIsAskHelperOpen(false);
    setBossBattle({ active: false, hp: 3, maxHp: 3, round: 1, hitShake: false });
    setComboStreak(0);
    setStudentDocuments([]);
    setDocumentsLoadedForRoomId(null);
    setActiveDocumentId(null);
    setActiveDocumentPage(null);
    setIsDocumentOpen(false);
    setProgressHubTab(null);
    setIsProfileEditorOpen(false);
    setIsNewChatModalOpen(false);
    setClassroomId(null);
    setIsTeacherChatOpen(false);
    setIsSidebarOpen(false);
    setTeacherMessages([]);
    setTeacherInput("");
    setStudentChatAttachment(null);
    setTeacherChatError("");
    setTeacherChatLightbox(null);
    setStudentMsgActionMenu(null);
    if (authUser) {
      try {
        window.sessionStorage.removeItem(`learnzy-active-room:${authUser.id}`);
      } catch {
        // ignore
      }
    }
    void loadStudentClassrooms(false, false);
  }, [authUser, loadStudentClassrooms, resetTurnTelemetry, revokeDocumentBlobUrls]);

  const handleBackToRooms = () => {
    isSidebarOpenRef.current = false;
    isTeacherChatOpenRef.current = false;
    setIsSidebarOpen(false);
    setIsTeacherChatOpen(false);
    if (typeof window !== "undefined" && window.history.state?.learnzyView === "room") {
      window.history.back();
      return;
    }
    leaveClassroomSelection();
  };

  // รองรับการปัดย้อนกลับ (Swipe Back) บนมือถือให้ถอยกลับมาหน้าเลือกห้องเรียนแทนที่จะเด้งออก
  useEffect(() => {
    const onPopState = () => {
      const hadOverlay = isTeacherChatOpenRef.current || isSidebarOpenRef.current;
      if (isTeacherChatOpenRef.current) {
        setIsTeacherChatOpen(false);
      } else if (isSidebarOpenRef.current) {
        setIsSidebarOpen(false);
      } else if (classroomId !== null) {
        leaveClassroomSelection();
        return;
      }
      if (hadOverlay && classroomId !== null) {
        try {
          const url = `${window.location.pathname}${window.location.search}`;
          const baseState = (window.history.state && typeof window.history.state === "object") ? window.history.state : {};
          window.history.pushState({ ...baseState, learnzyView: "room", roomId: classroomId }, "", url);
        } catch {
          // ignore history errors
        }
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [classroomId, leaveClassroomSelection]);

  const requestDocuments = async (options?: { preferredFileName?: string }) => {
    if (!options?.preferredFileName) {
      setActiveDocumentPage(null);
    }
    setIsDocumentOpen(true);
    setDocumentError("");
    const seq = ++docReqSeqRef.current;
    const roomIdAtRequest = classroomId;
    try {
      if (!roomIdAtRequest) throw new Error("ยังไม่มีห้องเรียนให้เปิดเอกสาร");
      const response = await authFetch(`${API_URL}/student/materials?classroomId=${roomIdAtRequest}`);
      if (seq !== docReqSeqRef.current) return;
      if (!response.ok) {
        const err = await readJsonSafe<{ message?: string; error?: string }>(response);
        throw new Error(err.message || err.error || "โหลดรายการเอกสารไม่สำเร็จ");
      }
      const data = (await response.json().catch(() => null)) as StudentDocument[] | null;
      if (!Array.isArray(data)) throw new Error("โหลดรายการเอกสารไม่สำเร็จ");
      setStudentDocuments((prev) => {
        const prevUrls = new Map(prev.map((item) => [item.id, item.viewUrl]));
        return data.map((item) => ({ ...item, viewUrl: prevUrls.get(item.id) }));
      });
      const preferredKey = options?.preferredFileName?.trim().toLowerCase();
      const preferredDoc = preferredKey
        ? data.find((d) => d.fileName.trim().toLowerCase() === preferredKey)
        : undefined;
      setActiveDocumentId((prev) => (
        preferredDoc?.id ?? (prev && data.some((d) => d.id === prev) ? prev : data[0]?.id ?? null)
      ));
    } catch (cause) {
      if (seq === docReqSeqRef.current) {
        setDocumentError(apiErrorMessage(cause, "เปิดเอกสารไม่ได้", API_URL));
      }
    } finally {
      if (roomIdAtRequest && seq === docReqSeqRef.current) {
        setDocumentsLoadedForRoomId(roomIdAtRequest);
      }
    }
  };

  const openReferencedDocument = (fileName: string, page?: number) => {
    const normalized = fileName.trim().toLowerCase();
    const matched = studentDocuments.find((doc) => doc.fileName.trim().toLowerCase() === normalized);
    if (matched) {
      setActiveDocumentId(matched.id);
    }
    setActiveDocumentPage(typeof page === "number" && page > 0 ? page : null);
    void requestDocuments({ preferredFileName: fileName });
  };

  const loadDocumentPreview = useCallback(async (document: StudentDocument) => {
    if (!classroomId || document.viewUrl || fetchingDocIdsRef.current.has(document.id)) return;
    fetchingDocIdsRef.current.add(document.id);
    setLoadingDocumentId(document.id);
    setDocumentError("");
    try {
      // แจ้งประวัติการเปิดดูแบบไม่บล็อกการแสดงผล เพื่อให้นักเรียนเห็นไฟล์ทันที
      void authFetch(`${API_URL}/student/materials/${document.id}/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentName: studentProfile.name, gradeLevel: studentProfile.gradeLevel, classroomId }),
      }).catch(() => undefined);

      const pdfRes = await authFetch(`${API_URL}/student/materials/${document.id}/view`);
      if (!pdfRes.ok) throw new Error("โหลดไฟล์ PDF ไม่สำเร็จ");
      const rawBlob = await pdfRes.blob();
      const pdfBlob = rawBlob.type === "application/pdf"
        ? rawBlob
        : new Blob([rawBlob], { type: "application/pdf" });
      const blobUrl = URL.createObjectURL(pdfBlob);
      docBlobUrlsRef.current.push(blobUrl);
      setStudentDocuments((current) => current.map((item) => item.id === document.id ? { ...item, viewUrl: blobUrl } : item));
    } catch (cause) {
      setDocumentError(apiErrorMessage(cause, "เปิดเอกสารไม่ได้", API_URL));
    } finally {
      fetchingDocIdsRef.current.delete(document.id);
      setLoadingDocumentId((cur) => (cur === document.id ? null : cur));
    }
  }, [classroomId, studentProfile.gradeLevel, studentProfile.name]);

  useEffect(() => {
    if (!isDocumentOpen || !activeDocumentId) return;
    const target = studentDocuments.find((doc) => doc.id === activeDocumentId);
    if (target && !target.viewUrl && !fetchingDocIdsRef.current.has(target.id)) {
      void loadDocumentPreview(target);
    }
  }, [isDocumentOpen, activeDocumentId, studentDocuments, loadDocumentPreview]);

  const attachStudentChatImage = async (file: File) => {
    if (!isAllowedChatImageFile(file)) {
      setTeacherChatError("กรุณาเลือกไฟล์รูปภาพ (JPG, PNG หรือ WebP)");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setTeacherChatError("ไฟล์รูปภาพขนาดไม่เกิน 10 MB");
      return;
    }
    setTeacherChatError("");
    const prepared = await optimizeChatImageFile(file);
    setStudentChatAttachment({ file: prepared.file, kind: "IMAGE", previewUrl: prepared.previewUrl });
    setIsStudentAttachMenuOpen(false);
  };

  const handleSelectStudentChatPhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    void attachStudentChatImage(file);
  };

  const handleSelectStudentChatDoc = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!isAllowedChatDocFile(file)) {
      setTeacherChatError("รองรับไฟล์เอกสาร PDF, Word, Excel, PowerPoint, TXT หรือ CSV เท่านั้น");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setTeacherChatError("ไฟล์เอกสารขนาดไม่เกิน 20 MB");
      return;
    }
    setTeacherChatError("");
    setStudentChatAttachment({ file, kind: "DOCUMENT" });
    setIsStudentAttachMenuOpen(false);
  };

  const handleStudentChatPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const items = Array.from(event.clipboardData?.items || []);
    const imageItem = items.find((item) => item.type.startsWith("image/"));
    if (!imageItem) return;
    const file = imageItem.getAsFile();
    if (!file) return;
    event.preventDefault();
    void attachStudentChatImage(file);
  };

  const handleStudentChatDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsTeacherChatDragOver(false);
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    if (isAllowedChatImageFile(file)) {
      void attachStudentChatImage(file);
    } else if (isAllowedChatDocFile(file)) {
      if (file.size <= 20 * 1024 * 1024) {
        setTeacherChatError("");
        setStudentChatAttachment({ file, kind: "DOCUMENT" });
      } else {
        setTeacherChatError("ไฟล์เอกสารขนาดไม่เกิน 20 MB");
      }
    } else {
      setTeacherChatError("รองรับเฉพาะรูปภาพ (JPG, PNG, WebP) หรือเอกสาร (PDF, Office, TXT, CSV)");
    }
  };

  const sendTeacherMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const message = teacherInput.trim();
    if ((!message && !studentChatAttachment) || isSendingTeacherMessage) return;
    setIsSendingTeacherMessage(true);
    setTeacherChatError("");
    try {
      let response: Response;
      if (studentChatAttachment) {
        const formData = new FormData();
        formData.append("studentName", studentProfile.name);
        formData.append("gradeLevel", studentProfile.gradeLevel || "");
        if (classroomId) formData.append("classroomId", String(classroomId));
        formData.append("message", message);
        formData.append("file", studentChatAttachment.file);
        response = await authFetch(`${API_URL}/student/teacher-chat/attachment`, {
          method: "POST",
          body: formData,
        });
      } else {
        response = await authFetch(`${API_URL}/student/teacher-chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ studentName: studentProfile.name, gradeLevel: studentProfile.gradeLevel, message, classroomId }),
        });
      }
      const data = await readJsonSafe<TeacherMessage & { message?: string; error?: string }>(response);
      if (!response.ok || !data.id) throw new Error(data.message || data.error || "ส่งข้อความไม่สำเร็จ");
      const savedMsg = data as TeacherMessage;
      setTeacherMessages((current) => (current.some((m) => m.id === savedMsg.id) ? current : [...current, savedMsg]));
      setTeacherInput("");
      setStudentChatAttachment(null);
    } catch (cause) {
      setTeacherChatError(apiErrorMessage(cause, "เชื่อมต่อครูไม่ได้", API_URL));
    } finally {
      setIsSendingTeacherMessage(false);
    }
  };

  const openTeacherChatAttachment = async (messageId: number, downloadName?: string) => {
    setTeacherChatError("");
    try {
      const response = await authFetch(`${API_URL}/teacher-chat/attachments/${messageId}`);
      if (!response.ok) throw new Error("เปิดไฟล์แนบไม่สำเร็จ");
      const blob = await response.blob();
      openBlobSafely(blob, downloadName || "attachment");
    } catch (cause) {
      setTeacherChatError(apiErrorMessage(cause, "เปิดไฟล์แนบไม่ได้", API_URL));
    }
  };

  const openTeacherChatLightbox = async (message: TeacherMessage) => {
    if (message.attachmentPreviewUrl) {
      setTeacherChatLightbox({
        src: message.attachmentPreviewUrl,
        name: message.attachmentName || "รูปภาพในแชต",
        messageId: message.id,
      });
      return;
    }
    try {
      const response = await authFetch(`${API_URL}/teacher-chat/attachments/${message.id}`);
      if (!response.ok) throw new Error("โหลดรูปภาพไม่สำเร็จ");
      const blob = await response.blob();
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          setTeacherChatLightbox({
            src: reader.result,
            name: message.attachmentName || "รูปภาพในแชต",
            messageId: message.id,
          });
        }
      };
      reader.readAsDataURL(blob);
    } catch (cause) {
      setTeacherChatError(apiErrorMessage(cause, "เปิดรูปภาพไม่ได้", API_URL));
    }
  };

  const unsendStudentChatMessage = async (message: TeacherMessage) => {
    setStudentMsgActionMenu(null);
    const ok = await feedback.confirm({
      title: "ยกเลิกส่งข้อความนี้?",
      description: `ข้อความหรือไฟล์แนบนี้จะถูกยกเลิกส่งสำหรับทั้งคุณและ ${teacherDisplay}`,
      confirmLabel: "ยกเลิกส่ง",
      tone: "danger",
    });
    if (!ok) return;
    try {
      const res = await authFetch(`${API_URL}/teacher-chat/messages/${message.id}/unsend`, {
        method: "POST",
      });
      const data = await readJsonSafe<TeacherMessage & { error?: string; message?: string }>(res);
      if (!res.ok) throw new Error(data.error || data.message || "ยกเลิกส่งข้อความไม่สำเร็จ");
      setTeacherMessages((cur) => cur.map((item) => (item.id === message.id ? (data as TeacherMessage) : item)));
      feedback.success("ยกเลิกส่งข้อความเรียบร้อยแล้ว");
    } catch (cause) {
      setTeacherChatError(apiErrorMessage(cause, "ยกเลิกส่งข้อความไม่ได้", API_URL));
    }
  };

  const deleteStudentChatMessageForMe = async (message: TeacherMessage) => {
    setStudentMsgActionMenu(null);
    const ok = await feedback.confirm({
      title: "ลบข้อความสำหรับฉัน?",
      description: `ข้อความนี้จะถูกลบออกจากหน้าจอของคุณเท่านั้น (${teacherDisplay} จะยังคงเห็นตามเดิม)`,
      confirmLabel: "ลบสำหรับฉัน",
      tone: "danger",
    });
    if (!ok) return;
    try {
      const res = await authFetch(`${API_URL}/teacher-chat/messages/${message.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        throw new Error(data.error || data.message || "ลบข้อความไม่สำเร็จ");
      }
      setTeacherMessages((cur) => cur.filter((item) => item.id !== message.id));
      feedback.success("ลบข้อความออกจากหน้าแชตของคุณแล้ว");
    } catch (cause) {
      setTeacherChatError(apiErrorMessage(cause, "ลบข้อความไม่ได้", API_URL));
    }
  };

  const processPendingChatImageFile = (file: File) => {
    if (!isAllowedChatImageFile(file)) {
      setError("กรุณาเลือกไฟล์รูปภาพ (JPG, PNG หรือ WebP)");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError("ไฟล์รูปภาพขนาดไม่เกิน 15 MB");
      return;
    }
    setError("");
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === "string" ? reader.result : "";
      if (!rawDataUrl) return;
      const img = new window.Image();
      img.onload = () => {
        const maxDim = 1280;
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          const scale = maxDim / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          setPendingImage(canvas.toDataURL("image/jpeg", 0.82));
        } else {
          setPendingImage(rawDataUrl);
        }
      };
      img.onerror = () => setError("ไม่สามารถอ่านไฟล์รูปภาพนี้ได้");
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleSelectPhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    processPendingChatImageFile(file);
  };

  const stopStreaming = () => {
    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    setIsLoading(false);
  };

  useEffect(() => {
    const syncPreferenceState = () => {
      setSoundOn(isSoundEnabled());
      if (!hasPreferenceStorageConsent()) {
        setBestCombo(0);
        setDefeatedBossCount(0);
        setSavedChatSessions([]);
        setViewingArchiveId(null);
        return;
      }
      if (authUserId) {
        let nextBest = 0;
        let nextWins = 0;
        try {
          const raw = window.localStorage.getItem(`learnzy-gamify-v1:${authUserId}`);
          if (raw) {
            const parsed = JSON.parse(raw) as { bestCombo?: number; defeatedBossCount?: number };
            nextBest = typeof parsed.bestCombo === "number" ? parsed.bestCombo : 0;
            nextWins = typeof parsed.defeatedBossCount === "number" ? parsed.defeatedBossCount : 0;
          }
        } catch {
          // ignore storage errors
        }
        setBestCombo(nextBest);
        setDefeatedBossCount(nextWins);
      }
    };
    void Promise.resolve().then(syncPreferenceState);
    window.addEventListener(COOKIE_CONSENT_CHANGE_EVENT, syncPreferenceState);
    window.addEventListener("storage", syncPreferenceState);
    return () => {
      window.removeEventListener(COOKIE_CONSENT_CHANGE_EVENT, syncPreferenceState);
      window.removeEventListener("storage", syncPreferenceState);
    };
  }, [authUserId]);

  const toggleSoundFx = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) playCorrectChime();
  };

  const toggleStoryMode = () => {
    const next = learningMode === "STORY" ? "NORMAL" : "STORY";
    setLearningMode(next);
    if (next === "STORY") {
      playCorrectChime();
      feedback.success("เปิดโหมดภารกิจเรื่องเล่าแล้ว! พี่ LZ จะพาเรียนผ่านภารกิจสนุก ๆ", "โหมดภารกิจ");
    } else {
      feedback.info("สลับกลับเป็นโหมดติวปกติแล้ว");
    }
  };

  const toggleBonusMode = () => {
    if (learningMode === "BONUS") {
      setLearningMode("NORMAL");
      feedback.info("สลับกลับเป็นโหมดติวปกติแล้ว");
      return;
    }
    if (quotaStatus?.bonusLockedByReserve) {
      feedback.warning(
        "โควตา AI ถึง 85% แล้ว ระบบสงวนโควตา 15% สุดท้ายสำหรับงานหลักก่อนโจทย์ Bonus (ขอโควตาเสริมจากครูได้)",
        "สงวนโควตางานหลัก",
      );
      return;
    }
    if (!goalItem?.dreamCareer?.trim()) {
      setShowPersonaModal(true);
      return;
    }
    setLearningMode("BONUS");
    playCorrectChime();
    feedback.success(
      `เปิดโหมดโจทย์ Bonus สายอาชีพ (${goalItem.dreamCareer}) แล้ว!`,
      "โจทย์ Bonus สายอาชีพ",
    );
  };

  const startBossBattle = () => {
    if (isLoading) return;
    setBossBattle({ active: true, hp: 3, maxHp: 3, round: 1, hitShake: false });
    playBossHitSound();
    feedback.info("เริ่มท้าดวลบอสประจำบท 3 ข้อ! ตอบถูกทีละข้อเพื่อลดพลังบอส", "ท้าดวลบอส");
    void sendMessage(
      `เริ่มท้าดวลบอสประจำบทวิชา${config.subjectName} ข้อที่ 1/3 เลยครับ ขอโจทย์ท้าทาย 1 ข้อจากบทเรียนนี้`,
      { modeOverride: "BOSS", bossRoundOverride: 1, includePendingImage: false },
    );
  };

  const sendMessage = async (
    text: string,
    options?: {
      modeOverride?: "NORMAL" | "STORY" | "BOSS" | "BONUS";
      bossRoundOverride?: number;
      suppressSound?: boolean;
      includePendingImage?: boolean;
      imageOverride?: string | null;
      removeMessageId?: string;
      quickQuizAnswer?: boolean;
    },
  ) => {
    const attachedImage = options?.imageOverride !== undefined
      ? options.imageOverride
      : (options?.includePendingImage === false ? null : pendingImage);
    const content = text.trim() || (attachedImage ? "ช่วยดูโจทย์ในรูปภาพนี้และชวนคิดทีละขั้นตอนหน่อยครับ" : "");
    if ((!content && !attachedImage) || isLoading || requestControllerRef.current) return;
    if (!authUser) {
      setError("กรุณาเข้าสู่ระบบก่อนเริ่มสนทนากับผู้ช่วยสอน");
      return;
    }
    if (!classroomId || !classrooms.some((room) => room.id === classroomId)) {
      setError("กรุณารอครูเพิ่มเข้าห้องเรียนและเลือกห้องเรียนก่อนเริ่มสนทนา");
      return;
    }
    const resumedArchive = viewingArchiveId
      ? savedChatSessions.find((s) => s.id === viewingArchiveId) || null
      : null;
    const sourceMessages = resumedArchive
      ? [welcomeMessage, ...resumedArchive.messages]
      : messages;
    if (resumedArchive) {
      persistArchives(savedChatSessions.filter((s) => s.id !== resumedArchive.id));
      setViewingArchiveId(null);
    }
    const baseMessages = (() => {
      if (!options?.removeMessageId) return sourceMessages;
      const errIdx = sourceMessages.findIndex((item) => item.id === options.removeMessageId);
      if (errIdx < 0) return sourceMessages;
      const prevIsSameUser = errIdx > 0 && sourceMessages[errIdx - 1].role === "user" && sourceMessages[errIdx - 1].content.trim() === content;
      return sourceMessages.filter((_, idx) => idx !== errIdx && !(prevIsSameUser && idx === errIdx - 1));
    })();
    const previousTopic = getCurrentTopic(baseMessages);
    const previousLearningTopic = previousTopic.turnCount > 0 ? previousTopic : null;
    const messageTopic = identifyTopic(content, previousLearningTopic);
    const progressTopic = messageTopic || previousLearningTopic;
    const progressBeforeMessage = progressTopic ? topicProgress[progressTopic.key] ?? 0 : 0;
    const askedToSeeDocuments = /(ขอดู|อยากดู|เปิดดู|ขอเปิด).*(เอกสาร|ไฟล์|สไลด์|pdf|ชีท|ใบงาน)|(เอกสาร|ไฟล์|สไลด์|pdf|ชีท|ใบงาน).*(ขอดู|อยากดู|เปิดดู|ขอเปิด)/i.test(content);
    const pastedThisTurn = messageWasPastedRef.current;
    const pastedCharsThisTurn = pastedCharsThisTurnRef.current;
    const turnEdits = turnEditCountRef.current;
    const turnTabSwitchCount = turnTabSwitchCountRef.current;
    const turnAwaySeconds = turnAwaySecondsRef.current;
    const turnDurationSeconds = turnStartMillisRef.current > 0
      ? Math.max(1, Math.round((nowMillis() - turnStartMillisRef.current) / 1000))
      : 0;
    messageWasPastedRef.current = false;
    pastedCharsThisTurnRef.current = 0;
    turnEditCountRef.current = 0;
    turnStartMillisRef.current = 0;
    turnTabSwitchCountRef.current = 0;
    turnAwaySecondsRef.current = 0;

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content,
      hasImage: Boolean(attachedImage),
      imagePreview: attachedImage || undefined,
    };
    const streamingAssistantId = crypto.randomUUID();
    const nextMessages: ChatMessage[] = [...baseMessages, userMsg];
    setMessages([...nextMessages, { id: streamingAssistantId, role: "assistant", content: "" }]);
    setInput("");
    setIsAskHelperOpen(false);
    if (attachedImage && options?.imageOverride === undefined) setPendingImage(null);
    setRiskBanner("");
    setGoalBanner("");
    if (askedToSeeDocuments) void requestDocuments();
    recordActivity((cur) => ({ answerCount: cur.answerCount + 1 }));
    setError("");
    setIsLoading(true);
    const controller = new AbortController();
    requestControllerRef.current = controller;

    const effectiveLearningMode: "NORMAL" | "STORY" | "BOSS" | "BONUS" = options?.modeOverride
      ?? (bossBattle.active ? "BOSS" : learningMode);
    const effectiveBossRound = options?.bossRoundOverride ?? (bossBattle.active ? bossBattle.round : 0);

    const applyServerMeta = (data: Record<string, unknown>) => {
      if (controller.signal.aborted) return;
      const replyText = String(data.reply || "");
      let quickQuiz: QuickQuizData | undefined;
      if (data.quickQuiz && typeof data.quickQuiz === "object") {
        const qObj = data.quickQuiz as { question?: unknown; options?: unknown; correctIndex?: unknown };
        if (
          typeof qObj.question === "string"
          && Array.isArray(qObj.options)
          && qObj.options.length >= 2
          && typeof qObj.correctIndex === "number"
        ) {
          quickQuiz = {
            question: qObj.question,
            options: qObj.options.map((o) => String(o)),
            correctIndex: qObj.correctIndex,
          };
        }
      }
      const rawSuggested = Array.isArray(data.suggestedActions)
        ? (data.suggestedActions as unknown[])
            .filter((item): item is SuggestedActionId =>
              typeof item === "string" && VALID_SUGGESTED_ACTIONS.has(item as SuggestedActionId))
        : undefined;
      const rawSuggestedQuestions = Array.isArray(data.suggestedQuestions)
        ? Array.from(
            new Set(
              (data.suggestedQuestions as unknown[])
                .filter((item): item is string => typeof item === "string")
                .map((q) => q.replace(/\s+/g, " ").trim())
                .filter((q) => q.length >= 2 && q.length <= 80),
            ),
          ).slice(0, 3)
        : undefined;
      const rawReferencedSources = Array.isArray(data.referencedSources)
        ? (data.referencedSources as unknown[]).reduce<Array<{ fileName: string; pages?: number[] }>>((acc, item) => {
            if (!item || typeof item !== "object") return acc;
            const src = item as { fileName?: unknown; pages?: unknown };
            if (typeof src.fileName !== "string" || !src.fileName.trim()) return acc;
            const pages = Array.isArray(src.pages)
              ? src.pages.filter((p): p is number => typeof p === "number" && Number.isFinite(p) && p > 0)
              : undefined;
            acc.push({
              fileName: src.fileName.trim(),
              ...(pages && pages.length > 0 ? { pages } : {}),
            });
            return acc;
          }, [])
        : undefined;
      const meta: ChatMessageMeta = {
        routingTier: typeof data.routingTier === "string" ? data.routingTier : undefined,
        contextCached: Boolean(data.contextCached),
        faqCached: Boolean(data.faqCached),
        riskWarning: typeof data.riskWarning === "string" ? data.riskWarning : "",
        questionPivoted: Boolean(data.questionPivoted),
        riskScore: typeof data.riskScore === "number" ? data.riskScore : 0,
        quickQuiz,
        suggestedActions: rawSuggested,
        suggestedQuestions: rawSuggestedQuestions && rawSuggestedQuestions.length > 0 ? rawSuggestedQuestions : undefined,
        referencedSources: rawReferencedSources && rawReferencedSources.length > 0 ? rawReferencedSources : undefined,
      };
      const safeReplyText = replyText ? sanitizeStreamingChunkText(replyText, studentProfile.name) : "";
      setMessages((current) => current.map((msg) => (
        msg.id === streamingAssistantId
          ? { ...msg, content: safeReplyText || msg.content, meta }
          : msg
      )));

      if (meta.questionPivoted && meta.riskWarning) {
        setRiskBanner(meta.riskWarning);
      }

      if (data.quotaStatus && typeof data.quotaStatus === "object") {
        setQuotaStatus(data.quotaStatus as QuotaStatusData);
      }
      if (Boolean(data.reviewModeTriggered)) {
        if (learningMode === "BONUS") setLearningMode("NORMAL");
        feedback.info(
          "โควตา AI ประจำวันครบ 100% แล้ว — ระบบแสดงสรุปหัวข้อจากสไลด์ครูให้ทบทวน (ยังส่งงานที่ได้รับมอบหมายได้ตามปกติ)",
          "โหมดทบทวนสไลด์",
        );
      }

      if (typeof data.detectedTopicKey === "string" && data.detectedTopicKey.trim()) {
        const key = data.detectedTopicKey.trim();
        const label = typeof data.detectedTopic === "string" && data.detectedTopic.trim()
          ? data.detectedTopic.trim()
          : (TOPIC_LABELS[key] || (key.startsWith("lesson-") ? key.slice(7).replace(/-/g, " ") : config.subjectName));
        setServerActiveTopic({ key, label });
      }

      const selfSolved = Boolean(data.selfSolved);
      const masteryDelta = typeof data.masteryDelta === "number" ? data.masteryDelta : 0;
      const answeredRight = !meta.questionPivoted && (selfSolved || masteryDelta > 0);
      const answeredWrong = masteryDelta < 0;

      // อัปเดตคอมโบตอบถูกติดกัน + เสียงเอฟเฟกต์ (อ่านจาก ref เพื่อเลี่ยง stale closure หลัง await)
      const expectedStreak = answeredRight ? comboStreakRef.current + 1 : 0;
      if (answeredRight) {
        comboStreakRef.current = expectedStreak;
        setComboStreak(expectedStreak);
        const prevBest = bestComboRef.current;
        const nextBest = Math.max(prevBest, expectedStreak);
        bestComboRef.current = nextBest;
        setBestCombo(nextBest);
        if (nextBest > prevBest && authUserId && hasPreferenceStorageConsent()) {
          try {
            window.localStorage.setItem(
              `learnzy-gamify-v1:${authUserId}`,
              JSON.stringify({ bestCombo: nextBest, defeatedBossCount: defeatedBossCountRef.current }),
            );
          } catch { /* ignore */ }
        }
        if (expectedStreak >= 2) {
          if (!options?.suppressSound) playComboChime(expectedStreak);
          feedback.success(`🔥 ${expectedStreak}x Combo! ตอบถูกติดกัน ${expectedStreak} ข้อ รับโบนัส XP เพิ่ม!`, "ไฟคอมโบ");
        } else if (!options?.suppressSound) {
          playCorrectChime();
        }
      } else if (answeredWrong || meta.questionPivoted) {
        comboStreakRef.current = 0;
        setComboStreak(0);
        if (!options?.suppressSound && answeredWrong) playWrongTone();
      }

      // อัปเดตพลังชีวิตบอสเมื่ออยู่ในโหมดดวลบอส (อ่านจาก bossBattleRef ก่อน setState กัน React batching กลืนเอฟเฟกต์)
      if (effectiveLearningMode === "BOSS" && answeredRight) {
        const curBoss = bossBattleRef.current;
        const willDefeat = curBoss.active && curBoss.hp <= 1;
        const willHit = curBoss.active && curBoss.hp > 1;
        setBossBattle((cur) => {
          if (!cur.active) return cur;
          const nextHp = Math.max(0, cur.hp - 1);
          if (nextHp === 0) {
            return { active: false, hp: 0, maxHp: cur.maxHp, round: 3, hitShake: false };
          }
          return {
            active: true,
            hp: nextHp,
            maxHp: cur.maxHp,
            round: Math.min(3, cur.round + 1),
            hitShake: true,
          };
        });
        if (willDefeat) {
          const nextWins = defeatedBossCountRef.current + 1;
          defeatedBossCountRef.current = nextWins;
          setDefeatedBossCount(nextWins);
          if (authUserId && hasPreferenceStorageConsent()) {
            try {
              window.localStorage.setItem(
                `learnzy-gamify-v1:${authUserId}`,
                JSON.stringify({ bestCombo: Math.max(bestComboRef.current, expectedStreak), defeatedBossCount: nextWins }),
              );
            } catch { /* ignore */ }
          }
          playVictoryFanfare();
          triggerStudyCelebration("big");
          feedback.success("🏆 ปราบบอสประจำบทสำเร็จครบ 3 ข้อ! ปลดล็อกเหรียญตราผู้ปราบบอสแล้ว", "ชัยชนะดวลบอส!");
        } else if (willHit) {
          playBossHitSound();
          window.setTimeout(() => {
            setBossBattle((cur) => (cur.active ? { ...cur, hitShake: false } : cur));
          }, 420);
        }
      }

      let reachedMastery = false;
      if (data.serverProgressByTopic && typeof data.serverProgressByTopic === "object") {
        const nextMap = data.serverProgressByTopic as TopicProgressMap;
        const prevMap = topicProgressRef.current;
        const newlyMasteredEntries = Object.entries(nextMap).filter(([k, v]) => v === 100 && (prevMap[k] ?? 0) < 100);
        const preferredTopicKey =
          (typeof data.detectedTopicKey === "string" && data.detectedTopicKey.trim()) || serverActiveTopic?.key;
        const newlyMasteredEntry =
          (preferredTopicKey && preferredTopicKey !== GENERAL_TOPIC.key && !preferredTopicKey.startsWith("subject-")
            ? newlyMasteredEntries.find(([k]) => k === preferredTopicKey)
            : undefined)
          || newlyMasteredEntries.find(([k]) => k !== GENERAL_TOPIC.key && !k.startsWith("subject-"))
          || (preferredTopicKey ? newlyMasteredEntries.find(([k]) => k === preferredTopicKey) : undefined)
          || newlyMasteredEntries[0];
        reachedMastery = Boolean(newlyMasteredEntry);
        topicProgressRef.current = nextMap;
        setTopicProgress(nextMap);
        if (newlyMasteredEntry) {
          const masteredKey = newlyMasteredEntry[0];
          const masteredLabel = TOPIC_LABELS[masteredKey]
            || (masteredKey === GENERAL_TOPIC.key || masteredKey === "general-subject"
              ? config.subjectName
              : masteredKey.startsWith("lesson-")
                ? masteredKey.slice(7).replace(/-/g, " ")
                : masteredKey);
          setNewlyMasteredTopicLabel(masteredLabel);
          setIsMasteryCelebrationOpen(true);
          playVictoryFanfare();
          triggerStudyCelebration("big");
          feedback.success(
            `🏅 ได้รับเหรียญบทเรียน "${masteredLabel}" (100%) ประดับหน้าโปรไฟล์แล้ว!`,
            "รับเหรียญรางวัลประจำบทเรียน!",
          );
        }
      }

      if (data.goalAward && typeof data.goalAward === "object") {
        const award = data.goalAward as {
          xp?: number;
          stage?: number;
          evolved?: boolean;
          notice?: string;
          bonusSolvedCount?: number;
        };
        setGoalItem((prev) =>
          prev
            ? {
                ...prev,
                ...(typeof award.xp === "number" ? { xp: award.xp } : {}),
                ...(typeof award.stage === "number" ? { stage: award.stage } : {}),
                ...(typeof award.evolved === "boolean" ? { evolved: award.evolved } : {}),
                ...(typeof award.notice === "string" ? { notice: award.notice } : {}),
                ...(typeof award.bonusSolvedCount === "number" ? { bonusSolvedCount: award.bonusSolvedCount } : {}),
              }
            : prev,
        );
        if (award.notice) setGoalBanner(award.notice);
        if (award.evolved) playVictoryFanfare();
        if (!reachedMastery) {
          triggerStudyCelebration(award.evolved ? "big" : "small");
        }
        void authFetch(`${API_URL}/student/goal-item?studentName=${encodeURIComponent(studentProfile.name)}${classroomId ? `&classroomId=${classroomId}` : ""}`)
          .then(async (res) => { if (res.ok) setGoalItem((await res.json()) as GoalItemData); })
          .catch(() => undefined);
      } else if ((pastedThisTurn && !Boolean(data.matchedTeacherMaterial)) || meta.questionPivoted) {
        setGoalBanner("รอบนี้ไม่เพิ่มพลังไอเทมเพราะพบสัญญาณลัดขั้นตอนหรือการวางคำตอบ ลองอธิบายด้วยตนเองเพื่อประกอบร่างต่อนะ");
      }
    };

    const chatRequestBody = JSON.stringify({
      messages: makeContext(nextMessages),
      classroomId,
      studentInterests: (studentProfile.interests || authUser?.interests || "").trim(),
      studentName: studentProfile.name,
      studentGradeLevel: studentProfile.gradeLevel,
      understandingProgress: progressBeforeMessage,
      pastedThisTurn,
      pastedCharsThisTurn,
      turnEditCount: turnEdits,
      turnDurationSeconds,
      turnTabSwitchCount,
      turnAwaySeconds,
      cumulativePasteCount: activityRef.current.pasteCount,
      cumulativeEditCount: activityRef.current.editCount,
      imageBase64: attachedImage,
      learningMode: effectiveLearningMode,
      bonusDirection: effectiveLearningMode === "BONUS" ? bonusDirection : undefined,
      bossRound: effectiveBossRound,
      comboStreak,
      quickQuizAnswer: Boolean(options?.quickQuizAnswer),
    });

    let syncFallbackError = "";
    const trySyncFallback = async (): Promise<boolean> => {
      try {
        const fallbackRes = await authFetch(`${API_URL}/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: chatRequestBody,
          signal: controller.signal,
        });
        if (!fallbackRes.ok) {
          if (fallbackRes.status === 429) {
            const errData = (await fallbackRes.json().catch(() => ({}))) as { message?: string; error?: string };
            syncFallbackError = errData.message || errData.error || "";
            if (effectiveLearningMode === "BONUS") setLearningMode("NORMAL");
            void refreshRoomAssignmentsAndQuota(classroomId);
          }
          return false;
        }
        const parsed = await readJsonSafe<Record<string, unknown>>(fallbackRes);
        if (typeof parsed.reply !== "string" || !parsed.reply.trim()) return false;
        applyServerMeta(parsed);
        return true;
      } catch {
        return false;
      }
    };

    try {
      const response = await authFetch(`${API_URL}/chat/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream, application/json" },
        body: chatRequestBody,
        signal: controller.signal,
      });

      if (response.status === 401) {
        clearAuthSession();
        setAuthUser(null);
        throw new Error("เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง");
      }
      if (!response.ok) {
        if ((response.status === 502 || response.status === 503 || response.status === 504) && !controller.signal.aborted) {
          if (await trySyncFallback()) return;
        }
        const errData = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
        const rawErr = errData.message || errData.error || "";
        if (response.status === 429) {
          if (effectiveLearningMode === "BONUS") setLearningMode("NORMAL");
          void refreshRoomAssignmentsAndQuota(classroomId);
          throw new Error(rawErr || "โควตา AI ประจำวันถึง 85% แล้ว ระบบสงวนโควตา 15% สุดท้ายสำหรับงานหลักก่อนโจทย์ Bonus");
        }
        const friendlyErr = !rawErr || rawErr === "No message available"
          ? "ผู้ช่วยสอนใช้เวลาตอบนานกว่าปกติ กรุณากดลองส่งอีกครั้ง"
          : rawErr;
        throw new Error(friendlyErr);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error("เบราว์เซอร์ไม่รองรับการสตรีมข้อมูล");
      const decoder = new TextDecoder("utf-8");
      let buffer = "";
      let currentEvent = "message";
      let receivedAnyReply = false;
      let rawStreamContent = "";
      let streamErrorMessage = "";

      const processSseLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line) {
          currentEvent = "message";
          return;
        }
        if (line.startsWith("event:")) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") return;
          try {
            const parsed = JSON.parse(payload) as Record<string, unknown>;
            if (currentEvent === "chunk" && typeof parsed.text === "string") {
              const delta = parsed.text;
              if (delta) {
                receivedAnyReply = true;
                rawStreamContent += delta;
                const displayContent = sanitizeStreamingChunkText(rawStreamContent, studentProfile.name);
                setMessages((current) => current.map((msg) => (
                  msg.id === streamingAssistantId ? { ...msg, content: displayContent } : msg
                )));
              }
            } else if (currentEvent === "meta") {
              if (typeof parsed.reply === "string" && parsed.reply.trim()) {
                receivedAnyReply = true;
              }
              applyServerMeta(parsed);
            } else if (currentEvent === "error" && typeof parsed.message === "string") {
              streamErrorMessage = parsed.message;
              setError(parsed.message);
            }
          } catch {
            // ignore non-JSON SSE lines
          }
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          if (buffer) {
            for (const rawLine of buffer.split("\n")) {
              processSseLine(rawLine);
            }
            buffer = "";
          }
          break;
        }
        if (controller.signal.aborted) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const rawLine of lines) {
          processSseLine(rawLine);
        }
      }

      if (!controller.signal.aborted && !receivedAnyReply) {
        if (await trySyncFallback()) return;
        const resolvedErr = syncFallbackError || streamErrorMessage;
        const fallbackErr = !resolvedErr || resolvedErr === "No message available"
          ? "พี่ LZ ไม่สามารถสร้างคำตอบได้ในขณะนี้ กรุณากดลองส่งอีกครั้ง"
          : resolvedErr;
        setError(fallbackErr);
        setMessages((current) => current.map((msg) => (
          msg.id === streamingAssistantId
            ? { ...msg, content: fallbackErr, isError: true, retryText: content, retryImage: attachedImage ?? null }
            : msg
        )));
      }
    } catch (cause: unknown) {
      if (!controller.signal.aborted) {
        const errMsg = apiErrorMessage(cause, "เชื่อมต่อผู้ช่วยสอนไม่ได้", API_URL);
        setMessages((current) => current.map((msg) => (
          msg.id === streamingAssistantId && !msg.content
            ? { ...msg, content: errMsg, isError: true, retryText: content, retryImage: attachedImage ?? null }
            : msg
        )));
        setError(errMsg);
      }
    } finally {
      if (requestControllerRef.current === controller) {
        requestControllerRef.current = null;
        setIsLoading(false);
      }
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendMessage(input);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Backspace" || event.key === "Delete") {
      recordActivity((cur) => ({ deleteCount: cur.deleteCount + 1 }), false);
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage(input);
    }
  };

  const archiveStorageKey = authUser && classroomId
    ? `${CHAT_ARCHIVES_KEY}:${authUser.id}:${classroomId}`
    : null;

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      if (!archiveStorageKey) {
        setSavedChatSessions([]);
        setViewingArchiveId(null);
        return;
      }
      try {
        const raw = window.localStorage.getItem(archiveStorageKey);
        const parsed = raw ? (JSON.parse(raw) as SavedChatSession[]) : [];
        setSavedChatSessions(Array.isArray(parsed) ? parsed : []);
      } catch {
        setSavedChatSessions([]);
      }
      setViewingArchiveId(null);
    });
    return () => { cancelled = true; };
  }, [archiveStorageKey]);

  const persistArchives = (nextSessions: SavedChatSession[]) => {
    setSavedChatSessions(nextSessions);
    if (!archiveStorageKey || !hasPreferenceStorageConsent()) return;
    try {
      window.localStorage.setItem(archiveStorageKey, JSON.stringify(nextSessions));
    } catch {
      // ignore storage quota errors
    }
  };

  const formatStudyNotesText = (sessionMessages: ChatMessage[], title?: string) => {
    const cleanTurns = sessionMessages.filter((m) => m.id !== "welcome" && !m.isError && m.content.trim());
    const dateText = new Date().toLocaleString("th-TH", {
      dateStyle: "medium",
      timeStyle: "short",
    });
    const headerLines = [
      `=== โน้ตสรุปการเรียน Learnzy ===`,
      `วิชา: ${config.subjectName}${config.gradeLevel ? ` (${config.gradeLevel}${config.roomName ? ` ${config.roomName}` : ""})` : ""}`,
      `นักเรียน: ${studentProfile.name} | ผู้สอน: ${(config.teacherName || "ครูประจำวิชา").trim()}`,
      title ? `หัวข้อ: ${title}` : "",
      `บันทึกเมื่อ: ${dateText}`,
      `========================================`,
      "",
    ].filter(Boolean);

    const bodyLines = cleanTurns.map((m) => (
      m.role === "user"
        ? `[${studentProfile.name}]\n${m.content.trim()}\n`
        : `[พี่ LZ ผู้ช่วยสอน AI]\n${decodeHtmlEntities(m.content).trim()}\n`
    ));
    return [...headerLines, ...bodyLines].join("\n");
  };

  const downloadStudyNotes = (sessionMessages: ChatMessage[], title?: string) => {
    const text = formatStudyNotesText(sessionMessages, title);
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeSubject = (config.subjectName || "learnzy").replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 30);
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `learnzy-notes-${safeSubject}-${dateStamp}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    feedback.success("ดาวน์โหลดโน้ตสรุปการเรียน (.txt) เรียบร้อยแล้ว", "บันทึกโน้ตแล้ว");
  };

  const copyStudyNotes = async (sessionMessages: ChatMessage[], title?: string) => {
    try {
      await navigator.clipboard.writeText(formatStudyNotesText(sessionMessages, title));
      feedback.success("คัดลอกโน้ตสรุปแชตลงคลิปบอร์ดแล้ว สามารถนำไปวางอ่านทบทวนได้เลย", "คัดลอกแล้ว");
    } catch {
      feedback.error("คัดลอกข้อความไม่สำเร็จ ลองกดดาวน์โหลดเป็นไฟล์ .txt แทนได้ครับ");
    }
  };

  const openSavedArchive = (session: SavedChatSession) => {
    const activeTurns = messages.filter((m) => m.id !== "welcome");
    // เก็บแชตปัจจุบันเข้าประวัติฝั่งซ้ายเฉพาะเมื่อเริ่มคุยไปแล้วเท่านั้น (ถ้ายังไม่ได้เริ่มแชต ไม่ต้องเก็บ)
    if (!viewingArchiveId && activeTurns.length > 0 && archiveStorageKey) {
      const fp = buildArchiveFingerprint(activeTurns);
      const alreadySaved = savedChatSessions.some(
        (s) => (s.fingerprint || buildArchiveFingerprint(s.messages)) === fp,
      );
      if (!alreadySaved) {
        const archived = createSavedSession(
          activeTurns,
          serverActiveTopic?.label || config.subjectName || "แชตทบทวนบทเรียน",
        );
        persistArchives([archived, ...savedChatSessions].slice(0, MAX_SAVED_ARCHIVES));
      }
      requestControllerRef.current?.abort();
      requestControllerRef.current = null;
      setMessages([welcomeMessage]);
      setInput("");
      setIsLoading(false);
    }
    setViewingArchiveId(session.id);
    setIsSidebarOpen(false);
  };

  const deleteSavedArchive = (sessionId: string) => {
    const removed = savedChatSessions.find((s) => s.id === sessionId);
    if (removed && authUserId && classroomId && hasPreferenceStorageConsent()) {
      const removedMaxDbId = removed.messages.reduce((mMax, msg) => Math.max(mMax, parseDbMessageId(msg.id)), 0);
      if (removedMaxDbId > 0) {
        const roomCursorKey = `${CHAT_ARCHIVE_CURSOR_KEY}:${authUserId}:${classroomId}`;
        try {
          const prevCursor = Number(window.localStorage.getItem(roomCursorKey)) || 0;
          if (removedMaxDbId > prevCursor) {
            window.localStorage.setItem(roomCursorKey, String(removedMaxDbId));
          }
        } catch {
          // ignore storage errors
        }
      }
    }
    const next = savedChatSessions.filter((s) => s.id !== sessionId);
    persistArchives(next);
    if (viewingArchiveId === sessionId) {
      setViewingArchiveId(null);
    }
    feedback.info("ลบประวัติแชตเก่าออกจากรายการแล้ว");
  };

  const openNewChatConfirmation = () => {
    if (viewingArchiveId) {
      setViewingArchiveId(null);
      window.setTimeout(() => chatInputRef.current?.focus(), 60);
      return;
    }
    const nonWelcomeCount = messages.filter((m) => m.id !== "welcome").length;
    if (nonWelcomeCount === 0) return;
    setSaveCurrentBeforeReset(true);
    setResetProgressWithChat(false);
    setIsNewChatModalOpen(true);
  };

  const confirmStartNewChat = () => {
    const nonWelcomeTurns = messages.filter((m) => m.id !== "welcome");
    const shouldArchive = saveCurrentBeforeReset && nonWelcomeTurns.length > 0 && Boolean(archiveStorageKey);

    if (shouldArchive) {
      const archived = createSavedSession(
        nonWelcomeTurns,
        serverActiveTopic?.label || config.subjectName || "แชตทบทวนบทเรียน",
      );
      persistArchives([archived, ...savedChatSessions].slice(0, MAX_SAVED_ARCHIVES));
    }

    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    setMessages([welcomeMessage]);
    setViewingArchiveId(null);
    setIsNewChatModalOpen(false);
    setInput("");
    setError("");
    setIsLoading(false);
    setIsMasteryCelebrationOpen(false);
    setPendingImage(null);
    setMessageFeedback({});
    setQuizAnswers({});
    setExpandedSources({});
    setIsAskHelperOpen(false);
    setBossBattle({ active: false, hp: 3, maxHp: 3, round: 1, hitShake: false });
    setComboStreak(0);
    resetTurnTelemetry();

    if (resetProgressWithChat) {
      setTopicProgress({});
      setServerActiveTopic(null);
    }

    if (authUser && classroomId) {
      void authFetch(`${API_URL}/chat/history?classroomId=${classroomId}&resetProgress=${resetProgressWithChat}`, { method: "DELETE" }).catch(() => undefined);
    }

    const savedToLocal = shouldArchive && hasPreferenceStorageConsent();
    feedback.success(
      savedToLocal
        ? "เก็บแชตเดิมไว้ใน \"ประวัติแชตเก่า\" แล้ว พร้อมเริ่มบทเรียนใหม่เลย!"
        : shouldArchive
          ? "เริ่มแชตใหม่แล้ว (เก็บประวัติไว้เฉพาะระหว่างเปิดหน้านี้เพราะยังไม่ได้เปิดคุกกี้การตั้งค่า)"
          : "เริ่มแชตใหม่เรียบร้อย พร้อมลุยบทเรียนต่อเลย!",
      "เริ่มแชตใหม่",
    );
    window.setTimeout(() => chatInputRef.current?.focus(), 80);
  };

  const activeArchive = viewingArchiveId
    ? savedChatSessions.find((s) => s.id === viewingArchiveId) || null
    : null;
  const displayedChatMessages = activeArchive
    ? activeArchive.messages
    : messages.filter((m) => m.id !== "welcome");
  const activeTurnCount = messages.filter((m) => m.id !== "welcome").length;
  const currentTopic = getCurrentTopic(messages);
  const progressEntries = Object.entries(topicProgress)
    .filter(([, value]) => typeof value === "number" && Number.isFinite(value) && value > 0)
    .sort((a, b) => b[1] - a[1]);

  const activeEnrolledRoom = classroomId ? classrooms.find((room) => room.id === classroomId) || null : null;
  let progressLabel = currentTopic.turnCount ? currentTopic.label : "พร้อมเริ่มเรียน";
  let progress = topicProgress[currentTopic.key] ?? 0;

  const serverTopicValue = serverActiveTopic ? topicProgress[serverActiveTopic.key] : undefined;
  if (serverActiveTopic && serverTopicValue !== undefined && (serverTopicValue > 0 || progressEntries.length === 0)) {
    progressLabel = serverActiveTopic.label;
    progress = serverTopicValue;
  } else if (progress === 0 && progressEntries.length > 0) {
    const [topKey, topValue] = progressEntries[0];
    progressLabel = TOPIC_LABELS[topKey]
      || (topKey === GENERAL_TOPIC.key || topKey === "general-subject" ? config.subjectName : topKey.startsWith("lesson-") ? topKey.slice(7).replace(/-/g, " ") : topKey);
    progress = topValue;
  }
  const allTopicEntries: TopicProgressEntry[] = Object.entries(topicProgress)
    .filter(([, value]) => typeof value === "number" && Number.isFinite(value))
    .sort((left, right) => right[1] - left[1])
    .map(([key, value]) => ({
      key,
      label: TOPIC_LABELS[key]
        || (key === GENERAL_TOPIC.key || key === "general-subject" ? config.subjectName : key.startsWith("lesson-") ? key.slice(7).replace(/-/g, " ") : key),
      value: Math.max(0, Math.min(100, Math.round(value))),
    }));
  const masteredTopicEntries = allTopicEntries.filter((entry) => entry.value >= 100);
  const earnedLessonMedals: LessonMedalItem[] = [
    ...masteredTopicEntries.map((entry) => ({
      key: `room-${classroomId ?? 0}:${entry.key}`,
      label: entry.label,
      subjectName: activeEnrolledRoom?.subjectName || config.subjectName,
    })),
    ...otherRoomsMedals,
  ];
  const achievements = buildAchievements({
    selfSolvedCount: activity.selfSolvedCount,
    honestTurns: goalItem?.honestTurns,
    bestCombo,
    defeatedBossCount,
    maxTopicProgress: allTopicEntries[0]?.value ?? 0,
    goalStage: goalItem?.stage,
  });
  const unlockedAchievementsCount = achievements.filter((badge) => badge.unlocked).length;
  const openingByStyle = config.teacherStyle.includes("เกม")
    ? "พร้อมเริ่มภารกิจเรียนรู้ด่านแรกกับพี่ LZ กันหรือยัง?"
    : config.teacherStyle.includes("นักสำรวจ")
      ? "มีเรื่องไหนที่อยากลองสังเกตและค้นหาคำตอบไปกับพี่ LZ ไหม?"
      : config.teacherStyle.includes("เล่าเรื่อง")
        ? "วันนี้มีหัวข้อไหนที่อยากให้พี่ LZ ชวนคุยผ่านเรื่องใกล้ตัวไหม?"
        : config.teacherStyle.includes("ตรรกะ")
          ? "มีโจทย์ไหนที่อยากลองเรียงเหตุผลทีละขั้นกับพี่ LZ ไหม?"
          : config.teacherStyle.includes("ทดลอง")
            ? "มีเรื่องไหนที่อยากลองคาดเดาและทดลองคิดไปกับพี่ LZ ไหม?"
            : "วันนี้อยากเริ่มคุยเรื่องไหน หรือมีโจทย์ตรงไหนที่อยากให้พี่ LZ ช่วยชวนคิดทีละขั้นไหม?";
  const personaAvatar = resolvePersonaAvatar(config.teacherAvatarData, config.teacherStyle);
  const teacherDisplay = (config.teacherName || "ครูประจำวิชา").trim();
  const unreadFromTeacherCount = teacherMessages.filter((m) => m.sender === "TEACHER" && !m.unsent && !m.readAt).length;
  const lastStudentSentMessageId = [...teacherMessages].reverse().find((m) => m.sender === "STUDENT" && !m.unsent)?.id ?? null;
  const canChat = Boolean(authUser && activeEnrolledRoom);
  const activeBackdropSubject = canChat ? (activeEnrolledRoom?.subjectName || config.subjectName) : "";

  useEffect(() => {
    setBackdropSubject(activeBackdropSubject);
    return () => setBackdropSubject("");
  }, [activeBackdropSubject]);

  useEffect(() => {
    if (!canChat || !classroomId) return;
    let cancelled = false;
    void authFetch(`${API_URL}/student/materials?classroomId=${classroomId}`)
      .then((res) => (res.ok ? res.json().catch(() => []) : []))
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data) ? (data as StudentDocument[]) : [];
        setStudentDocuments((prev) => {
          const prevUrls = new Map(prev.map((item) => [item.id, item.viewUrl]));
          return list.map((item) => ({ ...item, viewUrl: prevUrls.get(item.id) }));
        });
        setDocumentsLoadedForRoomId(classroomId);
      })
      .catch(() => {
        if (!cancelled) {
          setStudentDocuments([]);
          setDocumentsLoadedForRoomId(classroomId);
        }
      });
    return () => { cancelled = true; };
  }, [canChat, classroomId]);

  const documentsLoaded = Boolean(classroomId && documentsLoadedForRoomId === classroomId);
  const hasCourseDocuments = documentsLoaded && studentDocuments.length > 0;
  const roomDisplay = [config.gradeLevel?.trim(), config.roomName?.trim()].filter(Boolean).join(" ");
  const handleExplainStep = (stepNum: string) => {
    void sendMessage(`ช่วยอธิบาย Step ${stepNum} ให้เข้าใจง่ายขึ้นอีกนิดได้ไหมครับ`, { includePendingImage: false });
  };

  const renderJoinClassroomSection = (compactGrid: boolean) => {
    if (authUser?.role !== "STUDENT") return null;
    const listLayoutClass = compactGrid ? "grid gap-2 sm:grid-cols-2" : "space-y-2";
    return (
      <div className={compactGrid ? "mb-4 space-y-2.5 sm:mb-5" : "mt-5 space-y-3 text-left"}>
        <form
          onSubmit={(e) => void submitJoinCodeRequest(e)}
          className="flex flex-col gap-2 rounded-2xl border border-blue-200 bg-blue-50/70 p-2 sm:flex-row"
        >
          <div className="relative min-w-0 flex-1">
            <KeyRound className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-blue-600 sm:top-2.5" />
            <input
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              maxLength={8}
              placeholder={compactGrid ? "รหัสห้อง 6 หลัก (เข้าเพิ่ม)" : "กรอกรหัสห้องเรียน 6 หลัก"}
              className="w-full rounded-xl bg-white py-2 pl-9 pr-3 font-mono text-base font-bold uppercase tracking-wider text-slate-900 outline-none ring-1 ring-slate-200 placeholder:tracking-normal focus:ring-blue-500 sm:text-xs"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setIsQrScannerOpen(true)}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-teal-200 bg-white px-3 py-2.5 text-xs font-bold text-teal-800 transition hover:bg-teal-50 sm:py-2"
              title="สแกน QR Code ห้องเรียน"
            >
              <QrCode className="h-4 w-4 text-teal-600" />
              <span>สแกน QR</span>
            </button>
            <button
              type="submit"
              disabled={submittingJoinRequest || !joinCodeInput.trim()}
              className="cosmo-user-bubble flex-1 shrink-0 rounded-xl px-4 py-2.5 text-xs font-bold text-white disabled:opacity-40 sm:flex-none sm:py-2"
            >
              {submittingJoinRequest ? "กำลังส่ง…" : "เข้าห้อง / ส่งคำขอ"}
            </button>
          </div>
        </form>

        {joinRequests.length > 0 && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-amber-900">
              <Clock3 className="h-3.5 w-3.5 text-amber-600" />
              คำขอเข้าห้องเรียนที่รอครูอนุมัติ ({joinRequests.length})
            </p>
            <div className={listLayoutClass}>
              {joinRequests.map((req) => (
                <div key={req.id} className="flex items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-white px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-slate-900">
                      {req.subjectName} · {req.gradeLevel} {req.roomName}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">
                      {req.teacherName} · รหัส <span className="font-mono font-semibold text-blue-700">{req.joinCode}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={cancellingRequestId === req.id}
                    onClick={() => void cancelJoinRequest(req)}
                    className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40"
                  >
                    ยกเลิก
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {openClassrooms.length > 0 && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-emerald-950">
              <LockOpen className="h-3.5 w-3.5 text-emerald-600" />
              ห้องเรียนเปิดอิสระ (เข้าเรียนได้ทันทีไม่ต้องรออนุมัติ · {openClassrooms.length} ห้อง)
            </p>
            <div className={listLayoutClass}>
              {openClassrooms.map((room) => (
                <div key={room.id} className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-white px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-slate-900">
                      {room.subjectName} · {room.gradeLevel} {room.roomName}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">{room.teacherName}</p>
                  </div>
                  <button
                    type="button"
                    disabled={joiningOpenRoomId === room.id}
                    onClick={() => void joinOpenClassroom(room)}
                    className="shrink-0 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-40"
                  >
                    {joiningOpenRoomId === room.id ? "กำลังเข้า…" : "เข้าเรียนเลย"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between gap-4">
      <div className="space-y-3.5">
        {/* แบรนด์ Learnzy & คาแรกเตอร์ครูประจำห้อง */}
        <div className="flex items-center justify-between gap-2 border-b border-amber-200/70 pb-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {canChat && personaAvatar.src ? (
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br ${personaAvatar.gradient} ring-2 ring-white shadow-xs`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={personaAvatar.src} alt={`รูปสไตล์${config.teacherStyle}`} className="h-10 w-10 object-cover" />
              </div>
            ) : (
              <LearnZyMascotAvatar size={38} className="shrink-0 drop-shadow-xs" />
            )}
            <div className="min-w-0 leading-tight">
              <h1 className="flex items-center gap-1 text-base font-extrabold tracking-tight text-blue-700">
                <span>Learnzy</span>
                <span className="inline-block h-2 w-2 rounded-full bg-amber-400" aria-hidden="true" />
              </h1>
              <p className="truncate text-[11px] font-medium text-slate-500">
                {canChat ? `${teacherDisplay} · ${config.teacherStyle}` : "ผู้ช่วยสอน AI ประจำห้องเรียน"}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(true)}
              className="hidden rounded-xl p-1.5 text-slate-500 transition hover:bg-white hover:text-blue-700 lg:inline-flex"
              title="ย่อ/ซ่อนแถบเมนูด้านข้าง"
              aria-label="ย่อแถบเมนูด้านข้าง"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsSidebarOpen(false)}
              className="rounded-xl p-1.5 text-slate-500 hover:bg-white lg:hidden"
              aria-label="ปิดแถบเมนู"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* ข้อมูลผู้เรียน & ห้องเรียนที่เลือก */}
        <div className="rounded-2xl border border-amber-200/80 bg-white p-3 shadow-xs">
          {canChat ? (
            <div className="space-y-2.5">
              <div className="space-y-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-2.5 py-2">
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileDraft(studentProfile);
                        setIsProfileEditorOpen(true);
                        setIsSidebarOpen(false);
                      }}
                      title={
                        earnedLessonMedals.length > 0
                          ? `เหรียญบทเรียน 100%: ${earnedLessonMedals.map((m) => m.label).join(", ")}`
                          : "คลิกเพื่อเปลี่ยนรูปโปรไฟล์"
                      }
                      aria-label="เปลี่ยนรูปโปรไฟล์นักเรียน"
                      className="group relative h-10 w-10 shrink-0"
                    >
                      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-xl border border-amber-300 bg-amber-100 text-amber-800 transition group-hover:ring-2 group-hover:ring-amber-400">
                        {authUser?.avatarData ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={authUser.avatarData} alt={studentProfile.name} className="h-full w-full object-cover" />
                        ) : (
                          <UserRound className="h-5 w-5" />
                        )}
                      </span>
                      {earnedLessonMedals.length > 0 && (
                        <span
                          className="absolute -left-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-amber-300 bg-white text-[11px] shadow-xs"
                          aria-hidden="true"
                        >
                          🏅
                        </span>
                      )}
                      <span className="absolute bottom-0 right-0 flex h-4 w-4 items-center justify-center rounded-tl-md rounded-br-xl bg-slate-900/75 text-white opacity-85 transition group-hover:opacity-100">
                        <Camera className="h-2.5 w-2.5" />
                      </span>
                    </button>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1">
                        <p className="text-[10px] font-bold leading-none text-amber-800/80">นักเรียน</p>
                        <button
                          type="button"
                          onClick={() => {
                            setProgressHubTab("achievements");
                            setIsSidebarOpen(false);
                          }}
                          title="คลิกเพื่อดูเหรียญรางวัลบทเรียน 100% ทั้งหมด"
                          className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[10px] font-extrabold leading-none transition hover:brightness-95 ${
                            earnedLessonMedals.length > 0
                              ? "border-amber-300 bg-white text-amber-900"
                              : "border-slate-200 bg-white/80 text-slate-500"
                          }`}
                        >
                          <span aria-hidden="true">🏅</span>
                          <span>{earnedLessonMedals.length} เหรียญบทเรียน</span>
                        </button>
                      </div>
                      <p className="mt-1 truncate text-base font-extrabold leading-tight text-slate-900">
                        {studentProfile.name}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full border border-sky-200 bg-white px-2.5 py-0.5 text-xs font-extrabold text-blue-700">
                    {roomDisplay || studentProfile.gradeLevel}
                  </span>
                </div>
                {earnedLessonMedals.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 border-t border-amber-200/60 pt-1.5">
                    {earnedLessonMedals.slice(0, 2).map((medal) => (
                      <button
                        key={medal.key}
                        type="button"
                        onClick={() => {
                          setProgressHubTab("achievements");
                          setIsSidebarOpen(false);
                        }}
                        title={`${medal.label}${medal.subjectName ? ` (${medal.subjectName})` : ""} · 100%`}
                        className="inline-flex max-w-[9.5rem] items-center gap-1 rounded-full border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-bold text-amber-950 transition hover:bg-amber-100"
                      >
                        <span aria-hidden="true">🏅</span>
                        <span className="truncate">{medal.label}</span>
                      </button>
                    ))}
                    {earnedLessonMedals.length > 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          setProgressHubTab("achievements");
                          setIsSidebarOpen(false);
                        }}
                        className="rounded-full border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-900 hover:bg-amber-200"
                      >
                        +{earnedLessonMedals.length - 2}
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 rounded-xl bg-blue-50/70 px-2.5 py-1.5 text-xs font-bold text-blue-900">
                <BookOpen className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                <span className="truncate">{activeEnrolledRoom?.subjectName || config.subjectName}</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsSidebarOpen(false);
                  handleBackToRooms();
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> กลับไปเลือกห้องเรียนอื่น
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <School className="h-4 w-4 shrink-0 text-blue-600" />
              <span className="truncate">
                {!authUser
                  ? "โหมดผู้เยี่ยมชม (ยังไม่ได้เข้าสู่ระบบ)"
                  : !classroomsLoaded
                    ? "กำลังตรวจสอบห้องเรียน…"
                    : classrooms.length === 0
                      ? "รอครูเพิ่มหรืออนุมัติเข้าห้อง"
                      : "กรุณาเลือกห้องเรียน"}
              </span>
            </div>
          )}
        </div>

        {/* ความคืบหน้า & ความสำเร็จ (ศูนย์รวมกดเข้าได้ในคลิกเดียว) */}
        {canChat && (
          <div className="overflow-hidden rounded-2xl border border-emerald-200/80 bg-white shadow-xs">
            <button
              type="button"
              onClick={() => {
                setProgressHubTab("progress");
                setIsSidebarOpen(false);
              }}
              className="block w-full p-3 text-left transition hover:bg-emerald-50/40"
              title="ดูความคืบหน้าและหัวข้อทั้งหมด"
            >
              <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate font-bold text-slate-700">{progressLabel}</span>
                <span className="shrink-0 font-extrabold text-emerald-700">{progress}% ›</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-emerald-50 ring-1 ring-emerald-200/80">
                <div className="h-full rounded-full bg-emerald-500 transition-all duration-700" style={{ width: `${progress}%` }} />
              </div>
              {comboStreak >= 2 && (
                <div className="mt-2 flex items-center justify-center gap-1 rounded-xl bg-amber-400 px-2.5 py-1 text-[11px] font-extrabold text-amber-950">
                  <Flame className="h-3.5 w-3.5 fill-amber-950 text-amber-950" />
                  {comboStreak}x Combo ต่อเนื่อง!
                </div>
              )}
            </button>

            <div className="grid grid-cols-2 divide-x divide-slate-100 border-t border-slate-100 bg-slate-50/60 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setProgressHubTab("achievements");
                  setIsSidebarOpen(false);
                }}
                className="flex items-center justify-center gap-1.5 px-2 py-2 font-bold text-amber-800 transition hover:bg-amber-50/70"
                title="ดูเหรียญตราความสำเร็จ"
              >
                <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                <span>{unlockedAchievementsCount}/{achievements.length} เหรียญ</span>
              </button>
              {goalItem ? (
                <button
                  type="button"
                  onClick={() => {
                    setProgressHubTab("goal");
                    setIsSidebarOpen(false);
                  }}
                  className="flex items-center justify-center gap-1.5 px-2 py-2 font-bold text-indigo-800 transition hover:bg-indigo-50/70"
                  title={`ไอเทมเป้าหมาย: ${goalItem.targetMajor}`}
                >
                  <GoalItemArtwork theme={goalItem.itemTheme} stage={goalItem.stage} size={18} />
                  <span className="truncate">ขั้น {goalItem.stage}/5 · {goalItem.xp}XP</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setProgressHubTab("progress");
                    setIsSidebarOpen(false);
                  }}
                  className="flex items-center justify-center gap-1 px-2 py-2 font-bold text-emerald-700 transition hover:bg-emerald-50/70"
                >
                  <Award className="h-3.5 w-3.5 shrink-0" />
                  <span>{allTopicEntries.length} หัวข้อ</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* โหมดการเรียนรู้สนุก ๆ */}
        {canChat && (
          <div className="space-y-1.5">
            <p className="px-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              โหมดการเรียนรู้
            </p>
            <button
              type="button"
              onClick={() => {
                toggleStoryMode();
                setIsSidebarOpen(false);
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold transition ${
                learningMode === "STORY"
                  ? "bg-teal-600 text-white shadow-xs hover:bg-teal-700"
                  : "border border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
              }`}
            >
              <span className="flex items-center gap-2">
                <Compass className="h-4 w-4" />
                โหมดภารกิจเรื่องเล่า
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                learningMode === "STORY" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"
              }`}>
                {learningMode === "STORY" ? "เปิด" : "ปิด"}
              </span>
            </button>

            <button
              type="button"
              disabled={isLoading || bossBattle.active}
              onClick={() => {
                startBossBattle();
                setIsSidebarOpen(false);
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold transition disabled:opacity-40 ${
                bossBattle.active
                  ? "bg-rose-600 text-white shadow-xs"
                  : progress >= 60
                    ? "bg-rose-500 text-white shadow-xs hover:bg-rose-600"
                    : "border border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
              }`}
            >
              <span className="flex items-center gap-2">
                <Swords className="h-4 w-4" />
                ท้าดวลบอสประจำบท
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                bossBattle.active || progress >= 60 ? "bg-white/20 text-white" : "bg-rose-50 text-rose-600"
              }`}>
                {bossBattle.active ? `${bossBattle.round}/3` : "3 ข้อ"}
              </span>
            </button>

            <button
              type="button"
              disabled={Boolean(quotaStatus?.bonusLockedByReserve && learningMode !== "BONUS")}
              title={quotaStatus?.bonusLockedByReserve ? "สงวนโควตา 15% สุดท้ายสำหรับงานหลักก่อนโจทย์ Bonus (ขอโควตาเสริมจากครูได้)" : "เปิดโหมดโจทย์ Bonus สายอาชีพ"}
              onClick={() => {
                toggleBonusMode();
                setIsSidebarOpen(false);
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-55 ${
                learningMode === "BONUS"
                  ? "bg-indigo-600 text-white shadow-xs hover:bg-indigo-700"
                  : "border border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800"
              }`}
            >
              <span className="flex items-center gap-2">
                {quotaStatus?.bonusLockedByReserve && learningMode !== "BONUS" ? (
                  <Lock className="h-4 w-4 text-amber-600" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                โจทย์ Bonus สายอาชีพ
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                learningMode === "BONUS"
                  ? "bg-white/20 text-white"
                  : quotaStatus?.bonusLockedByReserve
                    ? "bg-amber-100 text-amber-800"
                    : "bg-slate-100 text-slate-500"
              }`}>
                {learningMode === "BONUS" ? "เปิด" : quotaStatus?.bonusLockedByReserve ? "ล็อก 15%" : "ปิด"}
              </span>
            </button>
          </div>
        )}

        {/* เครื่องมือ & เมนูนำทาง */}
        <div className="space-y-1">
          <p className="px-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
            เครื่องมือและเมนู
          </p>
          {canChat && config.hasCoreProblemSet && (
            <button
              type="button"
              disabled={isLoading}
              onClick={() => {
                void sendMessage(
                  "ขอทำโจทย์กลางประจำบทของครูทีละข้อแบบปรับตามความสนใจของฉัน",
                  { includePendingImage: false },
                );
                setIsSidebarOpen(false);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/80 px-3 py-2 text-xs font-bold text-blue-800 transition hover:bg-blue-100 disabled:opacity-45"
            >
              <span className="inline-flex items-center gap-2.5">
                <Compass className="h-4 w-4 shrink-0 text-blue-600" />
                ทำโจทย์กลางของครู
              </span>
              <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-blue-700">
                ตามความสนใจ
              </span>
            </button>
          )}
          {canChat && (
            <button
              type="button"
              onClick={() => {
                setIsTeacherChatOpen(true);
                setIsSidebarOpen(false);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white hover:text-teal-700 lg:hidden"
            >
              <span className="inline-flex min-w-0 items-center gap-2.5">
                <MessageCircle className="h-4 w-4 shrink-0 text-teal-600" />
                <span className="truncate">คุยกับ {teacherDisplay}</span>
              </span>
              {unreadFromTeacherCount > 0 && (
                <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-extrabold text-white">
                  {unreadFromTeacherCount}
                </span>
              )}
            </button>
          )}
          {canChat && (
            <button
              type="button"
              onClick={() => {
                setIsAssignmentsDrawerOpen(true);
                setIsSidebarOpen(false);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white hover:text-indigo-700"
            >
              <span className="inline-flex items-center gap-2.5">
                <ClipboardList className="h-4 w-4 text-indigo-600" />
                งานที่ได้รับมอบหมาย
              </span>
              {pendingAssignmentCount > 0 && (
                <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-amber-950">
                  {pendingAssignmentCount} รอส่ง
                </span>
              )}
            </button>
          )}
          {canChat && (
            <button
              type="button"
              onClick={() => {
                void requestDocuments();
                setIsSidebarOpen(false);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white hover:text-blue-700"
            >
              <span className="inline-flex items-center gap-2.5">
                <FileText className={`h-4 w-4 ${hasCourseDocuments ? "text-blue-600" : "text-slate-400"}`} />
                เอกสารเสริมจากครู
              </span>
              {hasCourseDocuments ? (
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                  {studentDocuments.length} ไฟล์
                </span>
              ) : documentsLoaded ? (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                  ยังไม่มีไฟล์
                </span>
              ) : null}
            </button>
          )}
          {authUser && (
            <button
              type="button"
              onClick={() => {
                setProfileDraft(studentProfile);
                setIsProfileEditorOpen(true);
                setIsSidebarOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white hover:text-blue-700"
            >
              <UserRoundCog className="h-4 w-4 text-teal-600" />
              แก้ไขโปรไฟล์
            </button>
          )}
          {canChat && (() => {
            const activeTurnCount = messages.filter((m) => m.id !== "welcome").length;
            const isChatEmpty = activeTurnCount === 0 && !viewingArchiveId;
            return (
              <button
                type="button"
                disabled={isChatEmpty}
                onClick={() => {
                  openNewChatConfirmation();
                  setIsSidebarOpen(false);
                }}
                title={isChatEmpty ? "ยังไม่มีข้อความในแชตนี้" : "บันทึกหรือล้างแชตเพื่อเริ่มหัวข้อใหม่"}
                className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-blue-50 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent disabled:hover:text-slate-700"
              >
                <span className="inline-flex items-center gap-2.5">
                  <MessageSquarePlus className="h-4 w-4 text-blue-600" />
                  {viewingArchiveId ? "กลับสู่แชตปัจจุบัน" : "เริ่มแชตใหม่"}
                </span>
                {activeTurnCount > 0 && !viewingArchiveId && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                    {activeTurnCount}
                  </span>
                )}
              </button>
            );
          })()}

          {canChat && savedChatSessions.length > 0 && (
            <div className="pt-2">
              <p className="mb-1.5 flex items-center justify-between px-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <History className="h-3 w-3" />
                  ประวัติแชตเก่า
                </span>
                <span>{savedChatSessions.length}</span>
              </p>
              <div className="max-h-40 space-y-1 overflow-y-auto pr-0.5">
                {savedChatSessions.map((session) => {
                  const isViewing = viewingArchiveId === session.id;
                  const timeLabel = new Date(session.savedAt).toLocaleDateString("th-TH", {
                    day: "numeric",
                    month: "short",
                  });
                  return (
                    <div
                      key={session.id}
                      className={`group flex items-center justify-between gap-1 rounded-xl border px-2.5 py-1.5 transition ${
                        isViewing
                          ? "border-blue-300 bg-blue-50 text-blue-900"
                          : "border-transparent bg-white/70 text-slate-700 hover:border-slate-200 hover:bg-white"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => openSavedArchive(session)}
                        className="min-w-0 flex-1 text-left"
                        title={`เปิดทบทวน: ${session.title}`}
                      >
                        <p className="truncate text-[11px] font-bold leading-snug">{session.title}</p>
                        <p className="text-[10px] text-slate-400">
                          {timeLabel} · {session.messageCount} ข้อความ
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSavedArchive(session.id)}
                        title="ลบประวัติแชตนี้"
                        aria-label="ลบประวัติแชตนี้"
                        className="rounded-lg p-1 text-slate-400 opacity-70 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {authUser?.role === "ADMIN" && (
            <Link
              href="/school"
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-sky-800 transition hover:bg-white"
            >
              <BookOpen className="h-4 w-4 text-sky-600" />
              หลังบ้านโรงเรียน
            </Link>
          )}
          {authUser && (authUser.role === "TEACHER" || authUser.role === "ADMIN") && (
            <Link
              href="/teacher"
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-teal-800 transition hover:bg-white"
            >
              <GraduationCap className="h-4 w-4 text-teal-600" />
              หลังบ้านครูผู้สอน
            </Link>
          )}
        </div>
      </div>

      {/* แถบตั้งค่าด้านล่าง Sidebar (เสียง + โหมดมืด + เข้า/ออกจากระบบ) */}
      <div className="space-y-2 border-t border-amber-200/70 pt-3">
        <div className="flex items-center justify-between gap-2 rounded-xl bg-white px-2.5 py-1.5 shadow-xs ring-1 ring-slate-200/70">
          <span className="text-[11px] font-semibold text-slate-600">เสียง & ธีม</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                openCookieSettingsModal();
                setIsSidebarOpen(false);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-50 text-amber-700 transition hover:bg-amber-100"
              title="ตั้งค่าคุกกี้และล้างข้อมูลอุปกรณ์"
              aria-label="ตั้งค่าคุกกี้และล้างข้อมูลอุปกรณ์"
            >
              <Cookie className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={toggleSoundFx}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                soundOn ? "bg-teal-50 text-teal-700 hover:bg-teal-100" : "bg-slate-100 text-slate-400 hover:bg-slate-200"
              }`}
              title={soundOn ? "ปิดเสียงเอฟเฟกต์การเรียน" : "เปิดเสียงเอฟเฟกต์การเรียน"}
              aria-label={soundOn ? "ปิดเสียงเอฟเฟกต์" : "เปิดเสียงเอฟเฟกต์"}
            >
              {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <ThemeToggle variant="surface" />
          </div>
        </div>

        {authUser ? (
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
            title={`ออกจากระบบ (${authUser.username})`}
          >
            <LogOut className="h-3.5 w-3.5" />
            ออกจากระบบ
          </button>
        ) : (
          <Link
            href="/login"
            className="cosmo-user-bubble flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-white shadow-xs"
          >
            <LogIn className="h-3.5 w-3.5" />
            เข้าสู่ระบบนักเรียน / ครู
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <main className="flex h-[100dvh] flex-col items-center justify-center overflow-hidden p-0 sm:h-auto sm:min-h-screen sm:overflow-visible sm:px-4 sm:py-0">
      <section className="cosmo-shell mobile-edge-shell flex h-[100dvh] w-full flex-col overflow-hidden sm:mx-auto sm:h-[100dvh] sm:max-w-[1440px] sm:rounded-t-[1.75rem] sm:rounded-b-none sm:border-y-0 sm:shadow-none lg:w-[86vw] xl:w-[82vw]">
        {/* แถบสีแบรนด์ 4 ช่องแบบสีพื้นเรียบ (ไม่ไล่เฟด) เพิ่มความสดใสน่าเรียน */}
        <div className="grid h-1 w-full shrink-0 grid-cols-4 sm:h-1.5" aria-hidden="true">
          <span className="bg-blue-500" />
          <span className="bg-teal-500" />
          <span className="bg-amber-400" />
          <span className="bg-rose-400" />
        </div>

        {/* แถบหัวเว็บขนาดกะทัดรัดเฉพาะจอมือถือ/แท็บเล็ต (< lg) พอดีทุกขนาดจอตั้งแต่ 320px ขึ้นไป */}
        <header className="flex w-full shrink-0 items-center justify-between gap-1.5 border-b border-amber-200/70 bg-white px-2.5 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:gap-2 sm:px-4 sm:py-2.5 lg:hidden">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
            {canChat && (
              <button
                type="button"
                onClick={handleBackToRooms}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                aria-label="กลับไปเลือกห้องเรียน"
                title="กลับไปเลือกห้องเรียนอื่น"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsSidebarOpen(true)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-blue-50 hover:text-blue-700"
              aria-label="เปิดแถบเมนู"
            >
              <Menu className="h-4 w-4" />
            </button>
            <LearnZyMascotAvatar size={28} className="hidden shrink-0 sm:block" />
            <div className="min-w-0 leading-tight">
              <p className="flex items-center gap-1 truncate text-[13px] font-extrabold text-blue-700 sm:text-sm">
                <span className="truncate">Learnzy</span>
                <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" aria-hidden="true" />
              </p>
              <p className="truncate text-[10px] font-medium text-slate-500 sm:text-[11px]">
                {canChat ? (activeEnrolledRoom?.subjectName || config.subjectName) : "ผู้ช่วยสอน AI"}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            {canChat && comboStreak >= 2 && (
              <span className="hidden shrink-0 items-center gap-0.5 rounded-full bg-amber-400 px-2 py-1 text-[10px] font-extrabold text-amber-950 sm:inline-flex">
                <Flame className="h-3 w-3 fill-amber-950" /> {comboStreak}x
              </span>
            )}
            {canChat ? (
              <>
                <button
                  type="button"
                  onClick={() => setProgressHubTab("progress")}
                  className="inline-flex h-9 min-h-9 min-w-9 shrink-0 items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-extrabold text-emerald-800 transition hover:bg-emerald-100 sm:px-2.5 sm:text-xs"
                  aria-label="เปิดความคืบหน้าและความสำเร็จ"
                  title="ความคืบหน้า & เหรียญตรา"
                >
                  <Trophy className="h-3.5 w-3.5 text-amber-500" />
                  <span>{progress}%</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsTeacherChatOpen((open) => !open)}
                  className="relative inline-flex h-9 min-h-9 min-w-9 shrink-0 items-center gap-1 rounded-xl bg-[#0f4c5c] px-2 text-[11px] font-bold text-white shadow-xs transition hover:bg-[#155e75] sm:gap-1.5 sm:px-2.5 sm:text-xs"
                  aria-label={`เปิดแชตกับ ${teacherDisplay}`}
                  title={`คุยกับ ${teacherDisplay}`}
                >
                  {config.teacherPhotoData ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={config.teacherPhotoData} alt={teacherDisplay} className="h-4 w-4 rounded-full object-cover ring-1 ring-white/60 sm:h-5 sm:w-5" />
                  ) : (
                    <MessageCircle className="h-3.5 w-3.5 text-sky-300" />
                  )}
                  <span className="sm:hidden">ครู</span>
                  <span className="hidden max-w-[130px] truncate sm:inline">คุยกับครู</span>
                  {unreadFromTeacherCount > 0 && (
                    <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-extrabold text-white">
                      {unreadFromTeacherCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  disabled={activeTurnCount === 0 && !viewingArchiveId}
                  onClick={openNewChatConfirmation}
                  title={viewingArchiveId ? "กลับแชตปัจจุบัน" : "เริ่มแชตใหม่"}
                  aria-label={viewingArchiveId ? "กลับแชตปัจจุบัน" : "เริ่มแชตใหม่"}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <MessageSquarePlus className="h-4 w-4" />
                </button>
              </>
            ) : (
              <ThemeToggle variant="surface" />
            )}
          </div>
        </header>

        {/* โครงสร้าง 2 คอลัมน์: Sidebar เมนูทั้งหมดด้านซ้าย + พื้นที่แชทเต็มความสูงด้านขวา */}
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {/* Desktop Left Sidebar (ย่อ-เปิดได้ลื่นไหล) */}
          <aside
            className={`hidden shrink-0 overflow-y-auto bg-[#FAF7F0] transition-[width,padding,opacity] duration-200 ease-out lg:block ${
              isSidebarCollapsed
                ? "w-0 overflow-hidden border-r-0 p-0 opacity-0 pointer-events-none"
                : "w-64 border-r border-amber-200/70 p-3.5 opacity-100 xl:w-[276px]"
            }`}
            aria-hidden={isSidebarCollapsed}
          >
            {sidebarContent}
          </aside>

          {/* Mobile Drawer Sidebar (เว้นขอบบน-ล่างตาม Safe Area ไม่ให้หัว/ปุ่มออกจากระบบโดนตัด) */}
          {isSidebarOpen && (
            <div
              className="fixed inset-0 z-50 flex bg-slate-950/45 lg:hidden"
              role="presentation"
              onMouseDown={(e) => { if (e.target === e.currentTarget) setIsSidebarOpen(false); }}
            >
              <aside className="animate-card-rise h-[100dvh] w-[min(18rem,84vw)] overflow-y-auto overscroll-contain bg-[#FAF7F0] px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] shadow-2xl">
                {sidebarContent}
              </aside>
            </div>
          )}

          {/* พื้นที่หลักด้านขวา (แชท / เลือกห้องเรียน / โหมดผู้เยี่ยมชม) */}
          <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
            {/* ปุ่มเปิดแถบเมนูกลับคืนเมื่อย่อ Sidebar บนจอคอม */}
            {isSidebarCollapsed && (
              <div className="pointer-events-none absolute left-3 top-3 z-20 hidden items-center gap-1.5 lg:flex">
                <button
                  type="button"
                  onClick={() => setIsSidebarCollapsed(false)}
                  className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/95 px-3 py-1.5 text-xs font-bold text-slate-700 shadow-sm transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                  title="เปิดแถบเมนูด้านข้าง"
                  aria-label="เปิดแถบเมนูด้านข้าง"
                >
                  <PanelLeftOpen className="h-4 w-4 text-blue-600" />
                  <span>เมนู</span>
                  {canChat && comboStreak >= 2 && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-950">
                      <Flame className="h-2.5 w-2.5 fill-amber-950" /> {comboStreak}x
                    </span>
                  )}
                </button>
                {canChat && (
                  <button
                    type="button"
                    onClick={() => setProgressHubTab("progress")}
                    className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-white/95 px-3 py-1.5 text-xs font-bold text-emerald-800 shadow-sm transition hover:bg-emerald-50"
                    title="เปิดความคืบหน้าและความสำเร็จ"
                  >
                    <Trophy className="h-3.5 w-3.5 text-amber-500" />
                    <span>{progress}%</span>
                  </button>
                )}
              </div>
            )}

        {!canChat ? (
          authChecked && !authUser ? (
            <GuestChatbotView />
          ) : (
          <div className="flex flex-1 items-start justify-center overflow-y-auto p-3.5 sm:p-8">
            {(!authChecked && !authUser) || (authUser && !classroomsLoaded) ? (
              <LearnZyLoadingCard
                title={!authChecked ? "กำลังเชื่อมต่อระบบ Learnzy…" : "กำลังเตรียมห้องเรียนของคุณ…"}
              />
            ) : classrooms.length === 0 ? (
              <div className="cosmo-card animate-card-rise w-full max-w-lg rounded-3xl p-5 text-center sm:my-auto sm:p-8">
                <div className="flex justify-center">
                  <LearnZyMascotFull size={84} className="animate-mascot-float drop-shadow-md" />
                </div>
                <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
                  <Clock3 className="h-3.5 w-3.5" /> รอครูอนุมัติหรือเพิ่มเข้าห้องเรียน
                </span>
                <h2 className="mt-3 text-lg font-extrabold text-slate-900 sm:text-xl">
                  สวัสดี {studentProfile.name}! ยังไม่มีห้องเรียนของคุณในขณะนี้
                </h2>
                <p className="mt-2 text-xs leading-6 text-slate-600 sm:text-sm">
                  กรอกรหัสห้องเรียน 6 หลักจากคุณครูเพื่อส่งคำขอเข้าห้องเรียน เมื่อครูอนุมัติแล้วระบบจะแสดงห้องเรียนให้เลือกโดยอัตโนมัติ
                </p>

                {renderJoinClassroomSection(false)}

                <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
                  บัญชีของคุณ: <strong>{studentProfile.name}</strong> ({studentProfile.gradeLevel})
                </div>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  {authUser?.role === "TEACHER" && (
                    <Link
                      href="/teacher"
                      className="cosmo-user-bubble inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold text-white shadow-xs"
                    >
                      <GraduationCap className="h-4 w-4" />
                      ไปหน้าจัดการห้องเรียนครู
                    </Link>
                  )}
                  {authUser?.role === "ADMIN" && (
                    <Link
                      href="/school"
                      className="cosmo-user-bubble inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold text-white shadow-xs"
                    >
                      <School className="h-4 w-4" />
                      ไปหน้าจัดการโรงเรียน
                    </Link>
                  )}
                  <button
                    type="button"
                    disabled={classroomsLoading}
                    onClick={() => void loadStudentClassrooms(true)}
                    className="cosmo-action-chip inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold disabled:opacity-50"
                  >
                    <RefreshCw className={`h-4 w-4 ${classroomsLoading ? "animate-spin" : ""}`} />
                    {classroomsLoading ? "กำลังตรวจสอบ…" : "ตรวจสอบห้องเรียนอีกครั้ง"}
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    เปลี่ยนบัญชี / ออกจากระบบ
                  </button>
                </div>
              </div>
            ) : (
              <div className="cosmo-card animate-card-rise w-full max-w-2xl rounded-3xl p-4 sm:my-auto sm:p-7">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 pb-3.5 sm:pb-4">
                  <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                    <LearnZyMascotAvatar size={42} className="shrink-0 sm:h-12 sm:w-12" />
                    <div className="min-w-0">
                      <h2 className="text-base font-extrabold text-slate-900 sm:text-lg">เลือกห้องเรียนก่อนเริ่มคุยแชต</h2>
                      <p className="truncate text-xs text-slate-500">
                        สวัสดี {studentProfile.name} · อนุมัติแล้ว {classrooms.length} ห้องเรียน
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={classroomsLoading}
                    onClick={() => void loadStudentClassrooms(true)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${classroomsLoading ? "animate-spin" : ""}`} />
                    รีเฟรช
                  </button>
                </div>

                {renderJoinClassroomSection(true)}

                <div className="grid gap-3.5 sm:grid-cols-2">
                  {classrooms.map((room, index) => {
                    const cardPalettes = [
                      { stripe: "border-t-blue-500", icon: "bg-blue-100 text-blue-700", badge: "bg-blue-50 text-blue-700", cta: "text-blue-700", hover: "hover:border-blue-400" },
                      { stripe: "border-t-teal-500", icon: "bg-teal-100 text-teal-700", badge: "bg-teal-50 text-teal-700", cta: "text-teal-700", hover: "hover:border-teal-400" },
                      { stripe: "border-t-amber-400", icon: "bg-amber-100 text-amber-700", badge: "bg-amber-50 text-amber-800", cta: "text-amber-700", hover: "hover:border-amber-400" },
                      { stripe: "border-t-rose-400", icon: "bg-rose-100 text-rose-700", badge: "bg-rose-50 text-rose-700", cta: "text-rose-700", hover: "hover:border-rose-400" },
                    ];
                    const pal = cardPalettes[index % cardPalettes.length];
                    return (
                    <button
                      key={room.id}
                      type="button"
                      style={{ animationDelay: `${index * 45}ms` }}
                      onClick={() => changeClassroom(room.id)}
                      className={`animate-card-rise group flex flex-col justify-between rounded-2xl border border-slate-200 border-t-4 ${pal.stripe} ${pal.hover} bg-white p-4 text-left shadow-xs transition hover:-translate-y-0.5 hover:shadow-md`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${pal.icon} transition group-hover:scale-105`}>
                            <BookOpen className="h-5 w-5" />
                          </span>
                          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${pal.badge}`}>
                            {room.gradeLevel}{room.roomName ? ` ${room.roomName}` : ""}
                          </span>
                        </div>
                        <h3 className="mt-3 text-base font-extrabold text-slate-900">
                          {room.subjectName}
                        </h3>
                        <p className="mt-1 text-xs font-medium text-slate-600">
                          ผู้สอน: {room.teacherName}
                        </p>
                        {room.schoolName && (
                          <p className="mt-0.5 truncate text-[11px] text-slate-400">{room.schoolName}</p>
                        )}
                      </div>
                      <div className={`mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs font-bold ${pal.cta}`}>
                        <span>เข้าห้องเรียนและเริ่มแชต</span>
                        <span className="transition-transform group-hover:translate-x-1">→</span>
                      </div>
                    </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          )
        ) : (
        <>
        {/* แถบบอกสถานะโหมดภารกิจเรื่องเล่าแบบกะทัดรัด (เห็นชัดบนมือถือหลังปิดแถบเมนู) */}
        {!activeArchive && !bossBattle.active && learningMode === "STORY" && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3 py-1 text-[11px] sm:px-6">
            <span className="inline-flex min-w-0 items-center gap-1.5 font-bold text-amber-900">
              <Compass className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span className="truncate">โหมดภารกิจเรื่องเล่าเปิดอยู่</span>
            </span>
            <button
              type="button"
              onClick={toggleStoryMode}
              className="shrink-0 rounded-full border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-bold text-amber-800 transition hover:bg-amber-100"
            >
              ปิดโหมด
            </button>
          </div>
        )}

        {/* แถบพลังชีวิตบอสประจำบท (แสดงเมื่อกำลังดวลบอส 3 ข้อ) */}
        {bossBattle.active && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs sm:px-6 ${
              bossBattle.hitShake ? "animate-quiz-shake" : ""
            }`}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <span className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                <Swords className="h-3 w-3 shrink-0" />
                <span className="truncate">บอสประจำบท: {config.subjectName}</span>
              </span>
              <span className="flex items-center gap-1" aria-label={`พลังบอสเหลือ ${bossBattle.hp} จาก ${bossBattle.maxHp}`}>
                {Array.from({ length: bossBattle.maxHp }, (_, idx) => (
                  <Heart
                    key={idx}
                    className={`h-4 w-4 transition-transform ${
                      idx < bossBattle.hp ? "fill-rose-500 text-rose-600 scale-100" : "text-rose-200 scale-90"
                    }`}
                  />
                ))}
              </span>
              <span className="hidden text-[11px] font-semibold text-rose-800 sm:inline">
                ตอบถูกให้ครบ 3 ข้อเพื่อปราบบอสและรับโบนัส XP!
              </span>
            </div>
            <button
              type="button"
              onClick={() => setBossBattle({ active: false, hp: 3, maxHp: 3, round: 1, hitShake: false })}
              className="rounded-full border border-rose-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
            >
              ออกจากดวลบอส
            </button>
          </div>
        )}

        {/* แถบแจ้งเตือนขณะกำลังเปิดทบทวนประวัติแชตเก่า */}
        {activeArchive && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200 bg-blue-50 px-4 py-2.5 sm:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <History className="h-4 w-4 shrink-0 text-blue-600" />
              <div className="min-w-0">
                <p className="truncate text-xs font-extrabold text-blue-950">
                  กำลังทบทวนแชตเก่า: {activeArchive.title}
                </p>
                <p className="text-[11px] text-blue-800/80">
                  บันทึกเมื่อ {new Date(activeArchive.savedAt).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" })} · {activeArchive.messageCount} ข้อความ
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => downloadStudyNotes(activeArchive.messages, activeArchive.title)}
                className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-bold text-blue-800 transition hover:bg-blue-100"
              >
                <Download className="h-3 w-3" /> ดาวน์โหลดโน้ต
              </button>
              <button
                type="button"
                onClick={() => void copyStudyNotes(activeArchive.messages, activeArchive.title)}
                className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-bold text-blue-800 transition hover:bg-blue-100"
              >
                <Copy className="h-3 w-3" /> คัดลอก
              </button>
              <button
                type="button"
                onClick={() => setViewingArchiveId(null)}
                className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-blue-700"
              >
                กลับแชตปัจจุบัน
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Study Chat Stream */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-3.5 sm:px-8 sm:py-5">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 sm:gap-4">
            {/* Hero Mascot Welcome Card (ย่ออัตโนมัติทั้งมือถือและเดสก์ท็อปเมื่อเริ่มคุยแล้ว เพื่อคืนพื้นที่ให้แชต) */}
            {!activeArchive && (
            <div className={`cosmo-card relative flex flex-col rounded-2xl rounded-bl-md border-l-4 border-l-teal-500 ${
              messages.length > 1
                ? "gap-2 px-3 py-2.5 sm:rounded-2xl sm:px-4 sm:py-2.5"
                : "gap-2.5 p-3.5 sm:flex-row sm:items-center sm:gap-5 sm:rounded-3xl sm:p-5"
            }`}>
              {messages.length > 1 ? (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    {personaAvatar.src ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={personaAvatar.src} alt={config.teacherStyle} className="h-7 w-7 shrink-0 rounded-xl border border-teal-200 object-cover" />
                    ) : (
                      <LearnZyMascotAvatar size={26} className="shrink-0" />
                    )}
                    <p className="truncate text-xs font-bold text-slate-800 sm:text-[13px]">
                      วิชา{config.subjectName}{roomDisplay ? ` (${roomDisplay})` : ""} · {teacherDisplay}
                    </p>
                    {config.lessonScope && (
                      <span className="hidden truncate rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800 md:inline-flex">
                        {config.lessonScope}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileDraft(studentProfile);
                      setIsProfileEditorOpen(true);
                    }}
                    className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-900 transition hover:bg-amber-100 sm:text-[11px]"
                    title="ปรับความสนใจส่วนตัวเพื่อให้พี่ LZ แปลงบริบทโจทย์ให้ตรงใจคุณ"
                  >
                    {studentProfile.interests?.trim() ? `ความสนใจ: ${studentProfile.interests.trim().slice(0, 18)}` : "+ ตั้งความสนใจ"}
                  </button>
                </div>
              ) : (
              <>
              <div className="flex items-center gap-3 sm:block sm:shrink-0">
                {personaAvatar.src ? (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-teal-200 bg-teal-50 p-1 shadow-xs sm:h-24 sm:w-24 sm:rounded-3xl">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={personaAvatar.src} alt={`คาแรกเตอร์${config.teacherStyle}`} className="h-full w-full rounded-xl object-cover sm:rounded-2xl" />
                  </div>
                ) : (
                  <LearnZyMascotFull size={54} className="shrink-0 animate-mascot-float drop-shadow-xs sm:h-[112px] sm:w-[98px]" />
                )}
                <div className="min-w-0 sm:hidden">
                  <p className="truncate text-sm font-extrabold text-slate-900">
                    สวัสดี {studentProfile.name}!
                  </p>
                  <p className="truncate text-[11px] font-semibold text-slate-500">
                    วิชา{config.subjectName}{roomDisplay ? ` (${roomDisplay})` : ""} · {teacherDisplay}
                  </p>
                </div>
              </div>
              <div className="min-w-0 flex-1 space-y-2 sm:space-y-2.5">
                {/* แถบสรุปข้อมูลห้องเรียนให้เห็นชัดทันที (Desktop/Tablet) */}
                <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-950">
                    <UserRound className="h-3 w-3 text-amber-700" />
                    {studentProfile.name}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-blue-300 bg-blue-100 px-2.5 py-0.5 text-[11px] font-extrabold text-blue-950">
                    <BookOpen className="h-3 w-3 text-blue-700" />
                    วิชา{config.subjectName}
                  </span>
                  {roomDisplay && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-teal-300 bg-teal-100 px-2.5 py-0.5 text-[11px] font-extrabold text-teal-950">
                      <School className="h-3 w-3 text-teal-700" />
                      ห้อง {roomDisplay}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-100 px-2.5 py-0.5 text-[11px] font-extrabold text-rose-950">
                    <GraduationCap className="h-3 w-3 text-rose-700" />
                    {teacherDisplay}
                  </span>
                </div>

                {/* ข้อความทักทาย (สั้นกระชับบนมือถือ / ไฮไลท์สีสันสดใสบนจอใหญ่) */}
                <p className="text-[13.5px] font-medium leading-[1.65] text-slate-800 sm:hidden">
                  พี่ LZ พร้อมชวนคิดทีละขั้นแล้วครับ {openingByStyle}
                </p>
                <p className="hidden text-[15px] font-medium leading-7 text-slate-800 sm:block">
                  สวัสดี{" "}
                  <span className="inline-block rounded-lg border-b-2 border-amber-400 bg-amber-100 px-1.5 py-0.5 font-extrabold text-amber-950">
                    {studentProfile.name}
                  </span>
                  ! พี่ LZ ผู้ช่วยสอน AI ประจำห้องเรียนนี้นะ ตอนนี้กำลังเรียน{" "}
                  <span className="inline-block rounded-lg border-b-2 border-blue-400 bg-blue-100 px-1.5 py-0.5 font-extrabold text-blue-950">
                    วิชา{config.subjectName}
                  </span>
                  {roomDisplay && (
                    <>
                      {" "}
                      <span className="inline-block rounded-lg border-b-2 border-teal-400 bg-teal-100 px-1.5 py-0.5 font-extrabold text-teal-950">
                        ({roomDisplay})
                      </span>
                    </>
                  )}{" "}
                  กับ{" "}
                  <span className="inline-block rounded-lg border-b-2 border-rose-400 bg-rose-100 px-1.5 py-0.5 font-extrabold text-rose-950">
                    {teacherDisplay}
                  </span>{" "}
                  อยู่ใช่ไหม {openingByStyle}
                </p>

                <div className="flex flex-wrap items-center gap-1.5">
                  {config.lessonScope && (
                    <p className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800">
                      ขอบเขตบทเรียน: {config.lessonScope}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setProfileDraft(studentProfile);
                      setIsProfileEditorOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 transition hover:bg-amber-100"
                    title="ปรับความสนใจส่วนตัวเพื่อให้พี่ LZ แปลงบริบทโจทย์ให้ตรงใจคุณ"
                  >
                    <Sparkles className="h-3 w-3 text-amber-600" />
                    {studentProfile.interests?.trim()
                      ? `ความสนใจของฉัน: ${studentProfile.interests.trim()}`
                      : "+ ตั้งความสนใจให้พี่ LZ ปรับโจทย์ตามใจฉัน"}
                  </button>
                </div>
              </div>
              </>
              )}
            </div>
            )}

            {/* Colorful Flat Starter Chips */}
            {!activeArchive && messages.length === 1 && (
              <div className="cosmo-card animate-card-rise w-full rounded-2xl rounded-bl-md p-3.5 sm:max-w-xl sm:rounded-3xl sm:p-5">
                <p className="mb-3 text-sm font-bold text-slate-800">เริ่มต้นเรียนได้เลย อยากให้พี่ LZ ชวนเริ่มแบบไหนดี:</p>
                <div className="flex flex-wrap gap-2">
                  {config.hasCoreProblemSet && (
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => void sendMessage(
                        studentProfile.interests?.trim()
                          ? `ขอทำโจทย์กลางประจำบทของครู โดยปรับสถานการณ์ให้เข้ากับความสนใจเรื่อง ${studentProfile.interests.trim()} ทีละขั้นหน่อย`
                          : "ขอทำโจทย์กลางประจำบทของครู โดยปรับสถานการณ์ให้เข้ากับความสนใจของฉันทีละขั้นหน่อย",
                        { includePendingImage: false },
                      )}
                      className="inline-flex items-center gap-1.5 rounded-2xl border border-blue-300 border-b-2 border-b-blue-500 bg-blue-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs transition hover:-translate-y-0.5 hover:bg-blue-700 sm:text-sm disabled:opacity-50"
                    >
                      <Compass className="h-4 w-4 text-amber-300" />
                      ทำโจทย์กลางของครู
                      {studentProfile.interests?.trim() && (
                        <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px]">
                          ธีม {studentProfile.interests.trim().slice(0, 14)}
                        </span>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => void sendMessage(
                      "ขอลองทำโจทย์ฝึกคิด 1 ข้อแบบสถานการณ์ใกล้ตัวหน่อยครับ ค่อย ๆ พาฉันคิดทีละขั้นนะ",
                      { includePendingImage: false },
                    )}
                    className="inline-flex items-center gap-1.5 rounded-2xl border border-amber-300 border-b-2 border-b-amber-400 bg-amber-100/80 px-3.5 py-2 text-xs font-extrabold text-amber-950 shadow-xs transition hover:-translate-y-0.5 hover:bg-amber-100 sm:text-sm disabled:opacity-50"
                  >
                    <Sparkles className="h-4 w-4 text-amber-600" /> ลองทำโจทย์ 1 ข้อ
                  </button>
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => void sendMessage(
                      "ขอควิซเล็ก ๆ ทวนความเข้าใจพื้นฐานบทเรียนนี้ 1 ข้อหน่อยครับ",
                      { includePendingImage: false },
                    )}
                    className="inline-flex items-center gap-1.5 rounded-2xl border border-violet-200 border-b-2 border-b-violet-300 bg-violet-50 px-3.5 py-2 text-xs font-extrabold text-violet-900 shadow-xs transition hover:-translate-y-0.5 hover:bg-violet-100 sm:text-sm disabled:opacity-50"
                  >
                    <Award className="h-4 w-4 text-violet-600" /> ทวนความเข้าใจ (ควิซสั้น)
                  </button>
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => void sendMessage(
                      `ช่วยปูพื้นฐานและสรุปภาพรวมเรื่องสำคัญของวิชา${config.subjectName}${config.lessonScope ? ` (${config.lessonScope})` : ""} พร้อมตัวอย่างใกล้ตัว แล้วชวนฉันคิดไปด้วยกันหน่อย`,
                      { includePendingImage: false },
                    )}
                    className="inline-flex items-center gap-1.5 rounded-2xl border border-sky-200 border-b-2 border-b-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-900 transition hover:-translate-y-0.5 hover:bg-sky-100 sm:text-sm disabled:opacity-50"
                  >
                    <BookOpen className="h-4 w-4 text-sky-600" />
                    สรุปภาพรวมบทเรียนนี้
                  </button>
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => void sendMessage(
                      "ช่วยอธิบายปูพื้นฐานบทเรียนนี้ทีละขั้นตอนด้วยตัวอย่างง่าย ๆ แล้วชวนฉันคิดไปด้วยกันหน่อย",
                      { includePendingImage: false },
                    )}
                    className="inline-flex items-center gap-1.5 rounded-2xl border border-emerald-200 border-b-2 border-b-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-900 transition hover:-translate-y-0.5 hover:bg-emerald-100 sm:text-sm disabled:opacity-50"
                  >
                    <HelpCircle className="h-4 w-4 text-emerald-600" /> ช่วยอธิบายทีละขั้น
                  </button>
                </div>

                <p className="mb-2 mt-4 text-xs font-semibold text-slate-500">หรือลองกดถามคำถามนี้:</p>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    "เรื่องนี้เอาไปใช้ในชีวิตจริงยังไง?",
                    "ทำไมต้องเรียนเรื่องนี้? ขอตัวอย่างง่าย ๆ",
                    "จุดไหนของบทนี้ที่คนมักงงหรือพลาดบ่อย?",
                  ].map((starterQ) => (
                    <button
                      key={starterQ}
                      type="button"
                      disabled={isLoading}
                      onClick={() => void sendMessage(starterQ, { includePendingImage: false })}
                      className="cosmo-action-chip inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-left text-xs font-semibold disabled:opacity-45"
                    >
                      <HelpCircle className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                      <span>{starterQ}</span>
                    </button>
                  ))}
                </div>

                <p className="mb-2 mt-4 text-xs font-semibold text-slate-500">เครื่องมือช่วยเรียนเพิ่มเติม:</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-2xl border border-blue-200 bg-white px-3.5 py-2 text-xs font-semibold text-blue-800 transition hover:bg-blue-50 disabled:opacity-50"
                  >
                    <Camera className="h-3.5 w-3.5 text-blue-600" /> ถ่ายรูป / แนบรูปโจทย์
                  </button>
                  {hasCourseDocuments && (
                    <button
                      type="button"
                      onClick={() => void requestDocuments()}
                      className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50/80 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                    >
                      <FileText className="h-3.5 w-3.5 text-slate-500" />
                      เอกสารเสริมจากครู ({studentDocuments.length})
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Conversation Messages (excluding welcome since hero card above renders it) */}
            {displayedChatMessages.map((message, idx, arr) => {
              const isLatestAssistant = !activeArchive && message.role === "assistant" && idx === arr.length - 1;
              const isStreamingThis = isLatestAssistant && isLoading;
              const feedback = messageFeedback[message.id];
              const extractedTextQuiz = message.role === "assistant" && !message.isError && !message.meta?.quickQuiz && !isStreamingThis && message.content
                ? extractTextChoiceQuiz(message.content)
                : null;
              const effectiveQuiz = message.role === "assistant" && !message.isError
                ? (message.meta?.quickQuiz ?? extractedTextQuiz?.quiz ?? null)
                : null;
              const renderedAssistantContent = extractedTextQuiz ? extractedTextQuiz.bodyContent : message.content;
              const historySelectedIdx = effectiveQuiz && !quizAnswers[message.id]
                ? inferHistoryQuizAnswerIndex(effectiveQuiz.options, arr[idx + 1])
                : null;
              const resolvedQuizAnswer = quizAnswers[message.id]
                ?? (historySelectedIdx !== null ? { selectedIndex: historySelectedIdx, isCorrect: null } : undefined);
              const contextualMessage = effectiveQuiz && !message.meta?.quickQuiz
                ? { ...message, meta: { ...message.meta, quickQuiz: effectiveQuiz } }
                : message;
              return (
                <div key={message.id} className={`flex w-full min-w-0 flex-col ${message.role === "user" ? "items-end" : "items-start"}`}>
                  <div className={`flex w-full min-w-0 items-start gap-2.5 ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                    {message.role === "assistant" && (
                      <div
                        title={`${config.teacherName} · ${config.teacherStyle}`}
                        className={`mt-0.5 hidden h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br ${personaAvatar.gradient} shadow-sm ring-2 ring-white sm:flex`}
                      >
                        {personaAvatar.src ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={personaAvatar.src} alt={`รูป${config.teacherStyle}`} className="h-9 w-9 object-cover" />
                        ) : (
                          <LearnZyMascotAvatar size={34} />
                        )}
                      </div>
                    )}
                    <div
                      className={`min-w-0 max-w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[14.5px] leading-[1.68] sm:text-sm sm:leading-7 ${
                        message.role === "user"
                          ? "cosmo-user-bubble max-w-[86%] rounded-2xl rounded-br-md px-3.5 py-2.5 text-white sm:max-w-[78%] sm:rounded-[1.5rem] sm:px-4 sm:py-3"
                          : "cosmo-card w-full overflow-x-hidden rounded-2xl rounded-tl-md px-3.5 py-3 text-slate-800 sm:w-auto sm:max-w-[82%] sm:rounded-[1.5rem] sm:px-4 sm:py-3.5"
                      }`}
                    >
                      {/* หัวการ์ดผู้ช่วยสอนแบบกะทัดรัดเฉพาะมือถือ ช่วยให้เนื้อหาแชตขยายเต็ม 100% ของหน้าจอ */}
                      {message.role === "assistant" && (
                        <div className="mb-2 flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5 sm:hidden">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className={`flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gradient-to-br ${personaAvatar.gradient} ring-1 ring-slate-200`}>
                              {personaAvatar.src ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={personaAvatar.src} alt={`รูป${config.teacherStyle}`} className="h-6 w-6 object-cover" />
                              ) : (
                                <LearnZyMascotAvatar size={22} />
                              )}
                            </span>
                            <span className="truncate text-xs font-extrabold text-blue-700">พี่ LZ</span>
                            <span className="truncate text-[10px] font-medium text-slate-400">· {config.teacherStyle}</span>
                          </div>
                        </div>
                      )}
                      {message.role === "assistant" && message.meta?.questionPivoted && message.meta.riskWarning && (
                      <div className="mb-3 flex items-start gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                        <span>{message.meta.riskWarning}</span>
                      </div>
                    )}

                    {message.role === "user" && message.imagePreview && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={message.imagePreview}
                        alt="รูปโจทย์ที่แนบ"
                        className="mb-2 max-h-56 w-auto rounded-2xl border border-white/30 object-contain shadow-xs"
                      />
                    )}
                    {message.role === "user" && !message.imagePreview && message.hasImage && (
                      <p className="mb-1 inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-medium text-white">
                        <ImageIcon className="h-3 w-3" /> แนบรูปโจทย์ประกอบคำถาม
                      </p>
                    )}

                    {message.role === "assistant" && message.isError ? (
                      <div className="space-y-2.5">
                        <p className="text-sm font-medium text-rose-700">{message.content}</p>
                        {(message.retryText || message.retryImage) && (
                          <button
                            type="button"
                            disabled={isLoading}
                            onClick={() => {
                              const retry = message.retryText || "";
                              const retryImage = message.retryImage ?? null;
                              if (retry || retryImage) {
                                void sendMessage(retry, { removeMessageId: message.id, imageOverride: retryImage });
                              } else {
                                setMessages((cur) => cur.filter((item) => item.id !== message.id));
                              }
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 ring-1 ring-rose-200 transition hover:bg-rose-100 disabled:opacity-50"
                          >
                            <RefreshCw className="h-3.5 w-3.5" /> ลองส่งอีกครั้ง
                          </button>
                        )}
                      </div>
                    ) : message.role === "assistant"
                      ? (renderedAssistantContent ? <AssistantContent content={renderedAssistantContent} onExplainStep={activeArchive ? undefined : handleExplainStep} /> : (!effectiveQuiz ? (
                        <span className="inline-flex items-center gap-2 py-0.5">
                          <span className="h-2 w-2 animate-bounce rounded-full bg-blue-500" />
                          <span className="h-2 w-2 animate-bounce rounded-full bg-teal-500 [animation-delay:120ms]" />
                          <span className="h-2 w-2 animate-bounce rounded-full bg-amber-400 [animation-delay:240ms]" />
                          <span className="text-xs font-medium text-slate-500">พี่ LZ กำลังคิดคำอธิบายและคำถามชวนคิด…</span>
                        </span>
                      ) : null))
                      : formatMathText(decodeHtmlEntities(message.content))}

                    {message.role === "assistant" && !message.isError && effectiveQuiz && (() => {
                      const quiz = effectiveQuiz;
                      const answered = resolvedQuizAnswer;
                      const choiceLabels = ["ก", "ข", "ค", "ง", "จ"];
                      const hasKnownAnswer = typeof quiz.correctIndex === "number"
                        && quiz.correctIndex >= 0
                        && quiz.correctIndex < quiz.options.length;
                      return (
                        <div className={`mt-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3.5 shadow-xs ${answered?.isCorrect === false ? "animate-quiz-shake" : ""}`}>
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
                            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-indigo-900">
                              <Award className="h-3.5 w-3.5 text-indigo-600" />
                              เช็กความเข้าใจระหว่างเรียน
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-white px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                              <Sparkles className="h-2.5 w-2.5 text-amber-500" />
                              ควิซสั้น 1 ข้อ
                            </span>
                          </div>
                          <p className="mb-2.5 text-[13px] font-bold leading-snug text-slate-900">
                            {formatMathText(decodeHtmlEntities(quiz.question))}
                          </p>
                          <div className="grid gap-2">
                            {quiz.options.map((opt, optIdx) => {
                              const isPicked = answered?.selectedIndex === optIdx;
                              const isRightOpt = hasKnownAnswer && optIdx === quiz.correctIndex;
                              const cleanOpt = formatMathText(decodeHtmlEntities(opt));
                              const hasChoicePrefix = /^[ก-ฮA-Ea-e][.)]\s/.test(cleanOpt.trim());
                              let btnStyle = "border-slate-200 bg-white text-slate-800 shadow-2xs hover:-translate-y-0.5 hover:border-indigo-300 hover:bg-indigo-50";
                              let badgeStyle = "bg-indigo-50 text-indigo-700";
                              if (answered) {
                                if (isPicked && answered.isCorrect === true) {
                                  btnStyle = "border-teal-500 bg-teal-600 text-white font-bold shadow-xs";
                                  badgeStyle = "bg-white/20 text-white";
                                } else if (isPicked && answered.isCorrect === false) {
                                  btnStyle = "border-rose-400 bg-rose-500 text-white font-bold shadow-xs";
                                  badgeStyle = "bg-white/20 text-white";
                                } else if (isPicked) {
                                  btnStyle = "border-indigo-500 bg-indigo-600 text-white font-bold shadow-xs";
                                  badgeStyle = "bg-white/20 text-white";
                                } else if (isRightOpt && answered.isCorrect === true) {
                                  btnStyle = "border-teal-300 bg-teal-50 text-teal-900";
                                  badgeStyle = "bg-teal-100 text-teal-800";
                                } else {
                                  btnStyle = "border-slate-200 bg-white/70 text-slate-400";
                                  badgeStyle = "bg-slate-100 text-slate-400";
                                }
                              }
                              return (
                                <button
                                  key={optIdx}
                                  type="button"
                                  disabled={Boolean(answered) || isLoading || Boolean(activeArchive)}
                                  onClick={() => {
                                    const isCorrect: boolean | null = hasKnownAnswer ? optIdx === quiz.correctIndex : null;
                                    setQuizAnswers((cur) => ({ ...cur, [message.id]: { selectedIndex: optIdx, isCorrect } }));
                                    if (isCorrect === true) {
                                      playCorrectChime();
                                      triggerStudyCelebration("small");
                                    } else if (isCorrect === false) {
                                      playWrongTone();
                                    }
                                    void sendMessage(`ตอบ: ${opt}`, { suppressSound: true, includePendingImage: false, quickQuizAnswer: true });
                                  }}
                                  className={`flex flex-col items-start gap-1 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition disabled:cursor-default disabled:hover:translate-y-0 sm:flex-row sm:items-center sm:justify-between sm:gap-2 ${btnStyle}`}
                                >
                                  <span className="flex min-w-0 items-center gap-2">
                                    {!hasChoicePrefix && (
                                      <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] font-extrabold ${badgeStyle}`}>
                                        {choiceLabels[optIdx] ?? optIdx + 1}
                                      </span>
                                    )}
                                    <span className="min-w-0">{cleanOpt}</span>
                                  </span>
                                  {isPicked && (
                                    <span className="text-[11px] font-extrabold">
                                      {answered.isCorrect === true
                                        ? "✓ ถูกต้อง! เก่งมาก"
                                        : answered.isCorrect === false
                                          ? "✗ ยังไม่ตรง ลองดูคำอธิบายต่อด้านล่างนะ"
                                          : "✓ ส่งคำตอบแล้ว"}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                          {!answered && (
                            <p className="mt-2 text-[11px] font-medium text-indigo-700">
                              จิ้มเลือกคำตอบได้เลย ผิดไม่เป็นไร พี่ LZ จะช่วยอธิบายต่อให้ทันที
                            </p>
                          )}
                        </div>
                      );
                    })()}

                    {message.role === "assistant" && !message.isError && (() => {
                      const sources = message.meta?.referencedSources ?? [];
                      const isSourcesExpanded = Boolean(expandedSources[message.id]);
                      const visibleSources = isSourcesExpanded ? sources : sources.slice(0, 1);
                      const hiddenCount = sources.length - visibleSources.length;
                      return (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                          {message.meta?.questionPivoted && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">สุ่มปรับโจทย์ใหม่</span>}
                          {sources.length > 0 && (
                            <>
                              <span className="font-medium text-slate-400">เอกสารเสริมจากครู:</span>
                              {visibleSources.map((src, srcIdx) => {
                                const firstPage = src.pages?.[0];
                                const pageTag = firstPage
                                  ? ` · น.${firstPage}${src.pages && src.pages.length > 1 ? "+" : ""}`
                                  : "";
                                return (
                                  <button
                                    key={`${src.fileName}-${srcIdx}`}
                                    type="button"
                                    onClick={() => openReferencedDocument(src.fileName, firstPage)}
                                    className="inline-flex max-w-[200px] items-center gap-1 rounded-full border border-slate-200 bg-slate-50/70 px-2 py-0.5 text-[10px] font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
                                    title={`เปิดเอกสารเสริมจากครู: ${src.fileName}${src.pages?.length ? ` (หน้า ${src.pages.join(", ")})` : ""}`}
                                  >
                                    <FileText className="h-2.5 w-2.5 shrink-0 text-slate-400" />
                                    <span className="truncate">
                                      {src.fileName}{pageTag}
                                    </span>
                                  </button>
                                );
                              })}
                              {hiddenCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedSources((cur) => ({ ...cur, [message.id]: true }))}
                                  className="rounded-full border border-slate-200 bg-slate-50/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
                                  title={`ดูเอกสารเสริมอีก ${hiddenCount} รายการ`}
                                >
                                  +{hiddenCount}
                                </button>
                              )}
                              {isSourcesExpanded && sources.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedSources((cur) => ({ ...cur, [message.id]: false }))}
                                  className="rounded-full px-1.5 py-0.5 text-[10px] font-medium text-slate-400 transition hover:text-slate-600"
                                >
                                  ย่อ
                                </button>
                              )}
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setMessageFeedback((cur) => ({ ...cur, [message.id]: "up" }))}
                            className={`flex min-h-8 min-w-8 items-center justify-center rounded-full p-1.5 transition ${
                              feedback === "up" ? "bg-amber-100 text-amber-600" : "bg-slate-100/80 text-slate-400 hover:bg-indigo-50 hover:text-indigo-600"
                            }`}
                            aria-label="คำอธิบายนี้เข้าใจง่าย"
                            title="เข้าใจง่าย"
                          >
                            <ThumbsUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setMessageFeedback((cur) => ({ ...cur, [message.id]: "down" }))}
                            className={`flex min-h-8 min-w-8 items-center justify-center rounded-full p-1.5 transition ${
                              feedback === "down" ? "bg-rose-100 text-rose-600" : "bg-slate-100/80 text-slate-400 hover:bg-rose-50 hover:text-rose-500"
                            }`}
                            aria-label="ยังงงอยู่"
                            title="ยังงงอยู่"
                          >
                            <ThumbsDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      );
                    })()}
                    </div>
                    {message.role === "user" && authUser?.avatarData && (
                      <div
                        title={studentProfile.name}
                        className="mt-0.5 hidden h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-blue-200 bg-white shadow-sm ring-2 ring-white sm:flex"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={authUser.avatarData} alt={studentProfile.name} className="h-9 w-9 object-cover" />
                      </div>
                    )}
                  </div>

                  {isLatestAssistant && !isLoading && (() => {
                    const { modeLabel, actions } = resolveContextualQuickActions(
                      contextualMessage,
                      feedback,
                      Boolean(resolvedQuizAnswer),
                      bossBattle.active,
                    );
                    const followUpQuestions = resolveFollowUpQuestions(
                      contextualMessage,
                      Boolean(resolvedQuizAnswer),
                      bossBattle.active,
                    );
                    if (actions.length === 0 && followUpQuestions.length === 0) return null;
                    return (
                      <div className="animate-card-rise mt-2 flex w-full flex-col items-start gap-2 pl-0 sm:mt-2.5 sm:pl-11">
                        {actions.length > 0 && (
                          <div className="flex w-full flex-col items-start gap-1.5 sm:flex-row sm:flex-wrap sm:items-center">
                            <span className="text-[11px] font-bold text-slate-400 sm:mr-0.5">
                              {modeLabel}
                            </span>
                            <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
                            {actions.map((actionId) => {
                              const item = QUICK_ACTION_CONFIG[actionId];
                              const btnClass = item.tone === "primary"
                                ? "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-teal-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-teal-700 sm:py-1.5"
                                : item.tone === "practice"
                                  ? "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-amber-300 bg-amber-100/80 px-3.5 py-2 text-xs font-extrabold text-amber-950 shadow-2xs transition hover:bg-amber-100 sm:py-1.5"
                                  : item.tone === "quiz"
                                    ? "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-extrabold text-indigo-800 shadow-2xs transition hover:bg-indigo-100 sm:py-1.5"
                                    : item.tone === "hint"
                                      ? "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 transition hover:bg-amber-100 sm:py-1.5"
                                      : item.tone === "rose"
                                        ? "shrink-0 whitespace-nowrap rounded-full bg-rose-100 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-200 sm:py-1.5"
                                        : "cosmo-action-chip shrink-0 whitespace-nowrap rounded-full px-3 py-2 text-xs font-semibold sm:py-1.5";
                              return (
                                <button
                                  key={actionId}
                                  type="button"
                                  onClick={() => void sendMessage(item.prompt, { includePendingImage: false })}
                                  className={btnClass}
                                >
                                  {item.tone === "practice" && <Sparkles className="h-3.5 w-3.5 text-amber-600" />}
                                  {item.tone === "quiz" && <Award className="h-3.5 w-3.5 text-indigo-600" />}
                                  <span>{item.label}</span>
                                </button>
                              );
                            })}
                            </div>
                          </div>
                        )}
                        {followUpQuestions.length > 0 && (
                          <div className="flex w-full flex-col items-start gap-1.5 sm:flex-row sm:flex-wrap sm:items-center">
                            <span className="text-[11px] font-bold text-slate-400 sm:mr-0.5">
                              ลองกดถามต่อ:
                            </span>
                            <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
                              {followUpQuestions.map((question, qIdx) => (
                                <button
                                  key={`${message.id}-q-${qIdx}`}
                                  type="button"
                                  onClick={() => void sendMessage(question, { includePendingImage: false })}
                                  className="cosmo-action-chip inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 text-left text-xs font-semibold"
                                >
                                  <HelpCircle className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                                  <span>{question}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              );
            })}

            <div ref={bottomRef} />
          </div>
        </div>

        {/* Floating Cosmo Pill Input Footer (Docked native-style bar on mobile with safe-area) */}
        <footer className="shrink-0 border-t border-slate-200/80 bg-[#FFFDF9]/95 px-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-2 sm:border-t-0 sm:bg-transparent sm:px-6 sm:pb-4 sm:pt-2">
          <>
          {pendingImage && (
            <div className="mx-auto mb-2 flex max-w-2xl items-center gap-3 rounded-2xl border border-blue-200 bg-white/95 p-2 shadow-xs">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pendingImage} alt="ตัวอย่างรูปโจทย์ที่จะส่ง" className="h-12 w-12 rounded-xl object-cover ring-1 ring-blue-100 sm:h-14 sm:w-14" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-slate-900">แนบรูปโจทย์พร้อมส่งแล้ว</p>
                <p className="truncate text-[11px] text-slate-500">พิมพ์คำถามเพิ่ม หรือกดส่งได้เลย</p>
              </div>
              <button type="button" onClick={() => setPendingImage(null)} className="rounded-full p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="ลบรูปที่แนบ">
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <input
            ref={photoInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/*"
            className="hidden"
            onChange={handleSelectPhoto}
          />

          {canChat && !activeArchive && quotaStatus && (quotaStatus.warning80 || quotaStatus.bonusLockedByReserve || quotaStatus.reviewModeOnly) && (
            <div className="mx-auto mb-2 max-w-3xl">
              <QuotaStatusBanner quota={quotaStatus} compact />
            </div>
          )}

          {canChat && !activeArchive && learningMode === "BONUS" && (
            <div className="mx-auto mb-2 max-w-3xl rounded-2xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5 font-bold text-indigo-950">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                    <span>โหมด Bonus สายอาชีพ: {goalItem?.dreamCareer || "ยังไม่ระบุอาชีพ"}</span>
                    {goalItem?.learningStyle && (
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                        {goalItem.learningStyle}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    XP สะท้อนความตั้งใจฝึกฝน ไม่นำไปตัดเกรด
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPersonaModal(true)}
                  className="shrink-0 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-bold text-indigo-700 transition hover:bg-indigo-100"
                >
                  แก้ไข Persona
                </button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {([
                  { key: "AUTO", label: "สลับอัตโนมัติ" },
                  { key: "APPLY", label: "ประยุกต์ในอาชีพ" },
                  { key: "BRIDGE", label: "เชื่อมพื้นฐานอาชีพ" },
                ] as const).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setBonusDirection(opt.key)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                      bonusDirection === opt.key
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {canChat && !activeArchive && messages.length > 1 && !isLoading && (
            <div className="mx-auto mb-1.5 flex max-w-3xl flex-wrap items-center gap-1.5 px-0.5">
              <button
                type="button"
                onClick={() => void sendMessage(QUICK_ACTION_CONFIG.PRACTICE_PROBLEM.prompt, { includePendingImage: false })}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-extrabold text-amber-950 transition hover:bg-amber-100"
              >
                <Sparkles className="h-3 w-3 text-amber-600" />
                <span>ลองทำโจทย์</span>
              </button>
              <button
                type="button"
                onClick={() => void sendMessage("ขอควิซเล็ก ๆ ทวนความเข้าใจเรื่องที่กำลังเรียน 1 ข้อหน่อยครับ", { includePendingImage: false })}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-extrabold text-indigo-800 transition hover:bg-indigo-100"
              >
                <Award className="h-3 w-3 text-indigo-600" />
                <span>ทวนความเข้าใจ</span>
              </button>
              <button
                type="button"
                aria-expanded={isAskHelperOpen}
                onClick={() => setIsAskHelperOpen((open) => !open)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                  isAskHelperOpen
                    ? "border border-blue-400 bg-blue-50 text-blue-800"
                    : "cosmo-action-chip"
                }`}
              >
                <HelpCircle className="h-3 w-3 text-blue-600" />
                <span>ถามคำถาม</span>
              </button>
              {isAskHelperOpen && (
                <>
                  <button
                    type="button"
                    onClick={() => void sendMessage("ช่วยยกตัวอย่างเรื่องนี้ในชีวิตจริงแบบง่าย ๆ ให้เห็นภาพหน่อยครับ", { includePendingImage: false })}
                    className="cosmo-action-chip inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[11px] font-semibold"
                  >
                    ขอตัวอย่างในชีวิตจริง
                  </button>
                  <button
                    type="button"
                    onClick={() => void sendMessage("ช่วยสรุปใจความสำคัญของเรื่องนี้สั้น ๆ แค่ 3 บรรทัดให้หน่อยครับ", { includePendingImage: false })}
                    className="cosmo-action-chip inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[11px] font-semibold"
                  >
                    สรุปสั้น ๆ 3 บรรทัด
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAskHelperOpen(false);
                      setInput((cur) => (cur.trim() ? cur : "สงสัยเรื่อง "));
                      window.setTimeout(() => chatInputRef.current?.focus(), 20);
                    }}
                    className="inline-flex shrink-0 items-center rounded-full border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-[11px] font-semibold text-blue-800 transition hover:bg-blue-50"
                  >
                    พิมพ์ถามเอง...
                  </button>
                </>
              )}
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className="mx-auto flex max-w-3xl items-end gap-1.5 rounded-2xl bg-white p-1.5 shadow-xs ring-1 ring-slate-200 transition focus-within:ring-2 focus-within:ring-blue-500 sm:rounded-[1.75rem] sm:bg-white/95 sm:p-2 sm:shadow-[0_8px_24px_rgba(15,23,42,0.08)]"
          >
            <button
              type="button"
              disabled={isLoading}
              onClick={() => photoInputRef.current?.click()}
              title="ถ่ายรูปหรือแนบรูปโจทย์"
              aria-label="ถ่ายรูปหรือแนบรูปโจทย์"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600 transition hover:bg-blue-100 disabled:opacity-40 sm:h-10 sm:w-10"
            >
              <Camera className="h-4 w-4 sm:h-5 sm:w-5" />
            </button>
            <button
              type="button"
              onClick={() => void requestDocuments()}
              title={hasCourseDocuments
                ? `เปิดเอกสารเสริมจากครู (${studentDocuments.length} ไฟล์)`
                : "เช็กเอกสารเสริมจากครู (ครูยังไม่ได้อัปโหลดไฟล์ในห้องนี้)"}
              aria-label="เปิดเอกสารเสริมจากครู"
              className={`${!hasCourseDocuments && documentsLoaded ? "hidden sm:flex" : "flex"} h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100/80 text-slate-600 transition hover:bg-teal-50 hover:text-teal-700 sm:h-10 sm:w-10`}
            >
              <FileText className="h-4 w-4" />
            </button>
            <textarea
              ref={chatInputRef}
              value={input}
              onChange={(event) => {
                if (turnStartMillisRef.current === 0 && event.target.value.length > 0) {
                  turnStartMillisRef.current = nowMillis();
                }
                turnEditCountRef.current += 1;
                setInput(event.target.value);
                recordActivity((cur) => ({ editCount: cur.editCount + 1 }), false);
              }}
              onPaste={(event) => {
                const items = Array.from(event.clipboardData?.items || []);
                const imageItem = items.find((item) => item.type.startsWith("image/"));
                if (imageItem) {
                  const file = imageItem.getAsFile();
                  if (file) {
                    event.preventDefault();
                    processPendingChatImageFile(file);
                    return;
                  }
                }
                const pastedText = event.clipboardData?.getData("text") || "";
                messageWasPastedRef.current = true;
                pastedCharsThisTurnRef.current += pastedText.length;
                recordActivity((cur) => ({ pasteCount: cur.pasteCount + 1 }));
              }}
              onDrop={(event) => {
                const droppedText = event.dataTransfer?.getData("text") || "";
                if (droppedText.trim().length > 0) {
                  messageWasPastedRef.current = true;
                  pastedCharsThisTurnRef.current += droppedText.length;
                  recordActivity((cur) => ({ pasteCount: cur.pasteCount + 1 }));
                }
              }}
              onKeyDown={handleKeyDown}
              maxLength={4000}
              rows={1}
              placeholder={(() => {
                if (pendingImage) return "พิมพ์เพิ่มเติมเกี่ยวกับรูปนี้...";
                const lastMsg = displayedChatMessages[displayedChatMessages.length - 1];
                const lastAsks = Boolean(
                  lastMsg
                  && lastMsg.role === "assistant"
                  && !lastMsg.isError
                  && (
                    ((lastMsg.meta?.quickQuiz ?? extractTextChoiceQuiz(lastMsg.content)) && !quizAnswers[lastMsg.id])
                    || /(\?|ลองคิด|ลองตอบ|ลองเดา|ลองคำนวณ|ได้เท่าไร|ได้เท่าไหร่)/.test(lastMsg.content)
                  ),
                );
                return lastAsks
                  ? "ลองเล่าไอเดียหรือพิมพ์คำตอบดูนะ ไม่ต้องกลัวผิด..."
                  : "ถามพี่ LZ หรือพิมพ์แนวคิดได้เลย...";
              })()}
              aria-label="ข้อความของคุณ"
              className="max-h-28 min-h-[42px] flex-1 resize-none overflow-y-auto bg-transparent px-1.5 py-1.5 text-base leading-snug text-slate-900 outline-none placeholder:text-slate-400 sm:max-h-32 sm:min-h-10 sm:px-2 sm:py-2 sm:text-sm sm:leading-5"
            />
            {isLoading ? (
              <button
                type="button"
                onClick={stopStreaming}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-500 text-white shadow-sm transition hover:bg-rose-600 sm:h-10 sm:w-10"
                title="หยุดสร้างคำตอบ"
                aria-label="หยุดสร้างคำตอบ"
              >
                <Square className="h-4 w-4 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() && !pendingImage}
                className="cosmo-user-bubble flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white transition hover:scale-105 disabled:cursor-not-allowed disabled:opacity-35 disabled:shadow-none sm:h-10 sm:w-10"
                aria-label="ส่งข้อความ"
              >
                <ArrowUp className="h-4 w-4 sm:h-5 sm:w-5" />
              </button>
            )}
          </form>
          </>
        </footer>
        </>
        )}
          </div>
        </div>
      </section>

      {/* หน้าต่างยืนยันการเริ่มแชตใหม่ + ส่งออกโน้ตทบทวน */}
      {isNewChatModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-chat-modal-title"
          className="animate-modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setIsNewChatModalOpen(false); }}
        >
          <div className="animate-modal-pop max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-200 bg-white pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl sm:pb-0">
            <div className="flex items-center justify-between border-b border-slate-100 bg-blue-50/70 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-blue-600 text-white">
                  <MessageSquarePlus className="h-4 w-4" />
                </span>
                <div>
                  <h2 id="new-chat-modal-title" className="text-sm font-extrabold text-slate-900">
                    เริ่มแชตใหม่ในวิชา{config.subjectName}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    แชตปัจจุบันมีทั้งหมด {activeTurnCount} ข้อความ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsNewChatModalOpen(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-white hover:text-slate-700"
                aria-label="ปิด"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3.5 p-5">
              {/* ปุ่มบันทึก/คัดลอกโน้ตทบทวนก่อนเริ่มใหม่ */}
              <div className="rounded-2xl border border-teal-200 bg-teal-50/50 p-3">
                <p className="text-xs font-bold text-teal-950">อยากเก็บแชตนี้ไว้อ่านทบทวนก่อนไหม?</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => downloadStudyNotes(messages, serverActiveTopic?.label)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-white px-3 py-1.5 text-xs font-bold text-teal-800 transition hover:bg-teal-100"
                  >
                    <Download className="h-3.5 w-3.5" /> ดาวน์โหลดโน้ต (.txt)
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyStudyNotes(messages, serverActiveTopic?.label)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    <Copy className="h-3.5 w-3.5" /> คัดลอกสรุปแชต
                  </button>
                </div>
              </div>

              {/* ตัวเลือกการเก็บประวัติและรีเซ็ตความคืบหน้า */}
              <div className="space-y-2">
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs text-slate-800">
                  <input
                    type="checkbox"
                    checked={saveCurrentBeforeReset}
                    onChange={(e) => setSaveCurrentBeforeReset(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>
                    <strong className="block font-bold">เก็บแชตนี้ไว้ใน &ldquo;ประวัติแชตเก่า&rdquo; ด้านซ้าย</strong>
                    <span className="text-[11px] text-slate-500">เปิดกลับมาอ่านทบทวนก่อนสอบได้ทุกเมื่อ</span>
                  </span>
                </label>

                <label className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs transition ${resetProgressWithChat ? "border-rose-300 bg-rose-50 text-rose-950" : "border-slate-200 bg-slate-50/70 text-slate-800"}`}>
                  <input
                    type="checkbox"
                    checked={resetProgressWithChat}
                    onChange={(e) => setResetProgressWithChat(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                  />
                  <span>
                    <strong className="block font-bold">รีเซ็ตแถบความคืบหน้าบทเรียนด้วย</strong>
                    <span className={`text-[11px] ${resetProgressWithChat ? "font-semibold text-rose-700" : "text-slate-500"}`}>
                      {resetProgressWithChat
                        ? "คำเตือน: จะล้างเปอร์เซ็นต์ความคืบหน้าและเหรียญบท 100% ของห้องนี้กลับเป็นเริ่มต้นด้วย"
                        : "หากไม่ติ๊ก ความคืบหน้า เหรียญรางวัล 100% และคะแนน XP เดิมจะยังคงอยู่ครบ"}
                    </span>
                  </span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsNewChatModalOpen(false)}
                  className="rounded-2xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={confirmStartNewChat}
                  className="cosmo-user-bubble inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-bold text-white"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  เริ่มแชตใหม่เลย
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isProfileEditorOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 sm:items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setIsProfileEditorOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="student-profile-title" className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:p-5">
            <div className="mb-4 flex items-center justify-between"><h2 id="student-profile-title" className="font-bold text-slate-900">แก้ไขโปรไฟล์ของฉัน</h2><button type="button" onClick={() => setIsProfileEditorOpen(false)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="ปิด"><X className="h-4 w-4" /></button></div>
              {authUser && (
                <div className="mb-4 flex items-center gap-3.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-amber-300 bg-amber-100 text-amber-800 shadow-xs">
                    {authUser.avatarData ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={authUser.avatarData} alt={studentProfile.name} className="h-full w-full object-cover" />
                    ) : (
                      <UserRound className="h-7 w-7" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-slate-900">รูปโปรไฟล์นักเรียน</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">รองรับ JPG, PNG, WebP (ครอปสี่เหลี่ยมจัตุรัสอัตโนมัติ)</p>
                    <input
                      ref={studentAvatarInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      onChange={handleSelectStudentAvatar}
                      className="hidden"
                    />
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={savingStudentAvatar}
                        onClick={() => studentAvatarInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        {savingStudentAvatar ? "กำลังบันทึก…" : authUser.avatarData ? "เปลี่ยนรูปโปรไฟล์" : "อัปโหลดรูปโปรไฟล์"}
                      </button>
                      {authUser.avatarData && (
                        <button
                          type="button"
                          disabled={savingStudentAvatar}
                          onClick={() => void saveStudentAvatar("")}
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          ลบรูป
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
              {(canChat || classroomId) && (
                <div className="mb-4">
                  <LessonMedalShelf medals={earnedLessonMedals} compact />
                </div>
              )}
              <label className="mb-3 block text-sm font-medium text-slate-700">ชื่อที่แสดง
                <input value={profileDraft.name} onChange={(event) => setProfileDraft((current) => ({ ...current, name: event.target.value }))} maxLength={120} className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 sm:text-sm" />
              </label>
              <label className="mb-3 block text-sm font-medium text-slate-700">ระดับชั้น
                <select value={profileDraft.gradeLevel} onChange={(event) => setProfileDraft((current) => ({ ...current, gradeLevel: event.target.value }))} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 sm:text-sm">
                  {GRADE_LEVELS.map((grade) => <option key={grade}>{grade}</option>)}
                </select>
              </label>
              <div className="mb-4 space-y-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5">
                <div>
                  <label className="block text-sm font-medium text-slate-700">
                    ความสนใจส่วนตัว <span className="text-xs font-normal text-slate-500">(พี่ LZ จะปรับเรื่องราวโจทย์ให้ตรงใจคุณ)</span>
                    <input
                      value={profileDraft.interests || ""}
                      onChange={(event) => setProfileDraft((current) => ({ ...current, interests: event.target.value }))}
                      maxLength={120}
                      placeholder="เช่น ฟุตบอล, เกม, อวกาศ, ทำอาหาร, ดนตรี"
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 sm:text-sm"
                    />
                  </label>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {INTEREST_PRESETS.map((tag) => {
                      const active = (profileDraft.interests || "").includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setProfileDraft((current) => {
                            const existing = (current.interests || "").split(",").map((s) => s.trim()).filter(Boolean);
                            const nextList = existing.includes(tag)
                              ? existing.filter((item) => item !== tag)
                              : [...existing, tag].slice(0, 3);
                            return { ...current, interests: nextList.join(", ") };
                          })}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                            active
                              ? "border-amber-400 bg-amber-100 text-amber-950"
                              : "border-slate-200 bg-white text-slate-600 hover:border-amber-300 hover:bg-amber-50"
                          }`}
                        >
                          {active ? "✓ " : "+ "}{tag}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {classroomId && (
                  <div className="space-y-2.5 border-t border-slate-200/80 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-indigo-900">
                        Persona บุคลิกผู้เรียน &amp; อาชีพในฝัน
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileEditorOpen(false);
                          setShowPersonaModal(true);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-xs transition hover:bg-indigo-700"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        คุยถาม-ตอบสร้าง Persona กับพี่ LZ
                      </button>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        สรุปบุคลิก &amp; Persona (พี่ LZ ใช้ปรับสไตล์การคุย)
                        <textarea
                          value={personaSummaryDraft}
                          onChange={(e) => setPersonaSummaryDraft(e.target.value)}
                          rows={2}
                          maxLength={300}
                          placeholder="เช่น ชอบเรียนผ่านตัวอย่างเกม เข้าใจเร็วเมื่อค่อย ๆ ไล่ทีละขั้น"
                          className="mt-1 w-full resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-normal outline-none focus:border-indigo-400 sm:text-sm"
                        />
                      </label>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        อาชีพในฝัน
                        <input
                          value={careerDraft}
                          onChange={(e) => setCareerDraft(e.target.value)}
                          maxLength={120}
                          placeholder="เช่น แพทย์, นักพัฒนาเกม, สถาปนิก, วิศวกร AI"
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-indigo-400 sm:text-sm"
                        />
                      </label>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {["แพทย์", "นักพัฒนาเกม", "สถาปนิก", "เจ้าของธุรกิจ", "วิศวกร AI"].map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setCareerDraft(c)}
                            className={`rounded-full border px-2.5 py-1.5 text-[11px] font-bold transition ${
                              careerDraft.trim() === c
                                ? "border-indigo-400 bg-indigo-100 text-indigo-900"
                                : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:bg-indigo-50"
                            }`}
                          >
                            {c}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        สไตล์การอธิบายที่ถนัด
                        <input
                          value={styleDraft}
                          onChange={(e) => setStyleDraft(e.target.value)}
                          maxLength={160}
                          placeholder="เช่น อธิบายสั้นกระชับ ยกตัวอย่างเห็นภาพ"
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-indigo-400 sm:text-sm"
                        />
                      </label>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {["อธิบายสั้นกระชับ", "ยกตัวอย่างเห็นภาพ", "ค่อยๆ ไล่ทีละขั้น"].map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setStyleDraft(s)}
                            className={`rounded-full border px-2.5 py-1.5 text-[11px] font-bold transition ${
                              styleDraft.trim() === s
                                ? "border-teal-400 bg-teal-100 text-teal-900"
                                : "border-slate-200 bg-white text-slate-600 hover:border-teal-300 hover:bg-teal-50"
                            }`}
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
              <button type="button" onClick={saveStudentProfile} className="w-full rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700">บันทึกโปรไฟล์</button>
          </section>
        </div>
      )}

      {progressHubTab && (
        <ProgressHubModal
          initialTab={progressHubTab}
          topics={allTopicEntries}
          achievements={achievements}
          goalItem={goalItem}
          otherRoomsMedals={otherRoomsMedals}
          earnedLessonMedals={earnedLessonMedals}
          comboStreak={comboStreak}
          bestCombo={bestCombo}
          selfSolvedCount={activity.selfSolvedCount}
          bossActive={bossBattle.active}
          canChat={canChat}
          onClose={() => setProgressHubTab(null)}
          onSaveGoalItem={saveGoalItem}
          onOpenPersonaChat={() => setShowPersonaModal(true)}
          onPracticeTopic={(topicLabel) => {
            void sendMessage(`ช่วยทบทวนและตั้งโจทย์ชวนคิดต่อเรื่อง ${topicLabel} ให้หน่อยครับ`, { includePendingImage: false });
          }}
          onStartBoss={startBossBattle}
        />
      )}

      {showPersonaModal && (
        <CareerPersonaModal
          classroomId={classroomId}
          subjectName={config.subjectName}
          goalItem={goalItem}
          apiUrl={API_URL}
          authFetch={authFetch}
          onClose={() => setShowPersonaModal(false)}
          onSaved={(updated, startBonus) => {
            setGoalItem(updated);
            setCareerDraft(updated.dreamCareer || "");
            setStyleDraft(updated.learningStyle || "");
            setPersonaSummaryDraft(updated.personaSummary || "");
            setShowPersonaModal(false);
            setGoalBanner(updated.notice || "บันทึก Persona ประจำตัวเรียบร้อยแล้ว");
            if (startBonus) {
              setLearningMode("BONUS");
              playCorrectChime();
              if (canChat && !isLoading) {
                void sendMessage(
                  `ขอโจทย์ Bonus สายอาชีพ${updated.dreamCareer ? ` (${updated.dreamCareer})` : ""} ที่เชื่อมกับวิชา${config.subjectName} 1 ข้อเลยครับ`,
                  { modeOverride: "BONUS", includePendingImage: false },
                );
              }
            }
          }}
        />
      )}

      {isAssignmentsDrawerOpen && classroomId && (
        <StudentAssignmentsDrawer
          classroomId={classroomId}
          subjectName={config.subjectName}
          apiUrl={API_URL}
          authFetch={authFetch}
          onClose={() => {
            setIsAssignmentsDrawerOpen(false);
            void refreshRoomAssignmentsAndQuota(classroomId);
          }}
          onAskTutorAboutAssignment={(title, description) => {
            setIsAssignmentsDrawerOpen(false);
            const detail = description?.trim() ? ` (${description.trim().slice(0, 180)})` : "";
            void sendMessage(
              `ครูมอบหมายงาน "${title}"${detail} ช่วยชวนคิดและไกด์แนวทางเริ่มต้นทีละขั้นให้หน่อยครับ`,
              { modeOverride: "NORMAL", includePendingImage: false },
            );
          }}
        />
      )}

      {isMasteryCelebrationOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-4" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="mastery-title" className="relative max-h-[92dvh] w-full max-w-md overflow-y-auto overflow-x-hidden rounded-t-3xl bg-white p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center shadow-2xl sm:rounded-3xl sm:p-7">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">{Array.from({ length: 18 }, (_, index) => <span key={index} className="absolute top-0 h-3 w-2 animate-bounce rounded-sm" style={{ left: `${(index * 17) % 100}%`, backgroundColor: ["#6366f1", "#ec4899", "#14b8a6", "#f59e0b"][index % 4], animationDelay: `${(index % 6) * 90}ms` }} />)}</div>
            <div className="relative">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-100 text-4xl shadow-sm ring-4 ring-amber-300">
                <span aria-hidden="true">🏅</span>
              </div>
              <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-extrabold text-amber-950">
                  🏅 {newlyMasteredTopicLabel || "เหรียญบทเรียน 100%"} · 100%
                </span>
              </div>
              <h2 id="mastery-title" className="mt-2.5 text-2xl font-bold text-slate-900">ยอดเยี่ยมมาก {studentProfile.name}!</h2>
              <p className="mt-1.5 text-sm leading-6 text-slate-600">
                {newlyMasteredTopicLabel
                  ? `พิชิตบท "${newlyMasteredTopicLabel}" ครบ 100% แล้ว และได้รับเหรียญบทเรียนนี้ประดับหน้าโปรไฟล์เรียบร้อย!`
                  : "ความเข้าใจของเราเต็ม 100% แล้ว และได้รับเหรียญบทเรียนประดับหน้าโปรไฟล์เรียบร้อย!"}
              </p>
              <button type="button" onClick={() => { setIsMasteryCelebrationOpen(false); setProfileDraft(studentProfile); setIsProfileEditorOpen(true); }} className="mt-5 w-full rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-amber-950 shadow-xs transition hover:bg-amber-400">
                ดูเหรียญรางวัลบนโปรไฟล์
              </button>
              <button type="button" onClick={() => { setIsMasteryCelebrationOpen(false); openNewChatConfirmation(); }} className="mt-2 w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700">เริ่มเรียนรอบใหม่</button>
              <button type="button" onClick={() => setIsMasteryCelebrationOpen(false)} className="mt-1.5 w-full rounded-xl px-4 py-2 text-sm text-slate-500 hover:bg-slate-50">ดูแชทต่อ</button>
            </div>
          </section>
        </div>
      )}

      {isDocumentOpen && (() => {
        const activeDoc = studentDocuments.find((document) => document.id === activeDocumentId);
        const pdfFragment = activeDocumentPage
          ? `#page=${activeDocumentPage}&toolbar=0&navpanes=0&view=FitH`
          : "#toolbar=0&navpanes=0&view=FitH";
        const fullViewHref = activeDoc?.viewUrl
          ? `${activeDoc.viewUrl}${activeDocumentPage ? `#page=${activeDocumentPage}` : ""}`
          : undefined;
        const closeDocumentModal = () => {
          setIsDocumentOpen(false);
          setActiveDocumentPage(null);
        };
        return (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDocumentModal(); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="documents-title" className="flex h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:h-[88dvh] sm:rounded-2xl">
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 sm:px-5 sm:py-3.5">
              <div className="min-w-0">
                <h2 id="documents-title" className="truncate font-bold text-slate-900">เอกสารเสริมจากครู</h2>
                <p className="mt-0.5 truncate text-xs text-slate-500">
                  {activeDoc ? activeDoc.fileName : "เลือกเอกสารเพื่อเปิดอ่านได้ทันที"}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {fullViewHref && (
                  <a
                    href={fullViewHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    <Download className="h-3.5 w-3.5" /> เปิดเต็มจอ
                  </a>
                )}
                <button type="button" onClick={closeDocumentModal} className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100" aria-label="ปิด"><X className="h-4 w-4" /></button>
              </div>
            </header>
            {studentDocuments.length > 1 && (
              <div className="flex shrink-0 flex-wrap gap-1.5 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 sm:px-5">
                {studentDocuments.map((document) => (
                  <button
                    key={document.id}
                    type="button"
                    onClick={() => {
                      setActiveDocumentId(document.id);
                      setActiveDocumentPage(null);
                    }}
                    className={`inline-flex max-w-full items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${activeDocumentId === document.id ? "border-indigo-400 bg-indigo-50 text-indigo-900 shadow-2xs" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}
                  >
                    <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                    <span className="truncate">{document.fileName}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="flex min-h-0 flex-1 flex-col p-3 sm:p-4">
              {documentError && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{documentError}</p>}
              {!documentError && studentDocuments.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-xl bg-indigo-50/60 p-6 text-center text-sm text-indigo-900">
                  ยังไม่มีไฟล์ PDF ที่ครูเพิ่มไว้ในวิชานี้
                </div>
              ) : activeDoc?.viewUrl ? (
                <>
                  <iframe
                    key={`${activeDoc.id}-${activeDocumentPage ?? 0}`}
                    title={activeDoc.fileName || "เอกสารประกอบการเรียน"}
                    src={`${activeDoc.viewUrl}${pdfFragment}`}
                    className="min-h-0 w-full flex-1 rounded-xl border border-slate-200 bg-slate-50"
                  />
                  <p className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600 lg:hidden">
                    <span>หากมือถือไม่แสดงตัวอย่าง PDF</span>
                    <a
                      href={fullViewHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 font-bold text-indigo-600 underline"
                    >
                      เปิดเต็มจอ{activeDocumentPage ? ` (หน้า ${activeDocumentPage})` : ""}
                    </a>
                  </p>
                </>
              ) : activeDoc && loadingDocumentId === activeDoc.id ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50/40 p-6 text-center">
                  <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
                  <p className="mt-3 text-sm font-semibold text-slate-800">กำลังเปิดเอกสาร {activeDoc.fileName}…</p>
                  <p className="mt-1 text-xs text-slate-500">แสดงผลให้อัตโนมัติ ไม่ต้องกดดาวน์โหลด</p>
                </div>
              ) : activeDoc ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-indigo-200 bg-indigo-50/50 p-6 text-center">
                  <FileText className="h-10 w-10 text-indigo-500" />
                  <p className="mt-3 font-semibold text-slate-800">{activeDoc.fileName}</p>
                  <p className="mt-1 text-sm text-slate-500">
                    {documentError ? "ไม่สามารถเปิดเอกสารอัตโนมัติได้ในขณะนี้" : "กำลังเตรียมไฟล์เอกสารสำหรับแสดงผล…"}
                  </p>
                  <button type="button" onClick={() => { void loadDocumentPreview(activeDoc); }} className="mt-4 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700">ลองเปิดเอกสารอีกครั้ง</button>
                </div>
              ) : (
                <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-slate-300 text-sm text-slate-500">เลือกเอกสารที่ต้องการขอดู</div>
              )}
            </div>
          </section>
        </div>
        );
      })()}

      {isTeacherChatOpen && (
        <section
          className="animate-modal-pop fixed inset-0 z-50 flex h-[100dvh] w-full flex-col overflow-hidden bg-white lg:inset-auto lg:bottom-20 lg:right-4 lg:z-40 lg:h-[min(36rem,calc(100dvh-6.5rem))] lg:w-[min(24.5rem,calc(100vw-2rem))] lg:rounded-3xl lg:border lg:border-slate-200 lg:shadow-2xl"
          aria-label={`แชตกับ ${teacherDisplay}`}
          onDragOver={(event) => { event.preventDefault(); setIsTeacherChatDragOver(true); }}
          onDragLeave={(event) => { if (event.currentTarget === event.target) setIsTeacherChatDragOver(false); }}
          onDrop={handleStudentChatDrop}
        >
          {isTeacherChatDragOver && (
            <div className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-blue-400 bg-blue-50/92 text-center text-blue-800 backdrop-blur-xs">
              <UploadCloud className="mb-2 h-9 w-9 text-blue-600" />
              <p className="text-xs font-bold">วางรูปภาพหรือเอกสารเพื่อส่งให้ {teacherDisplay}</p>
            </div>
          )}
          <header className="cosmo-header-glass flex shrink-0 items-center justify-between px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-white lg:py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/15 ring-1 ring-white/40">
                {config.teacherPhotoData ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={config.teacherPhotoData} alt={teacherDisplay} className="h-full w-full object-cover" />
                ) : <UserRound className="h-4 w-4" />}
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold">คุยกับ {teacherDisplay}</h2>
                <p className="truncate text-[11px] text-indigo-200">ผู้สอนประจำวิชา {config.subjectName}</p>
              </div>
            </div>
            <button type="button" onClick={() => setIsTeacherChatOpen(false)} className="rounded-full p-1.5 text-indigo-200 hover:bg-white/10" aria-label="ปิดแชตผู้สอน">
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="flex-1 space-y-2.5 overflow-y-auto bg-indigo-50/40 p-3">
            {teacherMessages.length === 0 && (
              <p className="rounded-2xl bg-white p-3 text-xs leading-5 text-slate-500 shadow-xs">
                ส่งข้อความ รูปภาพ หรือเอกสารเพื่อคุยกับ {teacherDisplay} โดยตรง ข้อความนี้จะส่งถึงผู้สอนตัวจริง ไม่ใช่พี่ LZ
              </p>
            )}
            {teacherMessages.map((message) => {
              const isMe = message.sender === "STUDENT";
              const timeText = formatChatTime(message.createdAt);
              const isPureImage = Boolean(!message.unsent && message.hasAttachment && message.attachmentKind === "IMAGE" && !message.messageText?.trim());
              const isLastOwn = message.id === lastStudentSentMessageId;
              const openMsgMenu = (x: number, y: number) => {
                setStudentMsgActionMenu({
                  message,
                  x: Math.max(8, Math.min(x, window.innerWidth - 205)),
                  y: Math.max(8, Math.min(y, window.innerHeight - 125)),
                });
              };
              return (
                <div
                  key={message.id}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    openMsgMenu(event.clientX, event.clientY);
                  }}
                  className={`group flex w-full items-end gap-1 ${isMe ? "justify-end" : "justify-start"}`}
                >
                  {isMe && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        const rect = event.currentTarget.getBoundingClientRect();
                        openMsgMenu(rect.left - 140, rect.top - 10);
                      }}
                      aria-label="ตัวเลือกข้อความ"
                      title="ยกเลิกส่ง หรือ ลบข้อความ"
                      className="mb-5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 opacity-65 transition hover:bg-indigo-100 hover:text-violet-700 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100"
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <div className={`flex max-w-[82%] flex-col ${isMe ? "items-end" : "items-start"}`}>
                    {message.unsent ? (
                      <div className="rounded-2xl border border-dashed border-slate-300 bg-white/80 px-3 py-1.5 text-xs italic text-slate-400">
                        {isMe ? "คุณยกเลิกส่งข้อความนี้แล้ว" : `${teacherDisplay} ยกเลิกส่งข้อความนี้แล้ว`}
                      </div>
                    ) : isPureImage ? (
                      <div className="overflow-hidden rounded-2xl border border-indigo-200/70 bg-white shadow-xs">
                        {message.attachmentPreviewUrl ? (
                          <button
                            type="button"
                            onClick={() => void openTeacherChatLightbox(message)}
                            className="block transition hover:opacity-95"
                            title="คลิกเพื่อดูรูปขนาดเต็ม"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={message.attachmentPreviewUrl}
                              alt={message.attachmentName || "รูปภาพในแชต"}
                              className="max-h-52 max-w-[220px] object-cover"
                            />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void openTeacherChatLightbox(message)}
                            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-violet-700 hover:bg-indigo-50"
                          >
                            <ImageIcon className="h-4 w-4" /> ดูรูปภาพ
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className={`whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm leading-6 ${isMe ? "cosmo-user-bubble rounded-br-sm text-white" : "rounded-bl-sm bg-white text-slate-800 shadow-xs"}`}>
                        {!isMe && <p className="mb-0.5 text-[10px] opacity-65">{teacherDisplay}</p>}
                        {message.hasAttachment && message.attachmentKind === "IMAGE" && (
                          <button
                            type="button"
                            onClick={() => void openTeacherChatLightbox(message)}
                            className="mb-1.5 block overflow-hidden rounded-xl border border-white/25 transition hover:opacity-95"
                            title="คลิกเพื่อดูรูปขนาดเต็ม"
                          >
                            {message.attachmentPreviewUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={message.attachmentPreviewUrl}
                                alt={message.attachmentName || "รูปภาพในแชต"}
                                className="max-h-48 w-auto rounded-xl object-contain"
                              />
                            ) : (
                              <span className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold">
                                <ImageIcon className="h-4 w-4" /> ดูรูปภาพ
                              </span>
                            )}
                          </button>
                        )}
                        {message.hasAttachment && message.attachmentKind === "DOCUMENT" && (
                          <button
                            type="button"
                            onClick={() => void openTeacherChatAttachment(message.id, message.attachmentName)}
                            className={`mb-1.5 flex items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition ${
                              isMe
                                ? "bg-white/20 text-white hover:bg-white/30"
                                : "border border-indigo-100 bg-indigo-50/80 text-indigo-800 hover:bg-indigo-100"
                            }`}
                          >
                            <FileText className="h-4 w-4 shrink-0" />
                            <span className="max-w-40 truncate">{message.attachmentName || "เอกสารแนบ"}</span>
                            <Download className="h-3.5 w-3.5 shrink-0" />
                          </button>
                        )}
                        {message.messageText && <p>{message.messageText}</p>}
                      </div>
                    )}
                    <div className="mt-0.5 flex items-center gap-1.5 px-1">
                      {timeText && <span className="text-[10px] text-slate-400">{timeText}</span>}
                      {isLastOwn && (
                        message.readAt ? (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-violet-600">
                            <CheckCheck className="h-3 w-3" /> อ่านแล้ว {formatChatTime(message.readAt)}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-400">
                            <Check className="h-3 w-3" /> ส่งแล้ว
                          </span>
                        )
                      )}
                    </div>
                  </div>
                  {!isMe && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        const rect = event.currentTarget.getBoundingClientRect();
                        openMsgMenu(rect.right + 4, rect.top - 10);
                      }}
                      aria-label="ตัวเลือกข้อความ"
                      title="ลบข้อความสำหรับฉัน"
                      className="mb-5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 opacity-65 transition hover:bg-indigo-100 hover:text-violet-700 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100"
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
            {teacherChatError && <p role="alert" className="rounded-xl bg-rose-50 p-2 text-xs text-rose-700">{teacherChatError}</p>}
            <div ref={teacherChatEndRef} />
          </div>

          <div className="border-t border-indigo-100 bg-white">
            {studentChatAttachment && (
              <div className="flex items-center justify-between gap-2 border-b border-indigo-50 bg-indigo-50/45 px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  {studentChatAttachment.kind === "IMAGE" && studentChatAttachment.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={studentChatAttachment.previewUrl} alt="รูปที่จะส่ง" className="h-10 w-10 shrink-0 rounded-xl object-cover ring-1 ring-indigo-200" />
                  ) : (
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
                      <FileText className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-slate-800">{studentChatAttachment.file.name}</p>
                    <p className="text-[10px] text-slate-500">
                      {studentChatAttachment.kind === "IMAGE" ? "รูปภาพพร้อมส่ง" : "เอกสารพร้อมส่ง"} · {(studentChatAttachment.file.size / 1024).toFixed(0)} KB
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStudentChatAttachment(null)}
                  className="rounded-full p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  aria-label="เอาไฟล์แนบออก"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <input
              ref={teacherChatPhotoRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/*"
              capture="environment"
              className="hidden"
              onChange={handleSelectStudentChatPhoto}
            />
            <input
              ref={teacherChatGalleryRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/*"
              className="hidden"
              onChange={handleSelectStudentChatPhoto}
            />
            <input
              ref={teacherChatDocRef}
              type="file"
              accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt,application/pdf"
              className="hidden"
              onChange={handleSelectStudentChatDoc}
            />

            <form onSubmit={(event) => void sendTeacherMessage(event)} className="flex items-center gap-1.5 px-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-2.5 lg:p-2.5">
              <div ref={studentAttachMenuRef} className="relative">
                <button
                  type="button"
                  disabled={isSendingTeacherMessage}
                  onClick={() => setIsStudentAttachMenuOpen((open) => !open)}
                  aria-expanded={isStudentAttachMenuOpen}
                  aria-haspopup="menu"
                  title="ถ่ายรูป เลือกรูป หรือแนบเอกสาร"
                  aria-label="เลือกไฟล์ที่ต้องการส่ง"
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40 ${
                    isStudentAttachMenuOpen
                      ? "cosmo-user-bubble rotate-45 text-white shadow-sm"
                      : "bg-blue-50 text-blue-700 hover:bg-blue-100"
                  }`}
                >
                  <Plus className="h-4 w-4" />
                </button>
                {isStudentAttachMenuOpen && (
                  <div
                    role="menu"
                    className="animate-modal-pop absolute bottom-11 left-0 z-30 w-60 rounded-2xl border border-slate-200 bg-white/98 p-1.5 shadow-2xl backdrop-blur-md"
                  >
                    <p className="px-2.5 py-1 text-[10px] font-bold text-slate-400">ส่งไฟล์ให้ {teacherDisplay}</p>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => { setIsStudentAttachMenuOpen(false); teacherChatPhotoRef.current?.click(); }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-blue-50 hover:text-blue-800"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                        <Camera className="h-3.5 w-3.5" />
                      </span>
                      <span>ถ่ายรูป (กล้อง)</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => { setIsStudentAttachMenuOpen(false); teacherChatGalleryRef.current?.click(); }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-blue-50 hover:text-blue-800"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-700">
                        <ImageIcon className="h-3.5 w-3.5" />
                      </span>
                      <span>เลือกรูปภาพจากเครื่อง</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => { setIsStudentAttachMenuOpen(false); teacherChatDocRef.current?.click(); }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-blue-50 hover:text-blue-800"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                        <Paperclip className="h-3.5 w-3.5" />
                      </span>
                      <span>แนบเอกสาร (PDF/Word/ฯลฯ)</span>
                    </button>
                  </div>
                )}
              </div>
              <input
                value={teacherInput}
                onChange={(event) => setTeacherInput(event.target.value)}
                onPaste={handleStudentChatPaste}
                maxLength={4000}
                placeholder={studentChatAttachment ? "พิมพ์ข้อความเพิ่ม หรือกดส่ง…" : `พิมพ์ข้อความถึง ${teacherDisplay}…`}
                className="min-w-0 flex-1 rounded-full border border-slate-200 px-3 py-2 text-base outline-none focus:border-blue-500 sm:text-sm"
              />
              <button
                type="submit"
                disabled={(!teacherInput.trim() && !studentChatAttachment) || isSendingTeacherMessage}
                className="cosmo-user-bubble flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white disabled:opacity-40"
                aria-label={`ส่งข้อความถึง ${teacherDisplay}`}
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </section>
      )}

      {studentMsgActionMenu && (
        <div
          role="menu"
          style={{ left: studentMsgActionMenu.x, top: studentMsgActionMenu.y }}
          onClick={(event) => event.stopPropagation()}
          className="animate-modal-pop fixed z-50 w-48 rounded-2xl border border-indigo-100 bg-white/98 p-1.5 shadow-2xl backdrop-blur-md"
        >
          {studentMsgActionMenu.message.sender === "STUDENT" && !studentMsgActionMenu.message.unsent && (
            <button
              type="button"
              role="menuitem"
              onClick={() => void unsendStudentChatMessage(studentMsgActionMenu.message)}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-rose-600 transition hover:bg-rose-50"
            >
              <Undo2 className="h-4 w-4" />
              ยกเลิกส่ง (สำหรับทุกคน)
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => void deleteStudentChatMessageForMe(studentMsgActionMenu.message)}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-rose-50 hover:text-rose-700"
          >
            <Trash2 className="h-4 w-4 text-slate-500" />
            ลบสำหรับฉัน
          </button>
        </div>
      )}

      <ChatImageLightbox
        image={teacherChatLightbox}
        onClose={() => setTeacherChatLightbox(null)}
        onDownload={(img) => {
          if (img.messageId) {
            void openTeacherChatAttachment(img.messageId, img.name || "photo.jpg");
          }
        }}
      />

      {/* ปุ่มลอยคุยกับครูแสดงเฉพาะจอใหญ่ (lg+) เพื่อไม่บังช่องพิมพ์บนมือถือ/แท็บเล็ตซึ่งมีปุ่มที่แถบด้านบนแล้ว */}
      {canChat && (
        <button type="button" onClick={() => setIsTeacherChatOpen((open) => !open)} className="cosmo-header-glass fixed bottom-5 right-5 z-30 hidden items-center gap-2 rounded-full px-4 py-3 text-sm font-semibold text-white transition hover:scale-105 lg:flex" aria-label={`เปิดแชตกับ ${teacherDisplay}`}>
          {config.teacherPhotoData ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={config.teacherPhotoData} alt={teacherDisplay} className="h-6 w-6 rounded-full object-cover ring-1 ring-white/50" />
          ) : (
            <MessageCircle className="h-5 w-5 text-sky-300" />
          )}
          <span className="max-w-44 truncate">คุยกับ {teacherDisplay}</span>
          {unreadFromTeacherCount > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-extrabold text-white shadow-sm">
              {unreadFromTeacherCount}
            </span>
          )}
        </button>
      )}

      {isQrScannerOpen && (
        <QrScannerModal
          onClose={() => setIsQrScannerOpen(false)}
          onDetected={(code) => {
            setIsQrScannerOpen(false);
            setJoinCodeInput(code);
            void submitJoinCodeValue(code);
          }}
        />
      )}
    </main>
  );
}
