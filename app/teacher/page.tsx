"use client";

import { ChangeEvent, ClipboardEvent, DragEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowLeft, Award, BarChart3, Bell, BookOpen, Brain, Camera, Check, CheckCheck, ChevronLeft, ChevronRight, ClipboardCheck, ClipboardList, Clock3,
  Download, Eye, FileText, HelpCircle, Image as ImageIcon, Loader2, LogIn, LogOut, MessageCircle, MessageSquareText,
  Mic, MoreHorizontal, Paperclip, PencilLine, Plus, RefreshCw, School, Search, Send, ShieldAlert, ShieldCheck, SlidersHorizontal, Sparkles, Store, Trash2, Undo2, UploadCloud, UserRoundCog, Users, X, Zap,
} from "lucide-react";
import { apiErrorMessage, readJsonSafe } from "@/lib/apiError";
import { API_URL, authFetch, AuthUser, clearAuthSession, formatNameWithPrefix, getAuthToken, getStoredUser, saveAuthSession } from "@/lib/auth";
import { setBackdropSubject } from "@/lib/backdropEvents";
import { formatChatTime, optimizeChatImageFile } from "@/lib/chatMedia";
import { isAllowedChatDocFile, isAllowedChatImageFile, openBlobSafely } from "@/lib/constants";
import { playTeacherNotificationBeep, playTeacherStyleChime } from "@/lib/studySounds";
import type { LightboxImage } from "@/components/ChatImageLightbox";
import { GoalItemArtwork, GoalItemData } from "@/components/GoalItemWidget";
import { LearnZyLoadingCard } from "@/components/LearnZyLoadingCard";
import { LearnZyMascotAvatar, LearnZyMascotFull } from "@/components/LearnZyMascot";
import { RichMarkdown } from "@/components/RichMarkdown";
import type { QuotaStatusData } from "@/components/QuotaStatusBanner";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useFeedback } from "@/components/FeedbackProvider";

const ChatImageLightbox = dynamic(
  () => import("@/components/ChatImageLightbox").then((m) => m.ChatImageLightbox),
  { ssr: false },
);
const TeacherClassroomManager = dynamic(
  () => import("@/components/TeacherClassroomManager").then((m) => m.TeacherClassroomManager),
  { ssr: false },
);
const TeacherAssignmentsTab = dynamic(
  () => import("@/components/TeacherAssignmentsTab").then((m) => m.TeacherAssignmentsTab),
  { ssr: false },
);
const TeacherMarketplaceTab = dynamic(
  () => import("@/components/TeacherMarketplaceTab").then((m) => m.TeacherMarketplaceTab),
  { ssr: false },
);
const TeacherPersonaChatModal = dynamic(
  () => import("@/components/TeacherPersonaChatModal").then((m) => m.TeacherPersonaChatModal),
  { ssr: false },
);

const TEACHER_CLASSROOM_KEY = "learnzy-teacher-classroom-id-v1";
const TITLE_PREFIX_PRESETS = ["นาย", "นาง", "นางสาว", "Mr.", "Ms.", "Mrs.", "ดร.", "ครู", "อาจารย์"];
const TEACHER_PERSONA_PRESETS = [
  "อธิบายเห็นภาพด้วยตัวอย่างใกล้ตัว",
  "เน้นตั้งคำถามย่อยทีละขั้น",
  "เป็นกันเอง สนุก มีมุกเล็กน้อย",
  "เน้นเหตุผลและลำดับขั้นตอนชัดเจน",
  "ให้กำลังใจบ่อย ไม่เร่งรีบ",
  "เชื่อมโยงโจทย์กับการใช้งานจริง",
];
const PDPA_CHAT_LOCK_NOTICE = "ตามนโยบาย PDPA ข้อ 5.2 ผู้ดูแลระบบไม่สามารถเปิดดูแชตส่วนตัวของนักเรียนได้ (สงวนสิทธิ์เฉพาะครูประจำวิชา)";

interface TeachingStyle {
  id: number;
  presetKey: string;
  name: string;
  instructions: string;
  active: boolean;
}

interface CourseDocument { id: number; fileName: string; uploadedAt: string; chunkCount?: number; vectorCount?: number }
interface TeacherConfig { personas: TeachingStyle[]; subjectName: string }

interface SchoolProfile {
  classroomId?: number;
  schoolName: string;
  subjectName: string;
  schoolSubjects: string;
  gradeLevel: string;
  roomName: string;
  customRules: string;
  personaTone: string;
  teacherName: string;
  teacherBio: string;
  teacherAvatarData: string;
  schoolScope: string;
  lessonScope: string;
  learningObjectives: string;
  curriculumReference: string;
  coreProblemSet?: string;
  scaffoldingLevel?: number;
}

interface TeacherClassroom {
  id: number;
  subjectName: string;
  gradeLevel: string;
  roomName: string;
  schoolName?: string;
  teacherName?: string;
  ownerTeacherId?: number | null;
  scaffoldingLevel?: number;
  joinCode?: string;
  locked?: boolean;
}

interface TranscriptMessage {
  id: number;
  role: "user" | "assistant" | string;
  content: string;
  hasImage?: boolean;
  routingTier?: string;
  questionPivoted?: boolean;
  topicKey?: string;
  createdAt?: string;
}

interface HintEvent { topic?: string; level?: number; at?: string }
interface RiskEventItem {
  at?: string;
  turnScore?: number;
  scoreBefore?: number;
  scoreAfter?: number;
  level?: string;
  type?: "RISK" | "DECAY" | string;
  aiFlag?: string;
  snippet?: string;
  reasons?: string[];
}

interface EngagementItem {
  id: number;
  studentId?: number | null;
  studentCode?: string;
  interests?: string;
  avatarData?: string;
  classroomId: number;
  studentName: string;
  gradeLevel: string;
  pasteCount: number;
  editCount: number;
  deleteCount?: number;
  answerCount: number;
  tabSwitchCount?: number;
  activeSeconds: number;
  hintRequestCount?: number;
  cheatAlertCount?: number;
  selfSolvedCount?: number;
  riskScore?: number;
  peakRiskScore?: number;
  riskLevel?: "LOW" | "MEDIUM" | "HIGH" | string;
  riskFlags?: string[];
  riskEvents?: RiskEventItem[];
  hintSequence?: HintEvent[];
  weaknessSummary?: string;
  updatedAt: string;
  progressByTopic?: Record<string, number>;
}

interface ClassroomSummaryData {
  classroomId: number | null;
  subjectName: string;
  scaffoldingLevel: number;
  totalStudents: number;
  averageActiveMinutes: number;
  overallProgressPercent: number;
  averageRiskScore: number;
  riskDistribution: { HIGH: number; MEDIUM: number; LOW: number };
  totalHintsRequested: number;
  totalSelfSolved: number;
  totalCheatAlerts: number;
  selfSolveRatePercent: number;
  selfSolveTargetPercent?: number;
  weeklyRetentionPercent: number;
  averageGoalStage: number;
  totalBonusSolved?: number;
  studentsWithCareerPersona?: number;
  topicOverview: Array<{ topicKey: string; averageProgress: number; studentCount: number }>;
  topMisconceptions?: Array<{ topicKey: string; label: string; averageProgress: number; studentCount: number }>;
  aiCostEstimate?: {
    totalTokens: number;
    cachedTokens: number;
    faqCacheHits: number;
    contextCacheHits: number;
    cacheHitRatePercent: number;
    totalEstimatedThb: number;
    estimatedThbPerStudent: number;
    targetBudgetThbPerStudent: number;
    withinBudget: boolean;
  };
  ethicsNotice?: string;
  zeroPiiEnabled?: boolean;
  aiMetrics: {
    simpleRoutedCount: number;
    standardRoutedCount: number;
    complexRoutedCount: number;
    contextCacheHits: number;
    contextCacheMisses: number;
    embeddingCacheEntries: number;
    faqCacheHits: number;
    totalPromptTokens?: number;
    totalOutputTokens?: number;
    totalCachedTokens?: number;
  };
}

const PROGRESS_TOPIC_LABELS: Record<string, string> = {
  "general-math": "คณิตศาสตร์ทั่วไป", "quadratic-equations": "สมการกำลังสอง", trigonometry: "ตรีโกณมิติ",
  exponents: "เลขยกกำลัง", "geometric-sequences": "ลำดับเรขาคณิต", "arithmetic-sequences": "ลำดับเลขคณิต",
  sequences: "ลำดับและอนุกรม", fractions: "เศษส่วน", percentages: "ร้อยละและเปอร์เซ็นต์",
  multiplication: "การคูณ", division: "การหาร", "linear-equations": "สมการ", geometry: "เรขาคณิต",
  probability: "ความน่าจะเป็น", statistics: "สถิติ", calculus: "แคลคูลัส", logarithms: "ลอการิทึม",
  roots: "รากที่สองและกรณฑ์", integers: "จำนวนเต็ม", decimals: "ทศนิยม",
  "ratio-proportion": "อัตราส่วนและสัดส่วน", algebra: "พีชคณิต", "addition-subtraction": "การบวกและการลบ",
};

interface StudentQuotaRow {
  studentId: number;
  studentName: string;
  coreTurnsUsed: number;
  bonusTurnsUsed: number;
  totalUsed: number;
  studentLimit: number;
  extraReserveApproved: number;
  percent: number;
  warning80: boolean;
  bonusLockedByReserve: boolean;
  reviewModeOnly: boolean;
}

interface TeacherQuotaState {
  classroomStatus: QuotaStatusData;
  students: StudentQuotaRow[];
}

interface InboxMessage {
  id: number;
  studentId?: number | null;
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

const emptySchoolProfile: SchoolProfile = {
  schoolName: "", subjectName: "คณิตศาสตร์", schoolSubjects: "คณิตศาสตร์", gradeLevel: "ม.5", roomName: "",
  customRules: "", personaTone: "เป็นกันเอง ชวนคิด และให้กำลังใจ", teacherName: "ครูประจำวิชา",
  teacherBio: "", teacherAvatarData: "", schoolScope: "ตอบเฉพาะรายวิชาที่กำหนด ไม่เก็บข้อมูลส่วนตัวเกินความจำเป็น",
  lessonScope: "", learningObjectives: "", curriculumReference: "", scaffoldingLevel: 2,
};

const CHARACTER_PRESETS = [
  { key: "calm", name: "ครูใจเย็น", instructions: "พูดใจเย็น ให้กำลังใจ อธิบายสั้น ๆ ทีละแนวคิด ถามให้นักเรียนลองคิดก่อนให้คำใบ้", description: "ค่อย ๆ อธิบายทีละแนวคิดและให้เวลาคิด", color: "from-sky-100 to-blue-50" },
  { key: "gamer", name: "โค้ชเกมเมอร์", instructions: "ใช้ภาษาสนุกเหมือนโค้ชเกม ชวนทำภารกิจทีละด่าน ชมความพยายาม ไม่เฉลยแทนนักเรียน", description: "เปลี่ยนบทเรียนเป็นภารกิจทีละด่าน", color: "from-violet-100 to-fuchsia-50" },
  { key: "explorer", name: "นักสำรวจ", instructions: "ชวนตั้งข้อสังเกตและค้นหารูปแบบ ใช้คำถามปลายเปิด เชื่อมกับการสำรวจสิ่งรอบตัว", description: "ชวนสังเกต ตั้งคำถาม และค้นพบคำตอบ", color: "from-emerald-100 to-lime-50" },
  { key: "mentor", name: "พี่เลี้ยงแสนเป็นกันเอง", instructions: "คุยเป็นมิตร ไม่ตัดสินเมื่อตอบผิด แบ่งคำถามให้เล็กลงและค่อย ๆ เพิ่มความช่วยเหลือ", description: "เป็นมิตร รับฟัง และช่วยแบ่งโจทย์ให้เล็กลง", color: "from-pink-100 to-rose-50" },
  { key: "storyteller", name: "นักเล่าเรื่อง", instructions: "อธิบายแนวคิดด้วยเรื่องสั้นหรือสถานการณ์ใกล้ตัว เมื่อเกี่ยวข้อง แล้วถามให้นักเรียนสรุปด้วยคำของตัวเอง", description: "เล่าผ่านเรื่องใกล้ตัวเมื่อช่วยให้เข้าใจ", color: "from-orange-100 to-amber-50" },
  { key: "experimenter", name: "ครูนักทดลอง", instructions: "ชวนคาดเดา ทดลองแทนค่า และสังเกตผลก่อนสรุป หลีกเลี่ยงการบอกข้อสรุปล่วงหน้า", description: "ชวนคาดเดา ทดลอง และสังเกตผล", color: "from-cyan-100 to-teal-50" },
  { key: "logic", name: "โค้ชตรรกะ", instructions: "ชวนเรียงเหตุผลเป็นลำดับ ถามทีละข้อและให้นักเรียนอธิบายว่าทำไมจึงเลือกแนวทางนั้น", description: "เรียงเหตุผลเป็นขั้นและถามถึงที่มาของคำตอบ", color: "from-amber-100 to-yellow-50" },
  { key: "positive", name: "ครูพลังบวก", instructions: "ใช้คำชมอย่างจริงใจ เน้นความก้าวหน้าและความพยายาม ช่วยหาขั้นเล็ก ๆ ถัดไปเมื่อนักเรียนติดขัด", description: "ให้กำลังใจและมองเห็นพัฒนาการทุกก้าว", color: "from-rose-100 to-orange-50" },
];

const SCAFFOLDING_OPTIONS = [
  { level: 1, title: "ระดับ 1 · ถามนำอย่างเดียว (เข้มงวด)", desc: "ใช้คำถามปลายเปิดให้นักเรียนสังเกตและเสนอแนวทางเองทั้งหมด ไม่ยกตัวอย่างใกล้เคียง" },
  { level: 2, title: "ระดับ 2 · ถามนำ + ตัวอย่างคู่เทียบ (สมดุล)", desc: "ถามให้นักเรียนลองคิดก่อน แล้วจึงยกตัวอย่างตัวเลขง่าย ๆ เทียบเมื่อติดขัด" },
  { level: 3, title: "ระดับ 3 · ชี้จุดผิด + ใบ้เจาะจง (ดูแลใกล้ชิด)", desc: "ช่วยชี้ตำแหน่งแนวคิดที่คลาดเคลื่อนและแตกขั้นตอนย่อย แต่ยังคงไม่เฉลยคำตอบสุดท้าย" },
];

function topicLabel(key: string, subjectFallback?: string) {
  if (key === "general-subject") return subjectFallback || "ภาพรวมรายวิชา";
  return PROGRESS_TOPIC_LABELS[key] || (key.startsWith("lesson-") ? key.slice(7).replace(/-/g, " ") : key);
}

const playNotificationBeep = playTeacherNotificationBeep;
const playStyleSelectChime = playTeacherStyleChime;

export default function TeacherPage() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [styles, setStyles] = useState<TeachingStyle[]>([]);
  const [courseDocuments, setCourseDocuments] = useState<CourseDocument[]>([]);
  const [subjectName, setSubjectName] = useState("คณิตศาสตร์");
  const [school, setSchool] = useState<SchoolProfile>(emptySchoolProfile);
  const [scaffoldingLevel, setScaffoldingLevel] = useState<number>(2);
  const [customRulesDraft, setCustomRulesDraft] = useState("");
  const [coreProblemSetDraft, setCoreProblemSetDraft] = useState("");
  const [savingScaffolding, setSavingScaffolding] = useState(false);
  const [engagement, setEngagement] = useState<EngagementItem[]>([]);
  const [goalItems, setGoalItems] = useState<GoalItemData[]>([]);
  const [classSummary, setClassSummary] = useState<ClassroomSummaryData | null>(null);
  const [aiClassSummaryText, setAiClassSummaryText] = useState("");
  const [loadingAiClassSummary, setLoadingAiClassSummary] = useState(false);
  const [analyzingStudentId, setAnalyzingStudentId] = useState<number | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [mobileShowStudentDetail, setMobileShowStudentDetail] = useState(false);
  const [studentSearch, setStudentSearch] = useState("");
  const [showTranscript, setShowTranscript] = useState(false);
  const [riskTimelineFilter, setRiskTimelineFilter] = useState<"ALL" | "RISK">("ALL");
  const [transcriptMessages, setTranscriptMessages] = useState<TranscriptMessage[]>([]);
  const [loadingTranscript, setLoadingTranscript] = useState(false);
  const [transcriptPdpaBlocked, setTranscriptPdpaBlocked] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [oralQuizModal, setOralQuizModal] = useState<{ studentName: string; subjectName: string; content: string; generatedByAi: boolean } | null>(null);
  const [loadingOralQuizId, setLoadingOralQuizId] = useState<number | null>(null);
  const [inbox, setInbox] = useState<InboxMessage[]>([]);
  const [inboxPdpaBlocked, setInboxPdpaBlocked] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [chatAttachment, setChatAttachment] = useState<{ file: File; kind: "IMAGE" | "DOCUMENT"; previewUrl?: string } | null>(null);
  const [isAttachMenuOpen, setIsAttachMenuOpen] = useState(false);
  const [loadingCourseDocAttach, setLoadingCourseDocAttach] = useState<number | null>(null);
  const [sendingChatReply, setSendingChatReply] = useState(false);
  const [activeChatStudent, setActiveChatStudent] = useState<string>("");
  const [chatContextMenu, setChatContextMenu] = useState<{
    studentName: string;
    isUnread: boolean;
    x: number;
    y: number;
  } | null>(null);
  const [messageActionMenu, setMessageActionMenu] = useState<{
    message: InboxMessage;
    x: number;
    y: number;
  } | null>(null);
  const [lightboxImage, setLightboxImage] = useState<LightboxImage | null>(null);
  const [isChatDragOver, setIsChatDragOver] = useState(false);
  const [incomingToast, setIncomingToast] = useState<{ id: number; studentName: string; messageText: string } | null>(null);
  const [classroomId, setClassroomId] = useState<number | null>(null);
  const [classrooms, setClassrooms] = useState<TeacherClassroom[]>([]);
  const [pendingJoinRequestCount, setPendingJoinRequestCount] = useState(0);
  const [selectedStyleId, setSelectedStyleId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<"chat" | "overview" | "assignments" | "classroom" | "students" | "ai" | "marketplace" | "profile">("overview");
  const [teacherQuota, setTeacherQuota] = useState<TeacherQuotaState | null>(null);
  const [approvingStudentId, setApprovingStudentId] = useState<number | null>(null);
  const [profilePrefix, setProfilePrefix] = useState("");
  const [profileDisplayName, setProfileDisplayName] = useState("");
  const [profileTeacherPersona, setProfileTeacherPersona] = useState("");
  const [showTeacherPersonaChat, setShowTeacherPersonaChat] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [isStylePickerOpen, setIsStylePickerOpen] = useState(false);
  const [pickingStyleId, setPickingStyleId] = useState<number | null>(null);
  const [styleSwapKey, setStyleSwapKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isDocumentsLoading, setIsDocumentsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number; fileName: string } | null>(null);
  const [editingDocId, setEditingDocId] = useState<number | null>(null);
  const [editingDocName, setEditingDocName] = useState("");
  const [savingDocId, setSavingDocId] = useState<number | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<number | null>(null);
  const [replacingDocId, setReplacingDocId] = useState<number | null>(null);
  const [reindexingDocId, setReindexingDocId] = useState<number | null>(null);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [error, setErrorState] = useState("");
  const feedback = useFeedback();
  const setError = useCallback((msg: string) => {
    setErrorState(msg);
    if (msg.trim()) feedback.error(msg);
  }, [feedback]);
  const setNotice = useCallback((msg: string) => {
    if (msg.trim()) feedback.success(msg);
  }, [feedback]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceFileInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetDocRef = useRef<CourseDocument | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const chatPhotoInputRef = useRef<HTMLInputElement>(null);
  const chatGalleryInputRef = useRef<HTMLInputElement>(null);
  const chatDocInputRef = useRef<HTMLInputElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);
  const mobileMoreRef = useRef<HTMLDivElement>(null);
  const knownInboxIdsRef = useRef<Set<number>>(new Set());
  const inboxSeededRoomRef = useRef<number | null>(null);
  const isInboxOpenRef = useRef(false);
  const activeChatStudentRef = useRef("");
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => { isInboxOpenRef.current = activeTab === "chat"; }, [activeTab]);
  useEffect(() => { activeChatStudentRef.current = activeChatStudent; }, [activeChatStudent]);
  useEffect(() => {
    if (!mobileMoreOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (mobileMoreRef.current && !mobileMoreRef.current.contains(event.target as Node)) {
        setMobileMoreOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileMoreOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileMoreOpen]);

  const teacherAvatarData = authUser?.avatarData || "";
  const teacherFormattedName = formatNameWithPrefix(authUser, authUser?.displayName || "ครูประจำวิชา");
  const activeClassroom = classrooms.find((room) => room.id === classroomId) || null;
  const canReplyInRoom = Boolean(
    authUser && activeClassroom && (
      activeClassroom.ownerTeacherId != null
        ? activeClassroom.ownerTeacherId === authUser.id
        : authUser.role === "TEACHER"
    ),
  );

  const openProfileTab = () => {
    setProfilePrefix(authUser?.titlePrefix || "");
    setProfileDisplayName(authUser?.displayName || "");
    setProfileTeacherPersona(authUser?.teacherPersona || "");
    setActiveTab("profile");
    setError("");
    setNotice("");
  };

  const toggleTeacherPersonaPreset = (preset: string) => {
    setProfileTeacherPersona((prev) => {
      const parts = prev.split(",").map((item) => item.trim()).filter(Boolean);
      const exists = parts.includes(preset);
      const next = exists ? parts.filter((item) => item !== preset) : [...parts, preset];
      return next.join(", ").slice(0, 500);
    });
  };

  const isTeacherAuthorized = Boolean(authUser && (authUser.role === "TEACHER" || authUser.role === "ADMIN"));
  const isAdminRole = authUser?.role === "ADMIN";
  const classroomIdRef = useRef<number | null>(classroomId);
  useEffect(() => { classroomIdRef.current = classroomId; }, [classroomId]);
  const dashboardSeqRef = useRef(0);
  const transcriptSeqRef = useRef(0);

  const resetRoomViewState = useCallback(() => {
    setInbox([]);
    setInboxPdpaBlocked(false);
    setEngagement([]);
    setSelectedStudentId(null);
    setStudentSearch("");
    setShowTranscript(false);
    setTranscriptMessages([]);
    setTranscriptPdpaBlocked(false);
    setActiveChatStudent("");
    setChatAttachment(null);
    setClassSummary(null);
    setTeacherQuota(null);
    setOralQuizModal(null);
    setEditingDocId(null);
    setAiClassSummaryText("");
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(async () => {
      const stored = getStoredUser();
      const token = getAuthToken();
      if (!token) {
        if (!cancelled) setAuthChecked(true);
        return;
      }
      if (stored && !cancelled) setAuthUser(stored);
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
        if (!cancelled) {
          setAuthUser(me);
          if (token) saveAuthSession(token, me);
        }
      } catch {
        // ignore
      } finally {
        if (!cancelled) setAuthChecked(true);
      }
    });
    return () => { cancelled = true; };
  }, []);

  const loadStyles = useCallback(async () => {
    if (!isTeacherAuthorized) return;
    if (!classroomId) {
      setStyles([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const response = await authFetch(`${API_URL}/teacher/personas?classroomId=${classroomId}`);
      const data = (await response.json()) as TeacherConfig & { message?: string; error?: string };
      if (!response.ok) throw new Error(data.message || data.error || "โหลดข้อมูลสไตล์การสอนไม่สำเร็จ");
      const presets = (data.personas || []).filter((style) => CHARACTER_PRESETS.some((preset) => preset.key === style.presetKey));
      setStyles(presets);
      setSubjectName(data.subjectName || "คณิตศาสตร์");
      const activeStyle = presets.find((style) => style.active);
      setSelectedStyleId((current) => activeStyle?.id ?? (presets.some((style) => style.id === current) ? current : presets[0]?.id ?? null));
    } finally {
      setIsLoading(false);
    }
  }, [classroomId, isTeacherAuthorized]);

  const loadCourseDocuments = useCallback(async () => {
    if (!isTeacherAuthorized || !classroomId) {
      setCourseDocuments([]);
      setIsDocumentsLoading(false);
      return;
    }
    setIsDocumentsLoading(true);
    try {
      const response = await authFetch(`${API_URL}/teacher/materials?classroomId=${classroomId}`);
      if (!response.ok) {
        const err = await readJsonSafe<{ message?: string; error?: string }>(response);
        throw new Error(err.message || err.error || "โหลดเอกสารรายวิชาไม่สำเร็จ");
      }
      const data = (await response.json().catch(() => [])) as CourseDocument[];
      setCourseDocuments(Array.isArray(data) ? data : []);
    } finally {
      setIsDocumentsLoading(false);
    }
  }, [classroomId, isTeacherAuthorized]);

  useEffect(() => {
    if (!classroomId || !isTeacherAuthorized) return;
    let cancelled = false;
    void Promise.resolve().then(() => loadStyles()).catch((cause: unknown) => {
      if (!cancelled) setError(apiErrorMessage(cause, "โหลดสไตล์การสอนไม่สำเร็จ", API_URL));
    });
    return () => { cancelled = true; };
  }, [classroomId, isTeacherAuthorized, loadStyles, setError]);

  useEffect(() => {
    if (!isTeacherAuthorized) return;
    void Promise.resolve().then(() => loadCourseDocuments()).catch((cause: unknown) => {
      setError(apiErrorMessage(cause, "โหลดเอกสารรายวิชาไม่สำเร็จ", API_URL));
    });
  }, [isTeacherAuthorized, loadCourseDocuments, setError]);

  const loadAnalyticsAndGoals = useCallback(async (roomId: number | null) => {
    if (!isTeacherAuthorized) return;
    const query = roomId ? `?classroomId=${roomId}` : "";
    const [summaryRes, goalRes, quotaRes] = await Promise.all([
      authFetch(`${API_URL}/teacher/analytics/classroom-summary${query}`),
      authFetch(`${API_URL}/teacher/goal-items${query}`),
      roomId ? authFetch(`${API_URL}/teacher/quota?classroomId=${roomId}`) : Promise.resolve(null),
    ]);
    if (summaryRes.ok) {
      const summaryData = (await summaryRes.json()) as ClassroomSummaryData;
      setClassSummary(summaryData);
    }
    if (goalRes.ok) {
      setGoalItems((await goalRes.json()) as GoalItemData[]);
    }
    if (quotaRes && quotaRes.ok) {
      const quotaData = await readJsonSafe<TeacherQuotaState>(quotaRes);
      if (quotaData.classroomStatus) {
        setTeacherQuota({
          classroomStatus: quotaData.classroomStatus,
          students: Array.isArray(quotaData.students) ? quotaData.students : [],
        });
      }
    } else if (!roomId) {
      setTeacherQuota(null);
    }
  }, [isTeacherAuthorized]);

  const handleApproveStudentQuota = async (studentId: number, studentName: string) => {
    if (!classroomId || approvingStudentId === studentId) return;
    setApprovingStudentId(studentId);
    setError("");
    try {
      const res = await authFetch(`${API_URL}/teacher/quota/approve-reserve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classroomId, studentId, extraTurns: 5 }),
      });
      const updatedRow = await readJsonSafe<StudentQuotaRow & { message?: string; error?: string }>(res);
      if (!res.ok || typeof updatedRow.studentId !== "number") {
        throw new Error(updatedRow.message || updatedRow.error || "อนุมัติโควตาเสริมไม่สำเร็จ");
      }
      const nextRow = updatedRow as StudentQuotaRow;
      setTeacherQuota((prev) => (prev ? {
        ...prev,
        students: prev.students.map((row) => (row.studentId === studentId ? nextRow : row)),
      } : prev));
      setNotice(`อนุมัติโควตาเสริม +5 รอบให้ "${studentName}" เรียบร้อยแล้ว`);
    } catch (cause) {
      setError(apiErrorMessage(cause, "อนุมัติโควตาเสริมไม่สำเร็จ", API_URL));
    } finally {
      setApprovingStudentId(null);
    }
  };

  const applyInboxSnapshot = useCallback((rawMessages: InboxMessage[], roomKey: number | null) => {
    const clean = rawMessages.filter((m) => !(m.messageText || "").startsWith("ขอเปิดดูเอกสารประกอบการเรียน:"));
    setInbox(clean);

    if (inboxSeededRoomRef.current !== roomKey) {
      inboxSeededRoomRef.current = roomKey;
      knownInboxIdsRef.current = new Set(clean.map((m) => m.id));
      return;
    }

    const newlyArrivedStudentMsgs: InboxMessage[] = [];
    for (const msg of clean) {
      if (!knownInboxIdsRef.current.has(msg.id)) {
        knownInboxIdsRef.current.add(msg.id);
        if (msg.sender === "STUDENT" && !msg.unsent) {
          newlyArrivedStudentMsgs.push(msg);
        }
      }
    }

    if (newlyArrivedStudentMsgs.length > 0) {
      const latest = newlyArrivedStudentMsgs[newlyArrivedStudentMsgs.length - 1];
      const viewingLatest = isInboxOpenRef.current && activeChatStudentRef.current === latest.studentName;
      if (viewingLatest) {
        const nowIso = new Date().toISOString();
        setInbox((cur) => cur.map((m) => (
          m.studentName === latest.studentName && m.sender === "STUDENT" && !m.unsent && !m.readAt
            ? { ...m, readAt: nowIso }
            : m
        )));
        void authFetch(`${API_URL}/teacher-chat/read`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ classroomId: roomKey, studentName: latest.studentName, markUnread: false }),
        }).catch(() => undefined);
      } else {
        const previewBody = latest.messageText?.trim()
          || (latest.attachmentKind === "IMAGE" ? "📷 ส่งรูปภาพ" : latest.attachmentName ? `📎 ${latest.attachmentName}` : "ส่งข้อความใหม่");
        setIncomingToast({ id: latest.id, studentName: latest.studentName, messageText: previewBody });
        playNotificationBeep();
      }
    }
  }, []);

  useEffect(() => {
    if (!incomingToast) return;
    const timer = window.setTimeout(() => setIncomingToast(null), 7_000);
    return () => window.clearTimeout(timer);
  }, [incomingToast]);

  const loadSchoolDashboard = useCallback(async (preferredClassroomId?: number) => {
    if (!isTeacherAuthorized) return;
    const seq = ++dashboardSeqRef.current;
    let selectedClassroomId = classroomIdRef.current;
    const classroomResponse = await authFetch(`${API_URL}/teacher/classrooms`);
    if (seq !== dashboardSeqRef.current) return;
    if (classroomResponse.ok) {
      const classroomData = (await classroomResponse.json().catch(() => [])) as TeacherClassroom[];
      if (seq !== dashboardSeqRef.current) return;
      setClassrooms(classroomData);
      let savedId = 0;
      try { savedId = Number(window.localStorage.getItem(TEACHER_CLASSROOM_KEY)); } catch { /* ignore */ }
      const id = preferredClassroomId && classroomData.some((room) => room.id === preferredClassroomId)
        ? preferredClassroomId
        : classroomData.some((room) => room.id === selectedClassroomId) ? selectedClassroomId
          : classroomData.some((room) => room.id === savedId) ? savedId : classroomData[0]?.id ?? null;
      setClassroomId(id);
      classroomIdRef.current = id;
      if (id) {
        try { window.localStorage.setItem(TEACHER_CLASSROOM_KEY, String(id)); } catch { /* ignore */ }
      }
      selectedClassroomId = id;
    }
    if (selectedClassroomId) {
      const [schoolResponse, engagementResponse, inboxResponse] = await Promise.all([
        authFetch(`${API_URL}/teacher/school?classroomId=${selectedClassroomId}`),
        authFetch(`${API_URL}/teacher/engagement?classroomId=${selectedClassroomId}`),
        isAdminRole ? Promise.resolve(null) : authFetch(`${API_URL}/teacher/inbox?classroomId=${selectedClassroomId}`),
        loadAnalyticsAndGoals(selectedClassroomId),
      ]);
      if (seq !== dashboardSeqRef.current) return;
      if (schoolResponse.ok) {
        const data = await readJsonSafe<SchoolProfile>(schoolResponse);
        setSchool({ ...emptySchoolProfile, ...data, teacherName: data.teacherName?.trim() || emptySchoolProfile.teacherName });
        setSubjectName(data.subjectName || "คณิตศาสตร์");
        setScaffoldingLevel(data.scaffoldingLevel || 2);
        setCustomRulesDraft(data.customRules || "");
        setCoreProblemSetDraft(data.coreProblemSet || "");
      }
      if (engagementResponse.ok) {
        setEngagement((await engagementResponse.json().catch(() => [])) as EngagementItem[]);
      }
      if (inboxResponse) {
        if (inboxResponse.status === 403) {
          setInboxPdpaBlocked(true);
          applyInboxSnapshot([], selectedClassroomId);
        } else if (inboxResponse.ok) {
          setInboxPdpaBlocked(false);
          applyInboxSnapshot((await inboxResponse.json().catch(() => [])) as InboxMessage[], selectedClassroomId);
        }
      } else {
        setInboxPdpaBlocked(false);
        applyInboxSnapshot([], selectedClassroomId);
      }
    } else {
      setEngagement([]);
      setInboxPdpaBlocked(false);
      applyInboxSnapshot([], null);
      if (seq === dashboardSeqRef.current) {
        await loadAnalyticsAndGoals(null);
        setStyles([]);
        setIsLoading(false);
      }
    }
  }, [isTeacherAuthorized, isAdminRole, loadAnalyticsAndGoals, applyInboxSnapshot]);

  const refreshLiveTeacherData = useCallback(async () => {
    if (!isTeacherAuthorized) return;
    if (typeof document !== "undefined" && document.hidden) return;
    const activeRoomId = classroomIdRef.current;
    if (!activeRoomId) return;
    const [engagementResponse] = await Promise.all([
      authFetch(`${API_URL}/teacher/engagement?classroomId=${activeRoomId}`),
      loadAnalyticsAndGoals(activeRoomId),
    ]);
    if (activeRoomId !== classroomIdRef.current) return;
    if (engagementResponse.status === 401) {
      clearAuthSession();
      setAuthUser(null);
      return;
    }
    if (engagementResponse.ok) setEngagement((await engagementResponse.json().catch(() => [])) as EngagementItem[]);
  }, [isTeacherAuthorized, loadAnalyticsAndGoals]);

  useEffect(() => {
    if (!isTeacherAuthorized) return;
    let cancelled = false;
    void Promise.resolve().then(() => loadSchoolDashboard()).catch((cause: unknown) => {
      if (!cancelled) {
        setError(apiErrorMessage(cause, "โหลดข้อมูลครูไม่ได้", API_URL));
        setIsLoading(false);
      }
    });
    const timer = window.setInterval(() => { void refreshLiveTeacherData().catch(() => undefined); }, 30_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [isTeacherAuthorized, loadSchoolDashboard, refreshLiveTeacherData, setError]);

  // ตรวจจับข้อความใหม่ + คำขอเข้าห้องเรียน (หยุดเมื่อพับแท็บ + ลดความถี่ไม่แย่ง CPU บนเซิร์ฟเวอร์)
  useEffect(() => {
    if (!isTeacherAuthorized || !classroomId) return;
    let cancelled = false;
    const roomIdAtMount = classroomId;
    const pollInbox = () => {
      if (isAdminRole || inboxPdpaBlocked) return;
      if (typeof document !== "undefined" && document.hidden) return;
      void authFetch(`${API_URL}/teacher/inbox?classroomId=${roomIdAtMount}`)
        .then(async (res) => {
          if (cancelled || classroomIdRef.current !== roomIdAtMount) return;
          if (res.status === 401) {
            cancelled = true;
            clearAuthSession();
            setAuthUser(null);
            return;
          }
          if (res.status === 403) {
            setInboxPdpaBlocked(true);
            applyInboxSnapshot([], roomIdAtMount);
            return;
          }
          if (res.ok) {
            applyInboxSnapshot((await res.json().catch(() => [])) as InboxMessage[], roomIdAtMount);
          }
        })
        .catch(() => undefined);
    };
    const pollPendingRequests = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (activeTab === "classroom") return;
      void authFetch(`${API_URL}/teacher/classrooms/${roomIdAtMount}/students`)
        .then(async (res) => {
          if (cancelled || classroomIdRef.current !== roomIdAtMount) return;
          if (res.status === 401) {
            cancelled = true;
            clearAuthSession();
            setAuthUser(null);
            return;
          }
          if (!res.ok) return;
          const data = await readJsonSafe<{ pendingRequests?: unknown[] }>(res);
          setPendingJoinRequestCount(Array.isArray(data.pendingRequests) ? data.pendingRequests.length : 0);
        })
        .catch(() => undefined);
    };
    const inboxTimer = window.setInterval(pollInbox, activeTab === "chat" ? 8_000 : 20_000);
    const pendingTimer = window.setInterval(pollPendingRequests, 30_000);
    const onVis = () => {
      if (!document.hidden) {
        pollInbox();
        pollPendingRequests();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      window.clearInterval(inboxTimer);
      window.clearInterval(pendingTimer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [isTeacherAuthorized, isAdminRole, inboxPdpaBlocked, classroomId, activeTab, applyInboxSnapshot]);

  // ปรับลายพื้นหลัง Study Doodle ตามรายวิชาของห้องเรียนที่ครูกำลังดูอยู่
  useEffect(() => {
    setBackdropSubject(isTeacherAuthorized && classroomId ? subjectName : "");
    return () => setBackdropSubject("");
  }, [isTeacherAuthorized, classroomId, subjectName]);

  const persistTeacherProfile = async (nextPersona?: string): Promise<boolean> => {
    if (!authUser) return false;
    const cleanName = profileDisplayName.trim() || authUser.displayName?.trim() || "";
    if (!cleanName) {
      setError("กรุณาระบุชื่อที่แสดง");
      return false;
    }
    const personaToSave = (nextPersona !== undefined ? nextPersona : profileTeacherPersona).trim();
    setSavingProfile(true);
    setError("");
    setNotice("");
    try {
      const res = await authFetch(`${API_URL}/auth/me`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          titlePrefix: profilePrefix.trim(),
          displayName: cleanName,
          teacherPersona: personaToSave,
        }),
      });
      const data = await readJsonSafe<AuthUser & { message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "บันทึกโปรไฟล์ไม่สำเร็จ");
      const updatedUser: AuthUser = { ...authUser, ...data };
      setAuthUser(updatedUser);
      setProfileTeacherPersona(personaToSave);
      const token = getAuthToken();
      if (token) saveAuthSession(token, updatedUser);
      setNotice(
        nextPersona !== undefined
          ? `บันทึก Persona บุคลิกครูเรียบร้อยแล้ว ("${formatNameWithPrefix(updatedUser)}")`
          : `บันทึกโปรไฟล์เรียบร้อยแล้ว (แสดงเป็น "${formatNameWithPrefix(updatedUser)}")`,
      );
      if (classroomId) {
        void loadSchoolDashboard(classroomId);
      }
      return true;
    } catch (cause) {
      setError(apiErrorMessage(cause, "บันทึกโปรไฟล์ไม่ได้", API_URL));
      return false;
    } finally {
      setSavingProfile(false);
    }
  };

  const saveTeacherProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await persistTeacherProfile();
  };

  const saveTeacherAvatar = async (nextAvatarData: string) => {
    if (!authUser) {
      setError("กรุณาเข้าสู่ระบบก่อนเปลี่ยนรูปโปรไฟล์");
      return;
    }
    setSavingAvatar(true);
    setError("");
    setNotice("");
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
      setNotice(nextAvatarData ? "อัปเดตรูปโปรไฟล์ส่วนตัวของคุณเรียบร้อยแล้ว" : "ลบรูปโปรไฟล์ส่วนตัวเรียบร้อยแล้ว");
    } catch (cause) {
      setError(apiErrorMessage(cause, "อัปเดตรูปโปรไฟล์ไม่ได้", API_URL));
    } finally {
      setSavingAvatar(false);
    }
  };

  const handleSelectTeacherAvatar = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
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
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        const compressed = canvas.toDataURL("image/jpeg", 0.86);
        void saveTeacherAvatar(compressed);
      };
      img.onerror = () => setError("ไม่สามารถอ่านไฟล์รูปภาพนี้ได้");
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const saveScaffolding = async () => {
    if (!classroomId) return;
    setSavingScaffolding(true);
    setError("");
    setNotice("");
    try {
      const res = await authFetch(`${API_URL}/teacher/classrooms/${classroomId}/scaffolding`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scaffoldingLevel,
          customRules: customRulesDraft,
          coreProblemSet: coreProblemSetDraft,
        }),
      });
      const data = await readJsonSafe<{ message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "บันทึกระดับคำใบ้ไม่สำเร็จ");
      setSchool((cur) => ({
        ...cur,
        scaffoldingLevel,
        customRules: customRulesDraft,
        coreProblemSet: coreProblemSetDraft,
      }));
      setNotice(`บันทึกระดับการให้คำใบ้ (ระดับ ${scaffoldingLevel}/3), กติกา และโจทย์กลางประจำบทแล้ว`);
    } catch (cause) {
      setError(apiErrorMessage(cause, "บันทึกระดับคำใบ้ไม่ได้", API_URL));
    } finally {
      setSavingScaffolding(false);
    }
  };

  const generateAiClassroomSummary = async () => {
    setLoadingAiClassSummary(true);
    setError("");
    try {
      const res = await authFetch(`${API_URL}/teacher/analytics/classroom-summary/ai${classroomId ? `?classroomId=${classroomId}` : ""}`, { method: "POST" });
      const data = await readJsonSafe<{ classroomSummary?: string; message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "สรุปภาพรวมห้องเรียนไม่สำเร็จ");
      setAiClassSummaryText(data.classroomSummary || "");
    } catch (cause) {
      setError(apiErrorMessage(cause, "สร้างสรุปภาพรวมห้องเรียนไม่ได้", API_URL));
    } finally {
      setLoadingAiClassSummary(false);
    }
  };

  const analyzeWeakness = async (activityId: number) => {
    if (!activityId || activityId <= 0) {
      setError("นักเรียนคนนี้ยังไม่ได้เริ่มแชตกับ AI ในห้องเรียนนี้");
      return;
    }
    setAnalyzingStudentId(activityId);
    setError("");
    try {
      const res = await authFetch(`${API_URL}/teacher/analytics/students/${activityId}/weakness`, { method: "POST" });
      const data = await readJsonSafe<{ weaknessSummary?: string; message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "วิเคราะห์จุดอ่อนไม่สำเร็จ");
      setEngagement((current) => current.map((item) => item.id === activityId ? { ...item, weaknessSummary: data.weaknessSummary } : item));
    } catch (cause) {
      setError(apiErrorMessage(cause, "วิเคราะห์จุดอ่อนไม่ได้", API_URL));
    } finally {
      setAnalyzingStudentId(null);
    }
  };

  const generateOralQuiz = async (activityId: number) => {
    if (!activityId || activityId <= 0) {
      setError("นักเรียนคนนี้ยังไม่ได้เริ่มแชตกับ AI ในห้องเรียนนี้");
      return;
    }
    setLoadingOralQuizId(activityId);
    setError("");
    try {
      const res = await authFetch(`${API_URL}/teacher/analytics/students/${activityId}/oral-quiz`, { method: "POST" });
      const data = await readJsonSafe<{ studentName?: string; subjectName?: string; oralQuiz?: string; generatedByAi?: boolean; message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.message || data.error || "สร้างคำถามสอบปากเปล่าไม่สำเร็จ");
      setOralQuizModal({
        studentName: data.studentName || "",
        subjectName: data.subjectName || "",
        content: data.oralQuiz || "",
        generatedByAi: Boolean(data.generatedByAi),
      });
    } catch (cause) {
      setError(apiErrorMessage(cause, "สร้างคำถามสอบปากเปล่าไม่ได้", API_URL));
    } finally {
      setLoadingOralQuizId(null);
    }
  };

  const exportClassroomCsv = async () => {
    setExportingCsv(true);
    setError("");
    try {
      const query = classroomId ? `?classroomId=${classroomId}` : "";
      const res = await authFetch(`${API_URL}/teacher/analytics/export-csv${query}`);
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(errData.message || "ส่งออกรายงาน CSV ไม่สำเร็จ");
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `learnzy-report-room-${classroomId ?? "all"}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => window.URL.revokeObjectURL(url), 1_000);
      setNotice("ดาวน์โหลดรายงานผลการเรียน (CSV สำหรับ Excel) เรียบร้อยแล้ว");
    } catch (cause) {
      setError(apiErrorMessage(cause, "ส่งออกรายงาน CSV ไม่ได้", API_URL));
    } finally {
      setExportingCsv(false);
    }
  };

  const openStudentDetail = useCallback((activityId: number) => {
    transcriptSeqRef.current += 1;
    setSelectedStudentId(activityId);
    setMobileShowStudentDetail(true);
    setShowTranscript(false);
    setLoadingTranscript(false);
    setTranscriptMessages([]);
    setTranscriptPdpaBlocked(false);
  }, []);

  const loadStudentTranscript = useCallback(async (activityId: number) => {
    if (showTranscript) {
      transcriptSeqRef.current += 1;
      setShowTranscript(false);
      setLoadingTranscript(false);
      return;
    }
    if (isAdminRole) {
      transcriptSeqRef.current += 1;
      setShowTranscript(true);
      setLoadingTranscript(false);
      setTranscriptMessages([]);
      setTranscriptPdpaBlocked(true);
      return;
    }
    if (!activityId || activityId <= 0) {
      setShowTranscript(true);
      setLoadingTranscript(false);
      setTranscriptMessages([]);
      setTranscriptPdpaBlocked(false);
      return;
    }
    const seq = ++transcriptSeqRef.current;
    setShowTranscript(true);
    setLoadingTranscript(true);
    setTranscriptPdpaBlocked(false);
    setError("");
    try {
      const res = await authFetch(`${API_URL}/teacher/analytics/students/${activityId}/transcript`);
      if (seq !== transcriptSeqRef.current) return;
      if (res.status === 403) {
        setTranscriptPdpaBlocked(true);
        setTranscriptMessages([]);
        return;
      }
      const data = await readJsonSafe<{ messages?: TranscriptMessage[]; message?: string; error?: string }>(res);
      if (seq !== transcriptSeqRef.current) return;
      if (!res.ok) throw new Error(data.message || data.error || "โหลดประวัติแชตไม่สำเร็จ");
      setTranscriptMessages(Array.isArray(data.messages) ? data.messages : []);
    } catch (cause) {
      if (seq === transcriptSeqRef.current) {
        setError(apiErrorMessage(cause, "โหลดประวัติแชตกับ AI ไม่ได้", API_URL));
      }
    } finally {
      if (seq === transcriptSeqRef.current) {
        setLoadingTranscript(false);
      }
    }
  }, [showTranscript, isAdminRole, setError]);

  const attachImageFileToChat = async (file: File) => {
    if (!isAllowedChatImageFile(file)) {
      setError("กรุณาเลือกไฟล์รูปภาพ (JPG, PNG หรือ WebP)");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("ไฟล์รูปภาพขนาดไม่เกิน 10 MB");
      return;
    }
    const prepared = await optimizeChatImageFile(file);
    setChatAttachment({ file: prepared.file, kind: "IMAGE", previewUrl: prepared.previewUrl });
    setIsAttachMenuOpen(false);
  };

  const handleSelectChatPhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    void attachImageFileToChat(file);
  };

  const handleSelectChatDocument = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!isAllowedChatDocFile(file)) {
      setError("รองรับไฟล์เอกสาร PDF, Word, Excel, PowerPoint, TXT หรือ CSV เท่านั้น");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError("ไฟล์เอกสารขนาดไม่เกิน 20 MB");
      return;
    }
    setChatAttachment({ file, kind: "DOCUMENT" });
    setIsAttachMenuOpen(false);
  };

  const handleChatPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const items = Array.from(event.clipboardData?.items || []);
    const imageItem = items.find((item) => item.type.startsWith("image/"));
    if (!imageItem) return;
    const file = imageItem.getAsFile();
    if (!file) return;
    event.preventDefault();
    void attachImageFileToChat(file);
  };

  const handleChatDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsChatDragOver(false);
    if (!canReplyInRoom) return;
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    if (isAllowedChatImageFile(file)) {
      void attachImageFileToChat(file);
    } else if (isAllowedChatDocFile(file)) {
      if (file.size <= 20 * 1024 * 1024) {
        setChatAttachment({ file, kind: "DOCUMENT" });
      } else {
        setError("ไฟล์เอกสารขนาดไม่เกิน 20 MB");
      }
    } else {
      setError("รองรับเฉพาะรูปภาพ (JPG, PNG, WebP) หรือเอกสาร (PDF, Office, TXT, CSV)");
    }
  };

  const attachCourseDocumentToChat = async (doc: CourseDocument) => {
    setLoadingCourseDocAttach(doc.id);
    setError("");
    try {
      const response = await authFetch(`${API_URL}/teacher/materials/${doc.id}/view`);
      if (!response.ok) throw new Error("โหลดเอกสารรายวิชาไม่สำเร็จ");
      const blob = await response.blob();
      if (blob.size > 20 * 1024 * 1024) {
        throw new Error("เอกสารนี้มีขนาดเกิน 20 MB สำหรับการส่งในแชต");
      }
      const safeName = doc.fileName.toLowerCase().endsWith(".pdf") ? doc.fileName : `${doc.fileName}.pdf`;
      const file = new File([blob], safeName, { type: "application/pdf" });
      setChatAttachment({ file, kind: "DOCUMENT" });
      setIsAttachMenuOpen(false);
    } catch (cause) {
      setError(apiErrorMessage(cause, "แนบเอกสารรายวิชาไม่ได้", API_URL));
    } finally {
      setLoadingCourseDocAttach(null);
    }
  };

  const openChatAttachment = async (messageId: number, downloadName?: string) => {
    setError("");
    try {
      const response = await authFetch(`${API_URL}/teacher-chat/attachments/${messageId}`);
      if (!response.ok) throw new Error("เปิดไฟล์แนบไม่สำเร็จ");
      const blob = await response.blob();
      openBlobSafely(blob, downloadName || "attachment");
    } catch (cause) {
      setError(apiErrorMessage(cause, "เปิดไฟล์แนบไม่ได้", API_URL));
    }
  };

  const openChatImageLightbox = async (message: InboxMessage) => {
    if (message.attachmentPreviewUrl) {
      setLightboxImage({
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
          setLightboxImage({
            src: reader.result,
            name: message.attachmentName || "รูปภาพในแชต",
            messageId: message.id,
          });
        }
      };
      reader.readAsDataURL(blob);
    } catch (cause) {
      setError(apiErrorMessage(cause, "เปิดรูปภาพไม่ได้", API_URL));
    }
  };

  const unsendChatMessage = async (message: InboxMessage) => {
    setMessageActionMenu(null);
    const ok = await feedback.confirm({
      title: "ยกเลิกส่งข้อความนี้?",
      description: "ข้อความหรือไฟล์แนบนี้จะถูกยกเลิกส่งสำหรับทั้งคุณและนักเรียน",
      confirmLabel: "ยกเลิกส่ง",
      tone: "danger",
    });
    if (!ok) return;
    try {
      const res = await authFetch(`${API_URL}/teacher-chat/messages/${message.id}/unsend`, {
        method: "POST",
      });
      const data = await readJsonSafe<InboxMessage & { error?: string; message?: string }>(res);
      if (!res.ok) throw new Error(data.error || data.message || "ยกเลิกส่งข้อความไม่สำเร็จ");
      setInbox((cur) => cur.map((item) => (item.id === message.id ? (data as InboxMessage) : item)));
      setNotice("ยกเลิกส่งข้อความเรียบร้อยแล้ว");
    } catch (cause) {
      setError(apiErrorMessage(cause, "ยกเลิกส่งข้อความไม่ได้", API_URL));
    }
  };

  const deleteChatMessageForMe = async (message: InboxMessage) => {
    setMessageActionMenu(null);
    const ok = await feedback.confirm({
      title: "ลบข้อความสำหรับฉัน?",
      description: "ข้อความนี้จะถูกลบออกจากหน้าจอของคุณเท่านั้น (อีกฝั่งยังคงเห็นข้อความนี้ตามเดิม)",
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
      setInbox((cur) => cur.filter((item) => item.id !== message.id));
      setNotice("ลบข้อความออกจากหน้าแชตของคุณแล้ว");
    } catch (cause) {
      setError(apiErrorMessage(cause, "ลบข้อความไม่ได้", API_URL));
    }
  };

  const replyToStudent = async (studentName: string) => {
    if (!canReplyInRoom) {
      setError("ตอบข้อความนักเรียนได้เฉพาะครูผู้สอนประจำห้องเรียนนี้เท่านั้น");
      return;
    }
    const message = replyDrafts[studentName]?.trim() || "";
    if ((!message && !chatAttachment) || sendingChatReply) return;
    if (!classroomId) {
      setError("กรุณาเลือกห้องเรียนก่อนส่งข้อความ");
      return;
    }
    setSendingChatReply(true);
    const targetStudentId = inbox.find((m) => m.studentName === studentName && m.studentId)?.studentId ?? null;
    try {
      let response: Response;
      if (chatAttachment) {
        const formData = new FormData();
        formData.append("studentName", studentName);
        if (targetStudentId != null) formData.append("studentId", String(targetStudentId));
        formData.append("gradeLevel", school.gradeLevel || "");
        formData.append("classroomId", String(classroomId));
        formData.append("message", message);
        formData.append("file", chatAttachment.file);
        response = await authFetch(`${API_URL}/teacher/inbox/reply-attachment`, {
          method: "POST",
          body: formData,
        });
      } else {
        response = await authFetch(`${API_URL}/teacher/inbox/reply`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ studentName, studentId: targetStudentId, gradeLevel: school.gradeLevel, message, classroomId }),
        });
      }
      const data = await readJsonSafe<InboxMessage & { error?: string; message?: string }>(response);
      if (!response.ok || !data.id) throw new Error(data.error || data.message || "ส่งข้อความถึงนักเรียนไม่ได้");
      const savedMsg = data as InboxMessage;
      knownInboxIdsRef.current.add(savedMsg.id);
      setInbox((current) => (current.some((m) => m.id === savedMsg.id) ? current : [...current, savedMsg]));
      setReplyDrafts((current) => ({ ...current, [studentName]: "" }));
      setChatAttachment(null);
      void markStudentAsRead(studentName, false);
    } catch (cause) {
      setError(apiErrorMessage(cause, "ส่งข้อความไม่สำเร็จ", API_URL));
    } finally {
      setSendingChatReply(false);
    }
  };

  const activateStyle = async (styleId: number): Promise<boolean> => {
    setError("");
    setNotice("");
    try {
      const response = await authFetch(`${API_URL}/teacher/personas/${styleId}/activate?classroomId=${classroomId ?? ""}`, { method: "PUT" });
      const data = await readJsonSafe<TeacherConfig & { message?: string; error?: string }>(response);
      if (!response.ok) throw new Error(data.message || data.error || "เปลี่ยนสไตล์ไม่สำเร็จ");
      setStyles((data.personas || []).filter((style) => CHARACTER_PRESETS.some((preset) => preset.key === style.presetKey)));
      setSelectedStyleId(styleId);
      setNotice("สไตล์นี้จะใช้กับคำตอบของ AI ต่อนี้ไป");
      return true;
    } catch (cause: unknown) {
      setError(apiErrorMessage(cause, "เปลี่ยนสไตล์ไม่สำเร็จ", API_URL));
      return false;
    }
  };

  const uploadDocuments = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (files.length === 0) return;
    if (classroomId === null) {
      setError("เลือกห้องเรียนและรายวิชาก่อนแนบเอกสาร");
      return;
    }
    if (files.some((file) => !file.name.toLowerCase().endsWith(".pdf") || file.size > 25 * 1024 * 1024)) {
      setError("รองรับไฟล์ PDF ขนาดไม่เกิน 25 MB ต่อไฟล์");
      return;
    }

    setIsUploading(true);
    setError("");
    setNotice("");
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setUploadProgress({ current: i + 1, total: files.length, fileName: file.name });
        const formData = new FormData();
        formData.append("file", file);
        const response = await authFetch(`${API_URL}/teacher/materials?classroomId=${classroomId}`, {
          method: "POST",
          body: formData,
        });
        const data = await readJsonSafe<{ message?: string; error?: string }>(response);
        if (!response.ok) throw new Error(data.message || data.error || `อ่านไฟล์ ${file.name} ไม่สำเร็จ`);
      }
      await loadCourseDocuments();
      setNotice(`เพิ่มเอกสาร ${files.length} ไฟล์ในรายวิชา ${subjectName} แล้ว ทุกคาแรกเตอร์ใช้ประกอบการสอนได้`);
    } catch (cause: unknown) {
      setError(apiErrorMessage(cause, "อัปโหลดเอกสารไม่สำเร็จ", API_URL));
      await loadCourseDocuments().catch(() => undefined);
    } finally {
      setIsUploading(false);
      setUploadProgress(null);
    }
  };

  const viewCourseDocument = async (doc: CourseDocument) => {
    setError("");
    try {
      const response = await authFetch(`${API_URL}/teacher/materials/${doc.id}/view`);
      if (!response.ok) throw new Error("เปิดดูเอกสารไม่สำเร็จ");
      const blob = await response.blob();
      openBlobSafely(blob, doc.fileName || "document.pdf", false);
    } catch (cause: unknown) {
      setError(apiErrorMessage(cause, "เปิดดูเอกสารไม่ได้", API_URL));
    }
  };

  const startEditDocument = (doc: CourseDocument) => {
    setEditingDocId(doc.id);
    setEditingDocName(doc.fileName);
    setError("");
    setNotice("");
  };

  const saveRenameDocument = async (doc: CourseDocument) => {
    const trimmed = editingDocName.trim();
    if (!trimmed) {
      setError("กรุณาระบุชื่อเอกสาร");
      return;
    }
    setSavingDocId(doc.id);
    setError("");
    setNotice("");
    try {
      const response = await authFetch(`${API_URL}/teacher/materials/${doc.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: trimmed }),
      });
      const data = await readJsonSafe<CourseDocument & { message?: string; error?: string }>(response);
      if (!response.ok) throw new Error(data.message || data.error || "แก้ไขชื่อเอกสารไม่สำเร็จ");
      setCourseDocuments((current) => current.map((item) => (item.id === doc.id ? { ...item, fileName: data.fileName || trimmed } : item)));
      setEditingDocId(null);
      setEditingDocName("");
      setNotice(`เปลี่ยนชื่อเอกสารเป็น "${data.fileName || trimmed}" เรียบร้อยแล้ว`);
    } catch (cause: unknown) {
      setError(apiErrorMessage(cause, "แก้ไขชื่อเอกสารไม่ได้", API_URL));
    } finally {
      setSavingDocId(null);
    }
  };

  const triggerReplaceDocument = (doc: CourseDocument) => {
    replaceTargetDocRef.current = doc;
    replaceFileInputRef.current?.click();
  };

  const handleReplaceDocumentFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    const targetDoc = replaceTargetDocRef.current;
    replaceTargetDocRef.current = null;
    if (!file || !targetDoc) return;
    if (!file.name.toLowerCase().endsWith(".pdf") || file.size > 25 * 1024 * 1024) {
      setError("รองรับไฟล์ PDF ขนาดไม่เกิน 25 MB");
      return;
    }
    setReplacingDocId(targetDoc.id);
    setError("");
    setNotice("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await authFetch(`${API_URL}/teacher/materials/${targetDoc.id}/replace`, {
        method: "POST",
        body: formData,
      });
      const data = await readJsonSafe<{ message?: string; error?: string; fileName?: string }>(response);
      if (!response.ok) throw new Error(data.message || data.error || "เปลี่ยนไฟล์เอกสารไม่สำเร็จ");
      setEditingDocId(null);
      await loadCourseDocuments();
      setNotice(`อัปเดตไฟล์เอกสารเป็น "${data.fileName || file.name}" เรียบร้อยแล้ว`);
    } catch (cause: unknown) {
      setError(apiErrorMessage(cause, "เปลี่ยนไฟล์เอกสารไม่ได้", API_URL));
    } finally {
      setReplacingDocId(null);
    }
  };

  const handleReindexDocument = async (doc: CourseDocument) => {
    setReindexingDocId(doc.id);
    setError("");
    setNotice("");
    try {
      const response = await authFetch(`${API_URL}/teacher/materials/${doc.id}/reindex`, { method: "POST" });
      const data = await readJsonSafe<{ documentId?: number; fileName?: string; chunkCount?: number; vectorCount?: number; message?: string; error?: string }>(response);
      if (!response.ok) throw new Error(data.message || data.error || "สแกนและสร้าง Vector ไม่สำเร็จ");
      setCourseDocuments((current) => current.map((item) => (
        item.id === doc.id
          ? { ...item, chunkCount: data.chunkCount ?? item.chunkCount, vectorCount: data.vectorCount ?? item.vectorCount }
          : item
      )));
      setNotice(`สแกน "${doc.fileName}" และสร้าง Vector ${data.vectorCount ?? 0} ชิ้นเรียบร้อยแล้ว`);
    } catch (cause: unknown) {
      setError(apiErrorMessage(cause, "สแกนและสร้าง Vector ไม่สำเร็จ", API_URL));
    } finally {
      setReindexingDocId(null);
    }
  };

  const deleteCourseDocument = async (doc: CourseDocument) => {
    const ok = await feedback.confirm({
      title: `ลบเอกสาร "${doc.fileName}"`,
      description: "ยืนยันการลบไฟล์ PDF และข้อมูลเนื้อหาที่ AI อ่านจากเอกสารนี้ออกจากรายวิชา?",
      confirmLabel: "ยืนยันลบเอกสาร",
      tone: "danger",
    });
    if (!ok) return;
    setDeletingDocId(doc.id);
    setError("");
    setNotice("");
    try {
      const response = await authFetch(`${API_URL}/teacher/materials/${doc.id}`, { method: "DELETE" });
      const data = await readJsonSafe<{ message?: string; error?: string }>(response);
      if (!response.ok) throw new Error(data.message || data.error || "ลบเอกสารไม่สำเร็จ");
      if (editingDocId === doc.id) {
        setEditingDocId(null);
        setEditingDocName("");
      }
      setCourseDocuments((current) => current.filter((item) => item.id !== doc.id));
      setNotice(`ลบเอกสาร "${doc.fileName}" เรียบร้อยแล้ว`);
    } catch (cause: unknown) {
      setError(apiErrorMessage(cause, "ลบเอกสารไม่ได้", API_URL));
    } finally {
      setDeletingDocId(null);
    }
  };

  const studentSearchQuery = studentSearch.trim().toLowerCase().replace(/^#/, "");
  const filteredStudents = useMemo(() => (studentSearchQuery
    ? engagement.filter((item) => {
      const nameMatch = (item.studentName || "").toLowerCase().includes(studentSearchQuery);
      const codeMatch = (item.studentCode || "").toLowerCase().includes(studentSearchQuery);
      const gradeMatch = (item.gradeLevel || "").toLowerCase().includes(studentSearchQuery);
      return nameMatch || codeMatch || gradeMatch;
    })
    : engagement), [engagement, studentSearchQuery]);
  // เทียบ item.id ก่อนเสมอ เพื่อไม่ให้ activity.id ของคนหนึ่งไปชนกับ studentId ของอีกคน
  const activeStudent = (selectedStudentId != null
    ? filteredStudents.find((item) => item.id === selectedStudentId)
      || filteredStudents.find((item) => item.studentId != null && item.studentId === selectedStudentId)
    : null) || filteredStudents[0] || null;
  const activeIndex = activeStudent ? filteredStudents.findIndex((item) => item.id === activeStudent.id) : -1;
  const activeStudentRiskScore = activeStudent?.riskScore ?? 0;
  const activeStudentRiskLevel = activeStudent?.riskLevel || (activeStudentRiskScore >= 70 ? "HIGH" : activeStudentRiskScore >= 40 ? "MEDIUM" : "LOW");
  const activeStudentRiskStyle = activeStudentRiskLevel === "HIGH" ? "bg-rose-100 text-rose-800" : activeStudentRiskLevel === "MEDIUM" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800";
  const activeStudentGoal = activeStudent
    ? goalItems.find((g) => (activeStudent.studentId != null && (g as { studentId?: number }).studentId === activeStudent.studentId) || g.studentName === activeStudent.studentName)
    : undefined;
  const activeStudentTopics = activeStudent
    ? Object.entries(activeStudent.progressByTopic || {})
      .filter(([key, val]) => Boolean(key.trim()) && typeof val === "number" && Number.isFinite(val))
      .sort((left, right) => right[1] - left[1])
    : [];
  const activeStudentHasPrev = activeIndex > 0;
  const activeStudentHasNext = activeIndex >= 0 && activeIndex < filteredStudents.length - 1;

  const inboxByStudent = useMemo(() => Object.entries(
    inbox
      .filter((m) => !(m.messageText || "").startsWith("ขอเปิดดูเอกสารประกอบการเรียน:"))
      .reduce<Record<string, InboxMessage[]>>((groups, message) => {
        (groups[message.studentName] ||= []).push(message);
        return groups;
      }, {}),
  ).sort(([, a], [, b]) => {
    const tA = new Date(a.at(-1)?.createdAt || 0).getTime();
    const tB = new Date(b.at(-1)?.createdAt || 0).getTime();
    return tB - tA;
  }), [inbox]);

  const selectedChatEntry = activeChatStudent
    ? inboxByStudent.find(([name]) => name === activeChatStudent) || null
    : null;
  const selectedChatName = selectedChatEntry?.[0] || "";
  const unreadByStudent = inboxByStudent.reduce<Record<string, number>>((acc, [name, msgs]) => {
    const unread = msgs.filter((m) => m.sender === "STUDENT" && !m.unsent && !m.readAt).length;
    if (unread > 0) acc[name] = unread;
    return acc;
  }, {});
  const totalUnreadCount = Object.values(unreadByStudent).reduce((sum, count) => sum + count, 0);

  const markStudentAsRead = async (studentName: string, showToast = false) => {
    if (!canReplyInRoom) return;
    const nowIso = new Date().toISOString();
    setChatContextMenu(null);
    const matchedStudentId = inbox.find((m) => m.studentName === studentName && (m as { studentId?: number }).studentId)?.studentId ?? null;
    setInbox((cur) => cur.map((m) => (
      m.studentName === studentName && m.sender === "STUDENT" && !m.unsent && !m.readAt
        ? { ...m, readAt: nowIso }
        : m
    )));
    try {
      await authFetch(`${API_URL}/teacher-chat/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classroomId, studentName, studentId: matchedStudentId, markUnread: false }),
      });
      if (showToast) {
        setNotice(`ทำเครื่องหมายว่าอ่านแชตของ ${studentName} แล้ว`);
      }
    } catch {
      // ignore read sync error
    }
  };

  const markStudentAsUnread = async (studentName: string) => {
    if (!canReplyInRoom) return;
    setChatContextMenu(null);
    const matchedStudentId = inbox.find((m) => m.studentName === studentName && (m as { studentId?: number }).studentId)?.studentId ?? null;
    setInbox((cur) => {
      let lastStudentIdx = -1;
      cur.forEach((m, idx) => {
        if (m.studentName === studentName && m.sender === "STUDENT" && !m.unsent) {
          lastStudentIdx = idx;
        }
      });
      if (lastStudentIdx < 0) return cur;
      return cur.map((m, idx) => (idx === lastStudentIdx ? { ...m, readAt: null } : m));
    });
    try {
      await authFetch(`${API_URL}/teacher-chat/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classroomId, studentName, studentId: matchedStudentId, markUnread: true }),
      });
      setNotice(`ทำเครื่องหมายว่ายังไม่ได้อ่านแชตของ ${studentName}`);
    } catch {
      // ignore unread sync error
    }
  };

  const openChatList = () => {
    setActiveChatStudent("");
    setChatAttachment(null);
    setIncomingToast(null);
    setIsAttachMenuOpen(false);
    setChatContextMenu(null);
    setMessageActionMenu(null);
    setActiveTab("chat");
  };

  const openChatWithStudent = (studentName: string) => {
    setActiveChatStudent(studentName);
    setChatAttachment(null);
    if (canReplyInRoom) void markStudentAsRead(studentName, false);
    setIncomingToast(null);
    setIsAttachMenuOpen(false);
    setMessageActionMenu(null);
    setActiveTab("chat");
  };

  useEffect(() => {
    if (!chatContextMenu && !messageActionMenu) return;
    const close = () => {
      setChatContextMenu(null);
      setMessageActionMenu(null);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [chatContextMenu, messageActionMenu]);

  useEffect(() => {
    if (!isAttachMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (attachMenuRef.current && !attachMenuRef.current.contains(event.target as Node)) {
        setIsAttachMenuOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setIsAttachMenuOpen(false); };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [isAttachMenuOpen]);

  useEffect(() => {
    if (activeTab !== "chat" || !selectedChatName) return;
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [activeTab, selectedChatName, inbox.length]);

  if (!authChecked && !authUser) {
    return (
      <main className="flex min-h-screen items-center justify-center p-4">
        <LearnZyLoadingCard title="กำลังโหลดแดชบอร์ดครู…" />
      </main>
    );
  }

  if (!isTeacherAuthorized) {
    return (
      <main className="flex min-h-screen items-center justify-center p-4">
        <section className="cosmo-shell w-full max-w-md rounded-[2rem] p-6 text-center">
          <div className="flex justify-center"><LearnZyMascotFull size={86} className="animate-mascot-float" /></div>
          <div className="cosmo-card mt-2 rounded-3xl p-6">
            <h1 className="text-xl font-extrabold text-slate-900">หลังบ้านครู Learnzy</h1>
            <p className="mt-1.5 text-xs text-slate-500">ส่วนนี้สำหรับบัญชีผู้สอนและผู้บริหารโรงเรียนเท่านั้น</p>
            {error && <p className="mt-3 rounded-2xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
            <div className="mt-5 flex flex-col gap-2.5">
              <Link href="/login" className="cosmo-user-bubble inline-flex items-center justify-center gap-1.5 rounded-2xl px-4 py-2.5 text-sm font-semibold text-white"><LogIn className="h-4 w-4" /> ไปหน้าเข้าสู่ระบบ</Link>
              <Link href="/" className="text-xs text-slate-500 hover:text-blue-700">กลับหน้าแชทผู้เรียน</Link>
            </div>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen px-2.5 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-24 sm:px-6 sm:py-8 lg:pb-12">
      <div className="mx-auto max-w-7xl">
        <header className="cosmo-header-glass mb-4 flex flex-col gap-3 rounded-2xl px-3.5 py-3 text-white sm:mb-6 sm:rounded-3xl sm:px-7 sm:py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/*"
                className="hidden"
                onChange={handleSelectTeacherAvatar}
              />
              <button
                type="button"
                disabled={savingAvatar}
                onClick={() => avatarInputRef.current?.click()}
                title="คลิกเพื่อเปลี่ยนรูปโปรไฟล์ส่วนตัวของคุณ"
                className="group relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/15 ring-2 ring-white/40 transition hover:ring-white disabled:opacity-50 sm:h-12 sm:w-12"
              >
                {teacherAvatarData ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={teacherAvatarData} alt={`รูปโปรไฟล์ ${authUser?.displayName || "ครู"}`} className="h-full w-full object-cover" />
                ) : (
                  <LearnZyMascotAvatar size={38} className="shrink-0 sm:h-11 sm:w-11" />
                )}
                <span className="absolute inset-0 flex items-center justify-center bg-slate-950/45 opacity-0 transition group-hover:opacity-100">
                  <Camera className="h-4 w-4 text-white" />
                </span>
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-base font-extrabold tracking-tight sm:text-xl">Learnzy · หลังบ้านครู</h1>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-indigo-200 sm:text-xs">
                  <span className="truncate">
                    {teacherFormattedName} · {subjectName}
                  </span>
                  <button
                    type="button"
                    onClick={openProfileTab}
                    className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-white/25"
                  >
                    <UserRoundCog className="h-3.5 w-3.5" /> โปรไฟล์
                  </button>
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
              <ThemeToggle />
              <button
                type="button"
                onClick={() => { clearAuthSession(); setAuthUser(null); }}
                aria-label="ออกจากระบบ"
                title="ออกจากระบบ"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/10 text-indigo-100 hover:bg-white/20"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {classrooms.length > 0 && (
              <select
                aria-label="เลือกห้องเรียนสำหรับจัดการชั้นเรียน"
                value={classroomId ?? ""}
                onChange={(event) => {
                  const id = Number(event.target.value);
                  setClassroomId(id);
                  classroomIdRef.current = id;
                  setMobileShowStudentDetail(false);
                  resetRoomViewState();
                  void loadSchoolDashboard(id);
                }}
                className="min-w-0 flex-1 rounded-full border border-indigo-300/30 bg-white/10 px-3.5 py-2 text-base font-medium text-white backdrop-blur-md sm:flex-initial sm:max-w-56 sm:text-xs [&>option]:text-slate-900"
              >
                {classrooms.map((room) => <option key={room.id} value={room.id}>{room.subjectName} · {room.gradeLevel} {room.roomName}</option>)}
              </select>
            )}
            <div className="hidden lg:block"><ThemeToggle /></div>
            {authUser?.role === "ADMIN" && (
              <Link href="/school" className="inline-flex items-center gap-1.5 rounded-full border border-sky-300/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-100 transition hover:bg-sky-500/25 sm:px-3.5"><School className="h-3.5 w-3.5 sm:h-4 sm:w-4" /><span className="hidden sm:inline">จัดการ</span>โรงเรียน</Link>
            )}
            <Link href="/" className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20 sm:px-3.5"><ArrowLeft className="h-3.5 w-3.5 sm:h-4 sm:w-4" />หน้าแชท</Link>
            <button type="button" onClick={() => { clearAuthSession(); setAuthUser(null); }} className="hidden items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-2 text-xs text-indigo-200 hover:bg-white/15 lg:inline-flex"><LogOut className="h-4 w-4" />ออก</button>
          </div>
        </header>

        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[248px_minmax(0,1fr)]">
          {/* แถบเมนูด้านข้าง (Sidebar) หลังบ้านครู — ซ่อนบนมือถือเพราะใช้ Bottom Nav ด้านล่างแทน */}
          <aside className="cosmo-sidebar-glass hidden rounded-3xl p-3 lg:sticky lg:top-6 lg:block">
            <p className="cosmo-sidebar-heading mb-2 hidden px-3 text-[11px] font-bold tracking-wide lg:block">
              เมนูหลังบ้านครู
            </p>
            <nav className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-1" aria-label="เมนูหลังบ้านครู">
              <button
                type="button"
                onClick={() => { openChatList(); setError(""); setNotice(""); }}
                className={`flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${activeTab === "chat"
                  ? "cosmo-sidebar-item-active"
                  : "cosmo-sidebar-item ring-1 ring-indigo-300/35"
                  }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <MessageCircle className="h-4 w-4 shrink-0" />
                  <span className="truncate">แชตกับนักเรียน</span>
                </span>
                {totalUnreadCount > 0 ? (
                  <span className="shrink-0 rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-extrabold text-white shadow-xs">
                    {totalUnreadCount} ใหม่
                  </span>
                ) : (
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${activeTab === "chat" ? "cosmo-sidebar-badge-active" : "cosmo-sidebar-badge"
                    }`}>
                    {inboxByStudent.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => { setActiveTab("overview"); setError(""); setNotice(""); }}
                className={`flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${activeTab === "overview" ? "cosmo-sidebar-item-active" : "cosmo-sidebar-item"
                  }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <BarChart3 className="h-4 w-4 shrink-0" />
                  <span className="truncate">ภาพรวมห้องเรียน</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => { setActiveTab("assignments"); setError(""); setNotice(""); }}
                className={`flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${activeTab === "assignments" ? "cosmo-sidebar-item-active" : "cosmo-sidebar-item"
                  }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <ClipboardCheck className="h-4 w-4 shrink-0" />
                  <span className="truncate">มอบหมายงาน & ตรวจงาน</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => { setActiveTab("classroom"); setError(""); setNotice(""); }}
                className={`flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${activeTab === "classroom" ? "cosmo-sidebar-item-active" : "cosmo-sidebar-item"
                  }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Users className="h-4 w-4 shrink-0" />
                  <span className="truncate">ห้องเรียน & นักเรียน</span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {pendingJoinRequestCount > 0 && (
                    <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-amber-950 shadow-xs">
                      +{pendingJoinRequestCount}
                    </span>
                  )}
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${activeTab === "classroom" ? "cosmo-sidebar-badge-active" : "cosmo-sidebar-badge"
                    }`}>
                    {classrooms.length}
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => { setActiveTab("students"); setError(""); setNotice(""); }}
                className={`flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${activeTab === "students" ? "cosmo-sidebar-item-active" : "cosmo-sidebar-item"
                  }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span className="truncate">วินิจฉัย & สอบปากเปล่า</span>
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${activeTab === "students" ? "cosmo-sidebar-badge-active" : "cosmo-sidebar-badge"
                  }`}>
                  {engagement.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => { setActiveTab("ai"); setError(""); setNotice(""); }}
                className={`flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${activeTab === "ai" ? "cosmo-sidebar-item-active" : "cosmo-sidebar-item"
                  }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Sparkles className="h-4 w-4 shrink-0" />
                  <span className="truncate">ตั้งค่า AI & เอกสาร</span>
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${activeTab === "ai" ? "cosmo-sidebar-badge-active" : "cosmo-sidebar-badge"
                  }`}>
                  {courseDocuments.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => { setActiveTab("marketplace"); setError(""); setNotice(""); }}
                className={`flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${activeTab === "marketplace" ? "cosmo-sidebar-item-active" : "cosmo-sidebar-item"
                  }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Store className="h-4 w-4 shrink-0" />
                  <span className="truncate">คลังสื่อการสอน</span>
                </span>
              </button>
              <button
                type="button"
                onClick={openProfileTab}
                className={`flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${activeTab === "profile" ? "cosmo-sidebar-item-active" : "cosmo-sidebar-item"
                  }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <UserRoundCog className="h-4 w-4 shrink-0" />
                  <span className="truncate">โปรไฟล์ของฉัน</span>
                </span>
              </button>
            </nav>

            {classroomId && (
              <div className="cosmo-sidebar-summary mt-3 hidden rounded-2xl p-3 text-[11px] lg:block">
                <p className="truncate font-bold">{subjectName}</p>
                <p className="mt-0.5 opacity-85">
                  {school.gradeLevel || "ห้องเรียน"} {school.roomName} · นักเรียน {engagement.length} คน
                </p>
                {classSummary && (
                  <p className="mt-1.5 text-[10px] font-semibold opacity-90">
                    ความเข้าใจเฉลี่ย {classSummary.overallProgressPercent}% · เสี่ยงกลาง-สูง {(classSummary.riskDistribution?.HIGH || 0) + (classSummary.riskDistribution?.MEDIUM || 0)} คน
                  </p>
                )}
              </div>
            )}
          </aside>

          {/* พื้นที่เนื้อหาหลักตามเมนูที่เลือก */}
          <div className="min-w-0 w-full overflow-x-hidden">

            {activeTab === "assignments" && (
              <div className="animate-card-rise">
                <TeacherAssignmentsTab classroomId={classroomId} apiUrl={API_URL} authFetch={authFetch} />
              </div>
            )}

            {activeTab === "marketplace" && (
              <div className="animate-card-rise">
                <TeacherMarketplaceTab
                  classroomId={classroomId}
                  documents={courseDocuments.map((doc) => ({ id: doc.id, fileName: doc.fileName }))}
                  apiUrl={API_URL}
                  authFetch={authFetch}
                />
              </div>
            )}

            {activeTab === "classroom" && (
              <div className="animate-card-rise">
                <TeacherClassroomManager
                  classroomId={classroomId}
                  classrooms={classrooms}
                  school={school}
                  defaultTeacherName={authUser?.displayName || "ครูประจำวิชา"}
                  onSelectClassroom={(id) => {
                    setClassroomId(id);
                    classroomIdRef.current = id;
                    setMobileShowStudentDetail(false);
                    resetRoomViewState();
                    void loadSchoolDashboard(id);
                  }}
                  onRefreshDashboard={loadSchoolDashboard}
                  onRosterChanged={() => { void refreshLiveTeacherData(); }}
                  onPendingCountChange={setPendingJoinRequestCount}
                  onNotify={setNotice}
                  onError={setError}
                />
              </div>
            )}

            {/* ภาพรวมความเข้าใจทั้งห้อง + Key Metrics + สถิติ Hybrid AI & Caching */}
            {activeTab === "overview" && (classSummary ? (
              <section className="animate-card-rise mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><BarChart3 className="h-5 w-5" /></div>
                    <div>
                      <h2 className="font-bold text-slate-900">ภาพรวมความเข้าใจทั้งห้องเรียน</h2>
                      <p className="text-xs text-slate-500">สรุปพัฒนาการ ความเข้าใจรายหัวข้อ และพฤติกรรมการเรียนรู้ของนักเรียนในห้องนี้</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={exportingCsv || !classroomId}
                      onClick={() => void exportClassroomCsv()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 sm:text-sm"
                    >
                      <Download className="h-4 w-4" /> {exportingCsv ? "กำลังส่งออก…" : "ส่งออกรายงาน Excel (CSV)"}
                    </button>
                    <button
                      type="button"
                      disabled={loadingAiClassSummary}
                      onClick={() => void generateAiClassroomSummary()}
                      className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 sm:text-sm"
                    >
                      <Sparkles className="h-4 w-4" /> {loadingAiClassSummary ? "กำลังวิเคราะห์ทั้งห้อง…" : "สรุปภาพรวม & แนะนำการสอน (AI)"}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[11px] text-slate-500">นักเรียนที่มีกิจกรรม</p>
                    <p className="mt-1 text-2xl font-bold text-slate-900">{classSummary.totalStudents} <span className="text-xs font-normal text-slate-500">คน</span></p>
                  </div>
                  <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-3">
                    <p className="text-[11px] text-indigo-700">ความเข้าใจเฉลี่ยทั้งห้อง</p>
                    <p className="mt-1 text-2xl font-bold text-indigo-900">{classSummary.overallProgressPercent}%</p>
                  </div>
                  <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-3">
                    <p className="text-[11px] text-emerald-700">อัตราแก้โจทย์ได้เอง</p>
                    <p className="mt-1 text-2xl font-bold text-emerald-900">{classSummary.selfSolveRatePercent}%</p>
                  </div>
                  <div className="rounded-xl border border-amber-100 bg-amber-50/70 p-3">
                    <p className="text-[11px] text-amber-800">กลุ่มเสี่ยงกลาง-สูง</p>
                    <p className="mt-1 text-2xl font-bold text-amber-900">{(classSummary.riskDistribution?.HIGH || 0) + (classSummary.riskDistribution?.MEDIUM || 0)} <span className="text-xs font-normal text-amber-700">คน</span></p>
                  </div>
                  <div className="rounded-xl border border-violet-100 bg-violet-50/70 p-3">
                    <p className="text-[11px] text-violet-700">ใช้งานต่อเนื่อง (7 วัน)</p>
                    <p className="mt-1 text-2xl font-bold text-violet-900">{classSummary.weeklyRetentionPercent}%</p>
                  </div>
                  <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3">
                    <p className="text-[11px] text-teal-800">โจทย์ Bonus สายอาชีพสะสม</p>
                    <p className="mt-1 text-2xl font-bold text-teal-900">{classSummary.totalBonusSolved ?? 0} <span className="text-xs font-normal text-teal-700">ข้อ</span></p>
                    <p className="mt-0.5 text-[10px] font-semibold text-teal-700">{classSummary.studentsWithCareerPersona ?? 0} คนตั้งอาชีพแล้ว</p>
                  </div>
                </div>

                {(classSummary.aiCostEstimate || classSummary.zeroPiiEnabled) && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      {classSummary.aiCostEstimate && (() => {
                        const cost = classSummary.aiCostEstimate;
                        const withinBudget = cost.withinBudget ?? cost.estimatedThbPerStudent <= cost.targetBudgetThbPerStudent;
                        return (
                          <>
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                                withinBudget
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                  : "border-amber-200 bg-amber-50 text-amber-800"
                              }`}
                            >
                              <span>
                                ต้นทุน AI ~{cost.estimatedThbPerStudent.toFixed(2)} / {cost.targetBudgetThbPerStudent} บาท/คน/เดือน
                              </span>
                              <span>{withinBudget ? "(ตามงบ)" : "(ใกล้เพดานงบ)"}</span>
                            </span>
                            <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-800">
                              Cache Hit {cost.cacheHitRatePercent}%
                            </span>
                            <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-800">
                              FAQ Cache {cost.faqCacheHits} ครั้ง
                            </span>
                          </>
                        );
                      })()}
                    </div>
                    {classSummary.zeroPiiEnabled && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-800">
                        <ShieldCheck className="h-3.5 w-3.5" /> Zero-PII
                      </span>
                    )}
                  </div>
                )}

                <div className="mt-4">
                  <div className="rounded-xl border border-slate-200 p-4">
                    <h3 className="mb-2.5 text-xs font-bold text-slate-700">ความเข้าใจรายหัวข้อทั้งห้อง (เรียงจากหัวข้อที่ควรทบทวนก่อน)</h3>
                    {classSummary.topMisconceptions && classSummary.topMisconceptions.length > 0 && (
                      <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50/70 p-2.5">
                        <p className="text-[11px] font-extrabold text-rose-900">
                          จุดที่ทั้งห้องติดขัดมากที่สุด (Top Misconceptions — ควรเน้นทบทวนในคาบถัดไป)
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {classSummary.topMisconceptions.map((item) => (
                            <span
                              key={item.topicKey}
                              className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-white px-2.5 py-0.5 text-[11px] font-bold text-rose-800"
                            >
                              {topicLabel(item.topicKey, subjectName)} · {item.averageProgress}%
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {classSummary.topicOverview.length === 0 ? (
                      <p className="text-xs text-slate-400">ยังไม่มีข้อมูลความคืบหน้ารายหัวข้อในห้องนี้</p>
                    ) : (
                      <div className="space-y-2.5">
                        {classSummary.topicOverview.slice(0, 6).map((topic) => (
                          <div key={topic.topicKey}>
                            <div className="mb-1 flex justify-between text-xs">
                              <span className="font-medium text-slate-700">{topicLabel(topic.topicKey, subjectName)} <span className="text-slate-400">({topic.studentCount} คน)</span></span>
                              <span className={`font-bold ${topic.averageProgress < 50 ? "text-rose-600" : "text-indigo-700"}`}>{topic.averageProgress}%</span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                              <div className={`h-full rounded-full ${topic.averageProgress < 50 ? "bg-rose-500" : "bg-indigo-500"}`} style={{ width: `${topic.averageProgress}%` }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {classSummary.ethicsNotice && (
                      <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px] font-medium text-amber-900">
                        ⚖️ {classSummary.ethicsNotice}
                      </p>
                    )}
                  </div>
                </div>

                {aiClassSummaryText && (
                  <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-sm text-slate-800">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-bold text-indigo-800">รายงานสรุปภาพรวมและข้อเสนอแนะสำหรับครู</span>
                      <button type="button" onClick={() => setAiClassSummaryText("")} className="text-indigo-500 hover:text-indigo-800"><X className="h-4 w-4" /></button>
                    </div>
                    <RichMarkdown content={aiClassSummaryText} />
                  </div>
                )}
              </section>
            ) : isLoading ? (
              <div className="mb-5 flex justify-center">
                <LearnZyLoadingCard title="กำลังโหลดภาพรวมห้องเรียน…" />
              </div>
            ) : (
              <section className="animate-card-rise mb-5 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
                <BarChart3 className="mx-auto mb-3 h-9 w-9 text-indigo-300" />
                <p className="text-sm font-bold text-slate-800">ยังไม่มีข้อมูลภาพรวมสำหรับห้องเรียนนี้</p>
                <p className="mt-1 text-xs text-slate-500">
                  สามารถจัดการห้องเรียน เพิ่มนักเรียน หรือตรวจสอบรายชื่อได้ในเมนู “ห้องเรียน & นักเรียน”
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab("classroom")}
                  className="cosmo-user-bubble mt-4 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white"
                >
                  <Users className="h-3.5 w-3.5" /> ไปที่ห้องเรียน & นักเรียน
                </button>
              </section>
            ))}

            {activeTab === "overview" && teacherQuota && (() => {
              const roomQ = teacherQuota.classroomStatus;
              const roomPct = Math.min(100, Math.max(0, Math.round(roomQ.classroomPercent)));
              const roomBarTone = roomQ.reviewModeOnly
                ? "bg-rose-500"
                : roomQ.bonusLockedByReserve || roomQ.warning80
                  ? "bg-amber-500"
                  : "bg-teal-600";
              return (
                <section className="animate-card-rise mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                        <Zap className="h-4 w-4" />
                      </div>
                      <div>
                        <h2 className="text-sm font-bold text-slate-900">โควตา AI ประจำวันของห้องเรียน & รายบุคคล</h2>
                        <p className="text-xs text-slate-500">
                          เตือนอัตโนมัติที่ 80%, สงวน 15% สุดท้ายสำหรับงานหลักที่ 85% และเปิดโหมดทบทวนสไลด์เมื่อครบ 100%
                        </p>
                      </div>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${
                      roomQ.reviewModeOnly
                        ? "bg-rose-100 text-rose-800"
                        : roomQ.bonusLockedByReserve || roomQ.warning80
                          ? "bg-amber-100 text-amber-900"
                          : "bg-teal-50 text-teal-800"
                    }`}>
                      ทั้งห้อง {roomQ.classroomUsed}/{roomQ.classroomLimit} รอบ ({roomPct}%)
                    </span>
                  </div>

                  <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                    <div className={`h-full rounded-full transition-all duration-300 ${roomBarTone}`} style={{ width: `${roomPct}%` }} />
                  </div>
                  {roomQ.notice && (
                    <p className="mt-2 text-xs font-semibold text-amber-800">{roomQ.notice}</p>
                  )}

                  {teacherQuota.students.length === 0 ? (
                    <p className="mt-3 text-xs text-slate-400">ยังไม่มีข้อมูลการใช้งานโควตา AI ของนักเรียนในวันนี้</p>
                  ) : (
                    <>
                      <p className="mt-3 mb-1.5 text-[11px] text-slate-400 sm:hidden">← เลื่อนซ้าย-ขวาเพื่อดูสถานะและปุ่มอนุมัติ →</p>
                      <div className="overflow-x-auto">
                      <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-[11px] font-bold text-slate-500">
                            <th className="py-2 pr-3">นักเรียน</th>
                            <th className="py-2 pr-3">ใช้ไปวันนี้ (หลัก / Bonus)</th>
                            <th className="py-2 pr-3">สถานะ</th>
                            <th className="py-2 text-right">การจัดการ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {teacherQuota.students.map((row) => (
                            <tr key={row.studentId} className="hover:bg-slate-50/70">
                              <td className="py-2.5 pr-3 font-semibold text-slate-800">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span>{row.studentName || `นักเรียน #${row.studentId}`}</span>
                                  {row.extraReserveApproved > 0 && (
                                    <span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-800">
                                      ครูเสริม +{row.extraReserveApproved}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2.5 pr-3 text-slate-600">
                                <span className="font-bold text-slate-900">{row.totalUsed}/{row.studentLimit}</span>{" "}
                                <span className="text-[11px] text-slate-400">({row.coreTurnsUsed} หลัก · {row.bonusTurnsUsed} Bonus)</span>
                              </td>
                              <td className="py-2.5 pr-3">
                                <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  row.reviewModeOnly
                                    ? "bg-rose-100 text-rose-800"
                                    : row.bonusLockedByReserve || row.warning80
                                      ? "bg-amber-100 text-amber-900"
                                      : "bg-emerald-50 text-emerald-700"
                                }`}>
                                  {row.reviewModeOnly ? "โหมดทบทวน 100%" : row.bonusLockedByReserve ? `ล็อก Bonus (${row.percent}%)` : `${row.percent}%`}
                                </span>
                              </td>
                              <td className="py-2.5 text-right">
                                <button
                                  type="button"
                                  disabled={approvingStudentId === row.studentId}
                                  onClick={() => void handleApproveStudentQuota(row.studentId, row.studentName)}
                                  className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-800 transition hover:bg-teal-100 disabled:opacity-45"
                                >
                                  {approvingStudentId === row.studentId ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Plus className="h-3 w-3" />
                                  )}
                                  อนุมัติโควตาเสริม +5
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      </div>
                    </>
                  )}
                </section>
              );
            })()}

            {/* ตั้งค่าระดับการให้คำใบ้ (Scaffolding Level) กติกาเฉพาะวิชา คาแรกเตอร์ และเอกสารสอน */}
            {activeTab === "ai" && (
              <div className="animate-card-rise min-w-0 w-full">
                <section className="mb-5 min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                  <div className="mb-4 flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700"><SlidersHorizontal className="h-5 w-5" /></div>
                    <div className="min-w-0">
                      <h2 className="font-bold text-slate-900">ระดับการให้คำใบ้ของ AI (Scaffolding Level) & กติกาประจำวิชา</h2>
                      <p className="text-xs text-slate-500">ควบคุมความเข้มข้นของคำใบ้ที่ AI ส่งให้ผู้เรียนในรายวิชานี้โดยไม่บอกเฉลยทันที</p>
                    </div>
                  </div>
                  <div className="grid gap-3 md:grid-cols-3">
                    {SCAFFOLDING_OPTIONS.map((opt) => (
                      <button
                        key={opt.level}
                        type="button"
                        onClick={() => setScaffoldingLevel(opt.level)}
                        className={`rounded-xl border p-3.5 text-left transition ${scaffoldingLevel === opt.level ? "border-indigo-500 bg-indigo-50 ring-2 ring-indigo-100" : "border-slate-200 hover:border-indigo-200"}`}
                      >
                        <p className="text-xs font-bold text-slate-900">{opt.title}</p>
                        <p className="mt-1 text-[11px] leading-5 text-slate-600">{opt.desc}</p>
                      </button>
                    ))}
                  </div>
                  <div className="mt-3 space-y-2.5">
                    <input
                      value={customRulesDraft}
                      onChange={(e) => setCustomRulesDraft(e.target.value)}
                      placeholder="กติกาเพิ่มเติมของครู เช่น ห้ามบอกสูตรลัดก่อนนักเรียนเขียนสมการตั้งต้น"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base outline-none focus:border-indigo-400 sm:text-sm"
                    />
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        โจทย์กลางประจำบทของครู (Core Exercises — AI จะปรับเรื่องราวให้ตรงความสนใจของนักเรียนแต่ละคน + ตอบก่อนดูเฉลย)
                        <textarea
                          value={coreProblemSetDraft}
                          onChange={(e) => setCoreProblemSetDraft(e.target.value)}
                          rows={3}
                          maxLength={8000}
                          placeholder="ใส่โจทย์กลาง 1–3 ข้อ เช่น&#10;1. วัตถุมวล 10 กก. วางบนพื้นราบ μs = 0.4 จงหาแรงเสียดทานสถิตสูงสุด (g = 10 m/s²)&#10;2. ออกแรง 50 N ดึงวัตถุมวล 10 กก. บนพื้นฝืดที่มีแรงเสียดทาน 20 N จงหาความเร่ง"
                          className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-base font-normal leading-6 outline-none focus:border-blue-500 sm:text-sm"
                        />
                      </label>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={!classroomId || savingScaffolding}
                        onClick={() => void saveScaffolding()}
                        className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                      >
                        {savingScaffolding ? "กำลังบันทึก…" : "บันทึกระดับคำใบ้ กติกา และโจทย์กลาง"}
                      </button>
                    </div>
                  </div>
                </section>

                <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[1.1fr_0.9fr]">
                  <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                    <div className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><Sparkles className="h-5 w-5" /></div>
                        <div className="min-w-0">
                          <h2 className="font-bold text-slate-900">เลือกคาแรกเตอร์และสไตล์การสอน</h2>
                          <p className="text-xs text-slate-500">กดที่การ์ดด้านล่างเพื่อดูและเปลี่ยนเป็นสไตล์การสอนอื่น</p>
                        </div>
                      </div>
                    </div>
                    {isLoading ? (
                      <div className="space-y-3 py-1" aria-label="กำลังโหลดคาแรกเตอร์">
                        <div className="flex items-center gap-3 rounded-2xl border border-indigo-100 p-4">
                          <div className="cosmo-skeleton h-16 w-16 shrink-0 rounded-2xl" />
                          <div className="flex-1 space-y-2">
                            <div className="cosmo-skeleton h-4 w-36 rounded-lg" />
                            <div className="cosmo-skeleton h-3 w-full rounded-lg" />
                            <div className="cosmo-skeleton h-3 w-3/4 rounded-lg" />
                          </div>
                        </div>
                      </div>
                    ) : styles.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center">
                        <Brain className="mx-auto mb-3 h-8 w-8 text-slate-300" />
                        <p className="text-sm font-medium text-slate-700">ยังไม่มีห้องเรียนสำหรับตั้งค่าสไตล์</p>
                        <p className="mt-1 text-xs text-slate-500">สร้างห้องเรียนใหม่ที่แท็บ “ห้องเรียน & นักเรียน” ด้านบนก่อน</p>
                      </div>
                    ) : (() => {
                      const activeStyle = styles.find((item) => item.id === selectedStyleId) || styles.find((item) => item.active) || styles[0];
                      const activePreset = CHARACTER_PRESETS.find((preset) => preset.key === activeStyle?.presetKey) || CHARACTER_PRESETS[0];
                      return (
                        <button
                          key={`${activePreset.key}-${styleSwapKey}`}
                          type="button"
                          onClick={() => setIsStylePickerOpen(true)}
                          aria-haspopup="dialog"
                          aria-expanded={isStylePickerOpen}
                          className={`cosmo-shimmer-card group w-full rounded-2xl border border-indigo-400 bg-indigo-50/70 p-4 text-left ring-2 ring-indigo-100 transition hover:-translate-y-0.5 hover:border-indigo-500 hover:shadow-lg ${styleSwapKey > 0 ? "animate-style-swap" : ""}`}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className={`flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br ${activePreset.color} transition-transform duration-300 group-hover:scale-105 group-hover:-rotate-3`}>
                              <Image src={`/personas/${activePreset.key}.svg`} alt={`รูปคาแรกเตอร์${activePreset.name}`} width={64} height={64} unoptimized className="h-16 w-16 object-cover" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                                <div className="flex min-w-0 flex-wrap items-center gap-2">
                                  <h3 className="font-semibold text-slate-900">{activePreset.name}</h3>
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                                    <Check className="h-3 w-3" />กำลังใช้
                                  </span>
                                </div>
                                <span className="inline-flex max-w-full shrink-0 items-center gap-1 rounded-full bg-white/95 px-3 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200 transition group-hover:bg-indigo-600 group-hover:text-white group-hover:shadow-sm">
                                  เปลี่ยนสไตล์ ({styles.length}) <ChevronRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                                </span>
                              </div>
                              <p className="mt-1 break-words text-xs leading-5 text-slate-600">{activePreset.description}</p>
                            </div>
                          </div>
                          <p className="mt-3 border-t border-indigo-200/70 pt-3 text-xs leading-5 text-slate-600">{activePreset.instructions}</p>
                        </button>
                      );
                    })()}
                  </section>

                  <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                    <div className="mb-5 flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600"><BookOpen className="h-5 w-5" /></div>
                        <div className="min-w-0">
                          <h2 className="font-bold text-slate-900">เอกสารการสอน ( PDF )</h2>
                        </div>
                      </div>
                      <input ref={fileInputRef} type="file" accept="application/pdf,.pdf" multiple className="hidden" onChange={(event) => void uploadDocuments(event)} />
                      <input ref={replaceFileInputRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(event) => void handleReplaceDocumentFile(event)} />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={!classroomId || isUploading}
                        className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                          isUploading
                            ? "cursor-wait border-indigo-400 bg-indigo-600 text-white shadow-sm"
                            : "border-indigo-200 text-indigo-700 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-40"
                        }`}
                      >
                        {isUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                        {isUploading
                          ? `กำลังอัปโหลด${uploadProgress ? ` (${uploadProgress.current}/${uploadProgress.total})` : "…"}`
                          : "เพิ่มเอกสาร PDF"}
                      </button>
                    </div>

                    {isUploading && (
                      <div role="status" aria-live="polite" className="mb-3 rounded-2xl border border-indigo-200 bg-indigo-50/80 p-3.5">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
                            <Loader2 className="h-5 w-5 animate-spin" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-extrabold text-indigo-950">
                              กำลังอัปโหลดและให้ AI อ่านเอกสาร
                              {uploadProgress ? ` (ไฟล์ที่ ${uploadProgress.current}/${uploadProgress.total})` : "…"}
                            </p>
                            {uploadProgress?.fileName && (
                              <p className="mt-0.5 truncate text-xs font-semibold text-indigo-800">{uploadProgress.fileName}</p>
                            )}
                            <p className="mt-0.5 text-[11px] text-indigo-700/80">
                              ระบบกำลังบันทึกไฟล์และสกัดเนื้อหา กรุณารอสักครู่…
                            </p>
                          </div>
                        </div>
                        <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-indigo-200/70">
                          <div
                            className="h-full animate-pulse rounded-full bg-indigo-600 transition-all duration-500"
                            style={{ width: uploadProgress ? `${Math.max(20, Math.round(((uploadProgress.current - 0.35) / uploadProgress.total) * 100))}%` : "65%" }}
                          />
                        </div>
                      </div>
                    )}

                    {isDocumentsLoading ? (
                      <div className="space-y-2.5" aria-label="กำลังโหลดเอกสาร">
                        {[0, 1].map((idx) => (
                          <div key={idx} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3">
                            <div className="cosmo-skeleton h-10 w-10 shrink-0 rounded-xl" />
                            <div className="flex-1 space-y-2">
                              <div className="cosmo-skeleton h-3.5 w-48 rounded-lg" />
                              <div className="cosmo-skeleton h-3 w-28 rounded-lg" />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : courseDocuments.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center">
                        <FileText className="mx-auto mb-3 h-8 w-8 text-slate-300" />
                        <p className="text-sm font-medium text-slate-700">ยังไม่มีเอกสารในรายวิชานี้</p>
                        <p className="mt-1 text-xs text-slate-500">เพิ่ม PDF เพื่อให้ AI ใช้เป็นเนื้อหาเสริมกับทุกคาแรกเตอร์</p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {courseDocuments.map((document) => {
                          const isEditing = editingDocId === document.id;
                          const isBusyDoc = savingDocId === document.id || deletingDocId === document.id || replacingDocId === document.id || reindexingDocId === document.id;
                          return (
                            <article key={document.id} className="rounded-xl border border-slate-200 bg-white p-3 transition hover:border-indigo-200">
                              {isEditing ? (
                                <div className="space-y-2.5">
                                  <div className="flex items-center gap-2">
                                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600"><FileText className="h-4 w-4" /></div>
                                    <input
                                      type="text"
                                      value={editingDocName}
                                      onChange={(e) => setEditingDocName(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") { e.preventDefault(); void saveRenameDocument(document); }
                                        if (e.key === "Escape") { setEditingDocId(null); setEditingDocName(""); }
                                      }}
                                      maxLength={255}
                                      placeholder="ชื่อเอกสาร (.pdf)"
                                      className="min-w-0 flex-1 rounded-xl border border-indigo-300 px-3 py-1.5 text-base text-slate-800 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100 sm:text-sm"
                                    />
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      disabled={isBusyDoc}
                                      onClick={() => triggerReplaceDocument(document)}
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-40"
                                    >
                                      <UploadCloud className="h-3.5 w-3.5" />
                                      {replacingDocId === document.id ? "กำลังอัปโหลดไฟล์ใหม่…" : "เปลี่ยนไฟล์ PDF ใหม่"}
                                    </button>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={isBusyDoc}
                                        onClick={() => { setEditingDocId(null); setEditingDocName(""); }}
                                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                                      >
                                        ยกเลิก
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusyDoc || !editingDocName.trim()}
                                        onClick={() => void saveRenameDocument(document)}
                                        className="cosmo-user-bubble inline-flex items-center gap-1 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                                      >
                                        <Check className="h-3.5 w-3.5" />
                                        {savingDocId === document.id ? "กำลังบันทึก…" : "บันทึกชื่อ"}
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                                  <div className="flex min-w-0 flex-1 items-center gap-3">
                                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600"><FileText className="h-5 w-5" /></div>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                        <p className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800" title={document.fileName}>{document.fileName}</p>
                                        <span
                                          className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                            (document.vectorCount ?? 0) > 0
                                              ? "bg-emerald-100 text-emerald-800"
                                              : "bg-amber-100 text-amber-800"
                                          }`}
                                        >
                                          Vector {document.vectorCount ?? 0}/{document.chunkCount ?? 0}
                                        </span>
                                      </div>
                                      <p className="text-xs text-slate-500">เพิ่มเมื่อ {new Date(document.uploadedAt).toLocaleString("th-TH")}</p>
                                    </div>
                                  </div>
                                  <div className="flex shrink-0 flex-wrap items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={isBusyDoc}
                                      onClick={() => void handleReindexDocument(document)}
                                      title="สแกน PDF และสร้าง Vector ใหม่"
                                      aria-label={`สแกน PDF และสร้าง Vector ใหม่ ${document.fileName}`}
                                      className="rounded-lg p-2 text-slate-500 transition hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-40"
                                    >
                                      <RefreshCw className={`h-4 w-4 ${reindexingDocId === document.id ? "animate-spin text-emerald-600" : ""}`} />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusyDoc}
                                      onClick={() => void viewCourseDocument(document)}
                                      title="เปิดดูเอกสาร PDF"
                                      aria-label={`เปิดดูเอกสาร ${document.fileName}`}
                                      className="rounded-lg p-2 text-slate-500 transition hover:bg-sky-50 hover:text-sky-700 disabled:opacity-40"
                                    >
                                      <Eye className="h-4 w-4" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusyDoc}
                                      onClick={() => startEditDocument(document)}
                                      title="แก้ไขชื่อหรือเปลี่ยนไฟล์เอกสาร"
                                      aria-label={`แก้ไขเอกสาร ${document.fileName}`}
                                      className="rounded-lg p-2 text-slate-500 transition hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-40"
                                    >
                                      <PencilLine className="h-4 w-4" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusyDoc}
                                      onClick={() => void deleteCourseDocument(document)}
                                      title="ลบเอกสารนี้"
                                      aria-label={`ลบเอกสาร ${document.fileName}`}
                                      className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </article>
                          );
                        })}
                        <p className="pt-1 text-[11px] text-slate-500">เลือก PDF ได้หลายไฟล์ ขนาดไม่เกิน 25 MB ต่อไฟล์ · กดปุ่มดินสอเพื่อเปลี่ยนชื่อหรืออัปเดตไฟล์ใหม่</p>
                      </div>
                    )}
                  </section>
                </div>
              </div>
            )}

            {/* วินิจฉัยผู้เรียนรายบุคคล + ค้นหาชื่อ/รหัสนักเรียน + เลือกดูทีละคน + วิเคราะห์จุดอ่อน + สุ่มสอบปากเปล่า */}
            {activeTab === "students" && (
              <section className="animate-card-rise min-w-0 w-full overflow-x-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><Users className="h-5 w-5" /></div>
                    <div className="min-w-0">
                      <h2 className="font-bold text-slate-900">วินิจฉัยพฤติกรรม จุดอ่อนรายบุคคล & สุ่มสอบปากเปล่า ({engagement.length} คนในห้องนี้)</h2>
                      <p className="text-xs text-slate-500">ค้นหาด้วยชื่อหรือรหัสนักเรียน แล้วแตะเลือกนักเรียนเพื่อดูรายละเอียด</p>
                    </div>
                  </div>
                </div>

                {engagement.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">
                    <p>ยังไม่มีนักเรียนในห้องเรียนนี้ — เพิ่มหรือสร้างนักเรียนเข้าห้องได้ที่เมนู “ห้องเรียน & นักเรียน”</p>
                    <button
                      type="button"
                      onClick={() => setActiveTab("classroom")}
                      className="cosmo-action-chip mt-3 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold"
                    >
                      <Users className="h-3.5 w-3.5" /> ไปจัดการรายชื่อนักเรียน
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[290px_minmax(0,1fr)]">
                    {/* ซ้าย: ช่องค้นหาชื่อ/รหัสนักเรียน + รายชื่อเลือกดูทีละคน (บนมือถือซ่อนเมื่อกำลังดูรายละเอียด) */}
                    <div className={`${mobileShowStudentDetail && activeStudent ? "hidden xl:block" : "block"} rounded-2xl border border-indigo-100 bg-indigo-50/35 p-3`}>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-400" />
                        <input
                          type="text"
                          value={studentSearch}
                          onChange={(e) => setStudentSearch(e.target.value)}
                          placeholder="ค้นหาชื่อ หรือ รหัสนักเรียน…"
                          className="w-full rounded-xl border border-indigo-200 bg-white py-2.5 pl-9 pr-8 text-base text-slate-800 outline-none placeholder:text-slate-400 focus:border-violet-400 focus:ring-2 focus:ring-violet-100 sm:py-2 sm:text-xs"
                        />
                        {studentSearch && (
                          <button
                            type="button"
                            onClick={() => setStudentSearch("")}
                            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            aria-label="ล้างคำค้นหา"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="mt-2 flex items-center justify-between px-1 text-[11px] text-slate-500">
                        <span>{studentSearchQuery ? `พบ ${filteredStudents.length} จาก ${engagement.length} คน` : `รายชื่อทั้งหมด (${engagement.length} คน)`}</span>
                        {studentSearchQuery && (
                          <button type="button" onClick={() => setStudentSearch("")} className="font-semibold text-violet-600 hover:underline">
                            แสดงทั้งหมด
                          </button>
                        )}
                      </div>

                      {filteredStudents.length === 0 ? (
                        <div className="mt-3 rounded-xl border border-dashed border-indigo-200 bg-white/80 px-3 py-8 text-center">
                          <Search className="mx-auto mb-2 h-6 w-6 text-indigo-300" />
                          <p className="text-xs font-semibold text-slate-700">ไม่พบนักเรียนที่ตรงกับ “{studentSearch}”</p>
                          <p className="mt-1 text-[11px] text-slate-400">ลองค้นหาด้วยชื่อเล่น ชื่อจริง หรือรหัสนักเรียน</p>
                        </div>
                      ) : (
                        <div className="mt-2.5 max-h-[34rem] space-y-1.5 overflow-y-auto pr-1">
                          {filteredStudents.map((item) => {
                            const isSelected = activeStudent?.id === item.id;
                            const riskScore = item.riskScore ?? 0;
                            const riskLevel = item.riskLevel || (riskScore >= 70 ? "HIGH" : riskScore >= 40 ? "MEDIUM" : "LOW");
                            const riskBadge = riskLevel === "HIGH" ? "bg-rose-100 text-rose-800" : riskLevel === "MEDIUM" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800";
                            const topicValues = Object.values(item.progressByTopic || {});
                            const avgProgress = topicValues.length > 0
                              ? Math.round(topicValues.reduce((sum, val) => sum + val, 0) / topicValues.length)
                              : 0;
                            const masteredLabels = Object.entries(item.progressByTopic || {})
                              .filter(([key, val]) => Boolean(key.trim()) && typeof val === "number" && Number.isFinite(val) && val >= 100)
                              .sort((left, right) => right[1] - left[1])
                              .map(([key]) => topicLabel(key, subjectName));
                            const goal = goalItems.find(
                              (g) => (item.studentId != null && (g as { studentId?: number }).studentId === item.studentId) || g.studentName === item.studentName,
                            );
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => openStudentDetail(item.id)}
                                className={`flex w-full items-center gap-2.5 rounded-xl border p-2.5 text-left transition ${isSelected
                                  ? "border-violet-400 bg-white shadow-sm ring-2 ring-violet-100"
                                  : "border-transparent bg-white/75 hover:border-indigo-200 hover:bg-white"
                                  }`}
                              >
                                <div className={`flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-extrabold ${isSelected ? "cosmo-user-bubble text-white" : "bg-indigo-100 text-indigo-700"
                                  }`}>
                                  {item.avatarData ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={item.avatarData} alt={item.studentName} className="h-full w-full object-cover" />
                                  ) : (
                                    item.studentName.trim().slice(0, 1) || "น"
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-1.5">
                                    <p className={`truncate text-xs ${isSelected ? "font-extrabold text-violet-900" : "font-bold text-slate-800"}`}>
                                      {item.studentName}
                                    </p>
                                    <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${riskBadge}`}>
                                      {riskScore}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                                    {item.studentCode && <span className="font-semibold text-indigo-600">#{item.studentCode}</span>}
                                    <span>{item.gradeLevel || school.gradeLevel || "นักเรียน"}</span>
                                    <span>· เข้าใจ {avgProgress}%</span>
                                    {masteredLabels.length > 0 && (
                                      <span
                                        title={`เหรียญบทเรียน 100%: ${masteredLabels.join(", ")}`}
                                        className="inline-flex items-center gap-0.5 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-900"
                                      >
                                        <span aria-hidden="true">🏅</span>
                                        <span>{masteredLabels.length} เหรียญบท</span>
                                      </span>
                                    )}
                                    {goal && (
                                      <>
                                        <span className="inline-flex items-center gap-0.5 text-amber-600">
                                          · <Award className="h-2.5 w-2.5" />ขั้น {goal.stage}/5
                                        </span>
                                        {goal.dreamCareer && (
                                          <span className="rounded-full border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                                            {goal.dreamCareer}
                                          </span>
                                        )}
                                        {(goal.dreamCareer || (goal.bonusSolvedCount ?? 0) > 0) && (
                                          <span className="rounded-full border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                                            โจทย์ Bonus {goal.bonusSolvedCount ?? 0} ข้อ
                                          </span>
                                        )}
                                      </>
                                    )}
                                  </div>
                                </div>
                                <ChevronRight className={`h-4 w-4 shrink-0 transition ${isSelected ? "text-violet-600 translate-x-0.5" : "text-slate-300"}`} />
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* ขวา: รายละเอียดการวินิจฉัยของนักเรียนที่เลือกทีละ 1 คน (บนมือถือโชว์เต็มหน้าพร้อมปุ่มกลับรายชื่อ) */}
                    {activeStudent ? (
                      <div key={activeStudent.id} className={`${mobileShowStudentDetail ? "block" : "hidden xl:block"} animate-card-rise min-w-0 w-full max-w-full overflow-x-hidden rounded-2xl border border-indigo-100 bg-white p-3.5 shadow-xs sm:p-5`}>
                        <div className="mb-3 flex min-w-0 items-center justify-between gap-2 xl:hidden">
                          <button
                            type="button"
                            onClick={() => setMobileShowStudentDetail(false)}
                            className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                          >
                            <ArrowLeft className="h-3.5 w-3.5" /> กลับรายชื่อนักเรียน
                          </button>
                          <span className="text-[11px] font-semibold text-slate-400">
                            คนที่ {activeIndex + 1}/{filteredStudents.length}
                          </span>
                        </div>
                        <div className="mb-4 flex min-w-0 flex-col gap-2.5 border-b border-indigo-100 pb-4 sm:flex-row sm:items-start sm:justify-between">
                          <div className="flex min-w-0 flex-1 items-start gap-3">
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-indigo-200 bg-indigo-100 text-sm font-extrabold text-indigo-700">
                              {activeStudent.avatarData ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={activeStudent.avatarData} alt={activeStudent.studentName} className="h-full w-full object-cover" />
                              ) : (
                                activeStudent.studentName.trim().slice(0, 1) || "น"
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <h3 className="break-words text-lg font-extrabold text-slate-900">{activeStudent.studentName}</h3>
                              {activeStudent.studentCode && (
                                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                                  #{activeStudent.studentCode}
                                </span>
                              )}
                              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${activeStudentRiskStyle}`}>
                                <ShieldAlert className="h-3.5 w-3.5 shrink-0" /> ความเสี่ยง {activeStudentRiskScore}/100 ({activeStudentRiskLevel})
                              </span>
                              {(activeStudent.peakRiskScore ?? 0) > activeStudentRiskScore && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                                  ลดลงจากสูงสุด {activeStudent.peakRiskScore}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 break-words text-xs text-slate-500">
                              {activeStudent.gradeLevel || school.gradeLevel || "ไม่ระบุระดับชั้น"} · {activeStudent.updatedAt ? `อัปเดตล่าสุด ${new Date(activeStudent.updatedAt).toLocaleString("th-TH")}` : "ยังไม่เริ่มใช้งาน"}
                            </p>
                            </div>
                          </div>

                          {filteredStudents.length > 1 && (
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className="mr-1 text-[11px] font-semibold text-slate-400">
                                {activeIndex + 1}/{filteredStudents.length}
                              </span>
                              <button
                                type="button"
                                disabled={!activeStudentHasPrev}
                                onClick={() => { if (activeStudentHasPrev) openStudentDetail(filteredStudents[activeIndex - 1].id); }}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-indigo-200 text-indigo-700 hover:bg-indigo-50 disabled:opacity-35"
                                aria-label="นักเรียนคนก่อนหน้า"
                              >
                                <ChevronLeft className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                disabled={!activeStudentHasNext}
                                onClick={() => { if (activeStudentHasNext) openStudentDetail(filteredStudents[activeIndex + 1].id); }}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-indigo-200 text-indigo-700 hover:bg-indigo-50 disabled:opacity-35"
                                aria-label="นักเรียนคนถัดไป"
                              >
                                <ChevronRight className="h-4 w-4" />
                              </button>
                            </div>
                          )}
                        </div>

                        {(() => {
                          const activeMasteredLabels = Object.entries(activeStudent.progressByTopic || {})
                            .filter(([k, v]) => Boolean(k.trim()) && typeof v === "number" && Number.isFinite(v) && v >= 100)
                            .sort((left, right) => right[1] - left[1])
                            .map(([key]) => ({ key, label: topicLabel(key, subjectName) }));
                          if (!activeStudentGoal && activeMasteredLabels.length === 0) return null;
                          return (
                            <div className="mb-4 flex min-w-0 flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                              {activeStudentGoal ? (
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white shadow-xs">
                                  <GoalItemArtwork theme={activeStudentGoal.itemTheme} stage={activeStudentGoal.stage} size={42} />
                                </div>
                              ) : (
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-2xl ring-2 ring-amber-300">
                                  <span aria-hidden="true">🏅</span>
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                  {activeStudentGoal && (
                                    <p className="text-xs font-bold text-indigo-900">ไอเทมเป้าหมาย: {activeStudentGoal.stageTitle} ({activeStudentGoal.xp} XP)</p>
                                  )}
                                  {activeMasteredLabels.map((badge) => (
                                    <span
                                      key={badge.key}
                                      className="inline-flex max-w-full items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-extrabold text-amber-950"
                                    >
                                      <span aria-hidden="true">🏅</span>
                                      <span className="truncate">{badge.label} 100%</span>
                                    </span>
                                  ))}
                                  {activeStudentGoal?.dreamCareer && (
                                    <span className="max-w-full truncate rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-800">
                                      อาชีพ: {activeStudentGoal.dreamCareer}
                                    </span>
                                  )}
                                  {activeStudentGoal && (
                                    <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                                      โจทย์ Bonus {activeStudentGoal.bonusSolvedCount ?? 0} ข้อ
                                    </span>
                                  )}
                                </div>
                                {activeStudentGoal && (
                                  <p className="mt-0.5 max-w-full truncate text-xs text-slate-600">
                                    เป้าหมายศึกษาต่อ: {activeStudentGoal.targetMajor} · คิดแก้โจทย์เองสำเร็จ {activeStudentGoal.honestTurns} ครั้ง
                                    {activeStudentGoal.learningStyle ? ` · สไตล์: ${activeStudentGoal.learningStyle}` : ""}
                                  </p>
                                )}
                                {activeStudentGoal?.personaSummary && (
                                  <p className="mt-1 break-words [overflow-wrap:anywhere] rounded-lg border border-teal-200/80 bg-white px-2.5 py-1 text-[11px] text-slate-700">
                                    <span className="font-bold text-teal-800">บุคลิก &amp; Persona: </span>
                                    {activeStudentGoal.personaSummary}
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        })()}

                        <div className="grid min-w-0 grid-cols-2 gap-2.5 sm:grid-cols-4">
                          <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50 p-3">
                            <p className="flex items-center gap-1 text-[11px] text-slate-500"><MessageCircle className="h-3.5 w-3.5 shrink-0 text-indigo-500" /> ตอบ/ถาม</p>
                            <p className="mt-0.5 text-base font-bold text-slate-900">{activeStudent.answerCount} รอบ</p>
                          </div>
                          <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50 p-3">
                            <p className="flex items-center gap-1 text-[11px] text-slate-500"><PencilLine className="h-3.5 w-3.5 shrink-0 text-indigo-500" /> พิมพ์แก้ไข</p>
                            <p className="mt-0.5 text-base font-bold text-slate-900">{activeStudent.editCount} ครั้ง</p>
                          </div>
                          <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50 p-3">
                            <p className="flex items-center gap-1 text-[11px] text-slate-500"><Trash2 className="h-3.5 w-3.5 shrink-0 text-slate-500" /> ลบข้อความ</p>
                            <p className="mt-0.5 text-base font-bold text-slate-900">{activeStudent.deleteCount ?? 0} ครั้ง</p>
                          </div>
                          <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50 p-3">
                            <p className="flex items-center gap-1 text-[11px] text-slate-500"><ClipboardList className="h-3.5 w-3.5 shrink-0 text-fuchsia-500" /> วางข้อความ</p>
                            <p className="mt-0.5 text-base font-bold text-slate-900">{activeStudent.pasteCount} ครั้ง</p>
                          </div>
                          <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50 p-3">
                            <p className="flex items-center gap-1 text-[11px] text-slate-500"><Eye className="h-3.5 w-3.5 shrink-0 text-rose-500" /> สลับแท็บ</p>
                            <p className="mt-0.5 text-base font-bold text-slate-900">{activeStudent.tabSwitchCount ?? 0} ครั้ง</p>
                          </div>
                          <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50 p-3">
                            <p className="flex items-center gap-1 text-[11px] text-slate-500"><HelpCircle className="h-3.5 w-3.5 shrink-0 text-amber-600" /> ขอคำใบ้</p>
                            <p className="mt-0.5 text-base font-bold text-slate-900">{activeStudent.hintRequestCount ?? 0} ครั้ง</p>
                          </div>
                          <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50 p-3">
                            <p className="flex items-center gap-1 text-[11px] text-slate-500"><Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" /> คิดแก้โจทย์เอง</p>
                            <p className="mt-0.5 text-base font-bold text-slate-900">{activeStudent.selfSolvedCount ?? 0} ครั้ง</p>
                          </div>
                          <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50 p-3">
                            <p className="flex items-center gap-1 text-[11px] text-slate-500"><Clock3 className="h-3.5 w-3.5 shrink-0 text-sky-600" /> เวลาเรียนสะสม</p>
                            <p className="mt-0.5 text-base font-bold text-slate-900">{Math.floor(activeStudent.activeSeconds / 60)} นาที</p>
                          </div>
                        </div>

                        {activeStudent.riskFlags && activeStudent.riskFlags.length > 0 && (
                          <div className="mt-4 min-w-0 break-words [overflow-wrap:anywhere] rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                            <strong>สัญญาณพฤติกรรมที่ตรวจพบ:</strong> {activeStudent.riskFlags.join(" · ")}
                          </div>
                        )}

                        {activeStudent.riskEvents && activeStudent.riskEvents.length > 0 && (() => {
                          const riskOnlyCount = activeStudent.riskEvents.filter((ev) => ev.type !== "DECAY").length;
                          const visibleEvents = [...activeStudent.riskEvents]
                            .reverse()
                            .filter((ev) => (riskTimelineFilter === "RISK" ? ev.type !== "DECAY" : true));
                          const formatEventTime = (iso?: string) => {
                            if (!iso) return "";
                            const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : `${iso}Z`;
                            const dt = new Date(normalized);
                            return Number.isNaN(dt.getTime())
                              ? ""
                              : dt.toLocaleString("th-TH", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
                          };
                          return (
                          <div className="mt-4 min-w-0 rounded-2xl border border-indigo-100 bg-indigo-50/35 p-3.5">
                            <div className="mb-2.5 flex min-w-0 flex-wrap items-center justify-between gap-2">
                              <p className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-violet-600" />
                                ไทม์ไลน์หลักฐานพฤติกรรมความเสี่ยง (ล่าสุดอยู่บนสุด)
                              </p>
                              <div className="inline-flex max-w-full flex-wrap rounded-full border border-indigo-200 bg-white p-0.5 text-[10px] font-bold">
                                <button
                                  type="button"
                                  onClick={() => setRiskTimelineFilter("ALL")}
                                  className={`rounded-full px-2.5 py-0.5 transition ${riskTimelineFilter === "ALL" ? "bg-indigo-600 text-white" : "text-slate-500 hover:text-indigo-700"}`}
                                >
                                  ทั้งหมด ({activeStudent.riskEvents.length})
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRiskTimelineFilter("RISK")}
                                  className={`rounded-full px-2.5 py-0.5 transition ${riskTimelineFilter === "RISK" ? "bg-amber-500 text-white" : "text-slate-500 hover:text-amber-700"}`}
                                >
                                  เฉพาะเสี่ยง ({riskOnlyCount})
                                </button>
                              </div>
                            </div>
                            {visibleEvents.length === 0 ? (
                              <p className="rounded-xl border border-dashed border-indigo-200 bg-white/70 px-3 py-4 text-center text-[11px] text-slate-500">
                                ยังไม่พบเหตุการณ์ความเสี่ยงในรายการนี้
                              </p>
                            ) : (
                            <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                              {visibleEvents.map((ev, idx) => {
                                const isDecay = ev.type === "DECAY";
                                const timeLabel = formatEventTime(ev.at);
                                return (
                                  <div
                                    key={idx}
                                    className={`min-w-0 rounded-xl border px-3 py-2 text-xs ${isDecay
                                      ? "border-emerald-200 bg-emerald-50/75 text-emerald-950"
                                      : "border-amber-200/80 bg-white text-slate-800"
                                      }`}
                                  >
                                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5">
                                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${isDecay ? "bg-emerald-600 text-white" : "bg-amber-100 text-amber-900"
                                          }`}>
                                          {isDecay ? "ฟื้นฟูคะแนน" : `ความเสี่ยงรอบนี้ ${ev.turnScore ?? 0}`}
                                        </span>
                                        <span className="text-[11px] font-semibold text-slate-600">
                                          {ev.scoreBefore ?? 0} → {ev.scoreAfter ?? 0}/100
                                        </span>
                                        {ev.aiFlag && ev.aiFlag !== "NONE" && (
                                          <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-800">
                                            AI: {ev.aiFlag}
                                          </span>
                                        )}
                                      </div>
                                      {timeLabel && (
                                        <span className="text-[10px] text-slate-400">
                                          {timeLabel}
                                        </span>
                                      )}
                                    </div>
                                    {ev.reasons && ev.reasons.length > 0 && (
                                      <p className="mt-1 break-words [overflow-wrap:anywhere] text-[11px] font-medium">{ev.reasons.join(" · ")}</p>
                                    )}
                                    {ev.snippet && (
                                      <p className="mt-1 truncate text-[10px] text-slate-500">ข้อความ: “{ev.snippet}”</p>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                            )}
                          </div>
                          );
                        })()}

                        {activeStudent.hintSequence && activeStudent.hintSequence.length > 0 && (
                          <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
                            <p className="mb-2 text-xs font-bold text-slate-700">ลำดับการขอคำใบ้</p>
                            <div className="flex flex-wrap gap-1.5">
                              {activeStudent.hintSequence.map((h, i) => (
                                <span key={i} className="rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200">
                                  #{i + 1} {h.topic || "บทเรียน"} (Lv.{h.level || 2})
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="mt-4 rounded-2xl border border-slate-200 p-3.5">
                          <p className="mb-2.5 text-xs font-bold text-slate-700">ความคืบหน้าแยกตามหัวข้อ</p>
                          {activeStudentTopics.length === 0 ? (
                            <p className="text-xs text-slate-400">นักเรียนยังไม่ได้เริ่มทำแบบฝึกหัดหรือตอบคำถามในหัวข้อใด</p>
                          ) : (
                            <div className="space-y-2.5">
                              {activeStudentTopics.map(([key, value]) => (
                                <div key={key}>
                                  <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                                    <span className="truncate font-medium text-slate-700">{topicLabel(key, subjectName)}</span>
                                    <span className="shrink-0 font-bold text-indigo-700">{value}%</span>
                                  </div>
                                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                                    <div className="h-full rounded-full bg-blue-600" style={{ width: `${value}%` }} />
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="mt-5 flex min-w-0 flex-wrap gap-2">
                          {!isAdminRole && (
                            <button
                              type="button"
                              onClick={() => void loadStudentTranscript(activeStudent.id)}
                              className="inline-flex min-w-[140px] flex-1 items-center justify-center gap-1.5 rounded-2xl border border-indigo-200 bg-white px-4 py-2.5 text-xs font-bold text-indigo-800 hover:bg-indigo-50"
                            >
                              <MessageSquareText className="h-4 w-4 shrink-0 text-violet-600" /> {showTranscript ? "ซ่อนประวัติแชต AI" : "ดูประวัติแชตกับ AI"}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={activeStudent.id <= 0 || analyzingStudentId === activeStudent.id}
                            onClick={() => void analyzeWeakness(activeStudent.id)}
                            className="cosmo-action-chip inline-flex min-w-[140px] flex-1 items-center justify-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-bold disabled:opacity-50"
                          >
                            <Sparkles className="h-4 w-4 shrink-0" /> {analyzingStudentId === activeStudent.id ? "กำลังวิเคราะห์จุดอ่อน…" : "วิเคราะห์จุดอ่อน (AI)"}
                          </button>
                          <button
                            type="button"
                            disabled={activeStudent.id <= 0 || loadingOralQuizId === activeStudent.id}
                            onClick={() => void generateOralQuiz(activeStudent.id)}
                            className="cosmo-user-bubble inline-flex min-w-[140px] flex-1 items-center justify-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50"
                          >
                            <Mic className="h-4 w-4 shrink-0" /> {loadingOralQuizId === activeStudent.id ? "กำลังสุ่มคำถาม…" : "สุ่มคำถามสอบปากเปล่า"}
                          </button>
                        </div>

                        {isAdminRole && (
                          <div className="mt-3 flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs font-medium text-amber-900">
                            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                            <span>{PDPA_CHAT_LOCK_NOTICE}</span>
                          </div>
                        )}

                        {!isAdminRole && showTranscript && (
                          <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5">
                            <div className="mb-2 flex items-center justify-between">
                              <p className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                                <MessageSquareText className="h-4 w-4 text-violet-600" /> ประวัติการสนทนาระหว่างนักเรียนกับ AI Tutor ({transcriptMessages.length} ข้อความ)
                              </p>
                            </div>
                            {transcriptPdpaBlocked ? (
                              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-3 text-xs font-medium text-amber-900">
                                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                                <span>{PDPA_CHAT_LOCK_NOTICE}</span>
                              </div>
                            ) : loadingTranscript ? (
                              <p className="py-5 text-center text-xs text-slate-500">กำลังโหลดประวัติการสนทนา…</p>
                            ) : transcriptMessages.length === 0 ? (
                              <p className="rounded-xl border border-dashed border-slate-200 bg-white px-3 py-5 text-center text-xs text-slate-400">
                                ยังไม่มีประวัติการสนทนากับ AI Tutor ของนักเรียนคนนี้ในห้องนี้
                              </p>
                            ) : (
                              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                                {transcriptMessages.map((msg) => (
                                  <div key={msg.id} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                                    <div className={`max-w-[88%] min-w-0 overflow-x-hidden rounded-2xl px-3 py-2 text-xs leading-5 ${msg.role === "user"
                                      ? "bg-indigo-600 text-white"
                                      : "border border-slate-200 bg-white text-slate-800"
                                      }`}>
                                      <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[10px] opacity-75">
                                        <span className="font-bold">{msg.role === "user" ? activeStudent.studentName : "LearnZy AI"}</span>
                                        {msg.hasImage && (
                                          <span className="inline-flex items-center gap-0.5 rounded-full bg-white/20 px-1.5 py-0.5">
                                            <ImageIcon className="h-2.5 w-2.5" /> แนบรูปโจทย์
                                          </span>
                                        )}
                                        {msg.questionPivoted && (
                                          <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-amber-800">สุ่มปรับโจทย์</span>
                                        )}
                                        {msg.topicKey && (
                                          <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-slate-600">{topicLabel(msg.topicKey, subjectName)}</span>
                                        )}
                                        {msg.createdAt && (
                                          <span>{new Date(msg.createdAt).toLocaleString("th-TH")}</span>
                                        )}
                                      </div>
                                      {msg.role === "assistant" ? (
                                        <div className="min-w-0 break-words [overflow-wrap:anywhere] text-xs leading-6">
                                          <RichMarkdown content={msg.content} />
                                        </div>
                                      ) : (
                                        <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{msg.content}</p>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {activeStudent.weaknessSummary && (
                          <div className="mt-4 min-w-0 break-words [overflow-wrap:anywhere] rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 text-slate-800">
                            <p className="mb-2 text-xs font-bold text-indigo-900">ผลวิเคราะห์จุดอ่อนรายบุคคล</p>
                            <RichMarkdown content={activeStudent.weaknessSummary} />
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex min-h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-indigo-200 bg-indigo-50/20 p-6 text-center">
                        <Users className="mb-2 h-8 w-8 text-indigo-300" />
                        <p className="text-sm font-semibold text-slate-700">เลือกนักเรียนจากรายชื่อด้านซ้ายเพื่อดูรายละเอียด</p>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* แชตกับนักเรียนสไตล์ Messenger (หน้ารายชื่อ -> กดเข้าไปคุยรายคน) ในพื้นที่หลัก */}
            {activeTab === "chat" && (
              <section
                className="animate-card-rise flex h-[calc(100dvh-14.5rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm sm:h-[calc(100dvh-13.5rem)] lg:h-[min(42rem,calc(100dvh-11rem))] lg:min-h-[30rem]"
                aria-label="แชตกับนักเรียน"
              >
                {(isAdminRole || inboxPdpaBlocked) ? (
                  <>
                    <header className="flex items-center gap-3 border-b border-indigo-100 bg-indigo-50/50 px-5 py-4">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                        <ShieldAlert className="h-5 w-5" />
                      </div>
                      <div>
                        <h2 className="font-bold text-slate-900">แชตกับนักเรียน</h2>
                        <p className="text-xs text-slate-500">จำกัดสิทธิ์ตามนโยบายคุ้มครองข้อมูลส่วนบุคคล (PDPA)</p>
                      </div>
                    </header>
                    <div className="flex flex-1 flex-col items-center justify-center bg-amber-50/30 p-6 text-center">
                      <ShieldAlert className="mb-3 h-10 w-10 text-amber-500" />
                      <p className="max-w-md text-sm font-bold text-slate-800">{PDPA_CHAT_LOCK_NOTICE}</p>
                    </div>
                  </>
                ) : !selectedChatEntry ? (
                  <>
                    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 bg-indigo-50/50 px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
                          <MessageCircle className="h-5 w-5" />
                        </div>
                        <div>
                          <h2 className="font-bold text-slate-900">แชตกับนักเรียน</h2>
                          <p className="text-xs text-slate-500">
                            {inboxByStudent.length > 0
                              ? `เลือกรายชื่อนักเรียนเพื่อเปิดอ่านและตอบกลับ (${inboxByStudent.length} แชต) · คลิกขวาเพื่อทำเครื่องหมายว่าอ่านแล้ว`
                              : "ยังไม่มีข้อความเข้าในห้องเรียนนี้"}
                          </p>
                        </div>
                      </div>
                      {totalUnreadCount > 0 && (
                        <span className="rounded-full bg-rose-100 px-3 py-1 text-xs font-bold text-rose-700">
                          ยังไม่ได้อ่าน {totalUnreadCount} ข้อความ
                        </span>
                      )}
                    </header>

                    {inboxByStudent.length === 0 ? (
                      <div className="flex flex-1 flex-col items-center justify-center bg-indigo-50/20 p-6 text-center">
                        <MessageCircle className="mb-2.5 h-9 w-9 text-indigo-300" />
                        <p className="text-sm font-semibold text-slate-700">ยังไม่มีข้อความจากนักเรียน</p>
                        <p className="mt-1 text-xs text-slate-500">เมื่อนักเรียนส่งข้อความจากช่อง “คุยกับครูจริง” ระบบจะแจ้งเตือนและแสดงรายชื่อที่นี่ทันที</p>
                      </div>
                    ) : (
                      <div className="flex-1 divide-y divide-indigo-50 overflow-y-auto bg-white">
                        {inboxByStudent.map(([studentName, messages]) => {
                          const lastMessage = messages.at(-1);
                          const unread = unreadByStudent[studentName] || 0;
                          const hasAttention = unread > 0;
                          const gradeLabel = lastMessage?.gradeLevel || messages[0]?.gradeLevel || "";
                          const lastTime = formatChatTime(lastMessage?.createdAt);
                          const lastBody = lastMessage?.unsent
                            ? (lastMessage.sender === "TEACHER" ? "คุณยกเลิกส่งข้อความแล้ว" : "ยกเลิกส่งข้อความแล้ว")
                            : lastMessage?.messageText?.trim()
                            || (lastMessage?.attachmentKind === "IMAGE"
                              ? "📷 ส่งรูปภาพ"
                              : lastMessage?.attachmentName
                                ? `📎 ${lastMessage.attachmentName}`
                                : "");
                          const previewText = lastMessage
                            ? `${lastMessage.sender === "TEACHER" && !lastMessage.unsent ? "คุณ: " : ""}${lastBody}`
                            : "";
                          return (
                            <button
                              key={studentName}
                              type="button"
                              onClick={() => openChatWithStudent(studentName)}
                              onContextMenu={(event) => {
                                event.preventDefault();
                                setChatContextMenu({
                                  studentName,
                                  isUnread: hasAttention,
                                  x: Math.min(event.clientX, window.innerWidth - 240),
                                  y: Math.min(event.clientY, window.innerHeight - 160),
                                });
                              }}
                              className={`flex w-full items-center gap-3.5 px-5 py-3.5 text-left transition hover:bg-indigo-50/70 ${unread > 0 ? "bg-violet-50/60" : "bg-white"
                                }`}
                            >
                              <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-sm font-extrabold text-indigo-700">
                                {(() => {
                                  const avatar = engagement.find((e) => e.studentName.trim().toLowerCase() === studentName.trim().toLowerCase())?.avatarData;
                                  return avatar ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={avatar} alt={studentName} className="h-full w-full rounded-full object-cover" />
                                  ) : (
                                    studentName.trim().slice(0, 1) || "น"
                                  );
                                })()}
                                {hasAttention && (
                                  <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full bg-violet-600 ring-2 ring-white" />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    <span className={`truncate text-sm ${hasAttention ? "font-extrabold text-slate-900" : "font-semibold text-slate-800"}`}>
                                      {studentName}
                                    </span>
                                    {gradeLabel && (
                                      <span className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-600">
                                        {gradeLabel}
                                      </span>
                                    )}
                                  </div>
                                  {lastTime && (
                                    <span className={`shrink-0 text-[11px] ${unread > 0 ? "font-bold text-violet-700" : "text-slate-400"}`}>
                                      {lastTime}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 flex items-center justify-between gap-2">
                                  <p className={`truncate text-xs ${lastMessage?.unsent ? "italic text-slate-400" : hasAttention ? "font-semibold text-slate-700" : "text-slate-500"}`}>
                                    {previewText}
                                  </p>
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    {unread > 0 ? (
                                      <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">
                                        {unread}
                                      </span>
                                    ) : lastMessage?.sender === "TEACHER" && !lastMessage.unsent && lastMessage.readAt ? (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-violet-600" title="นักเรียนอ่านแล้ว">
                                        <CheckCheck className="h-3.5 w-3.5" />
                                      </span>
                                    ) : null}
                                    <ChevronRight className="h-4 w-4 text-slate-300" />
                                  </div>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (() => {
                  const [chatStudentName, chatMessages] = selectedChatEntry;
                  const chatStudentAvatar = engagement.find((e) => e.studentName.trim().toLowerCase() === chatStudentName.trim().toLowerCase())?.avatarData || "";
                  const draft = replyDrafts[chatStudentName] || "";
                  const chatGrade = chatMessages.at(-1)?.gradeLevel || chatMessages[0]?.gradeLevel || "";
                  const lastOwnSentMessageId = [...chatMessages].reverse().find((m) => m.sender === "TEACHER" && !m.unsent)?.id ?? null;
                  return (
                    <div
                      className="relative flex min-h-0 flex-1 flex-col"
                      onDragOver={(event) => {
                        if (!canReplyInRoom) return;
                        event.preventDefault();
                        setIsChatDragOver(true);
                      }}
                      onDragLeave={(event) => {
                        if (event.currentTarget === event.target) setIsChatDragOver(false);
                      }}
                      onDrop={handleChatDrop}
                    >
                      {isChatDragOver && (
                        <div className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-violet-400 bg-violet-50/90 text-violet-800 backdrop-blur-xs">
                          <UploadCloud className="mb-2 h-10 w-10 text-violet-600" />
                          <p className="text-sm font-bold">วางรูปภาพหรือเอกสารเพื่อแนบส่งถึง {chatStudentName}</p>
                        </div>
                      )}
                      <header className="flex items-center justify-between border-b border-indigo-100 bg-indigo-50/50 px-4 py-3.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => setActiveChatStudent("")}
                            className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-50"
                            aria-label="กลับไปหน้ารายชื่อนักเรียน"
                          >
                            <ArrowLeft className="h-3.5 w-3.5" /> รายชื่อ
                          </button>
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-indigo-100 text-xs font-extrabold text-indigo-700">
                            {chatStudentAvatar ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={chatStudentAvatar} alt={chatStudentName} className="h-full w-full object-cover" />
                            ) : (
                              chatStudentName.trim().slice(0, 1) || "น"
                            )}
                          </div>
                          <div className="min-w-0">
                            <h2 className="truncate text-sm font-bold text-slate-900">{chatStudentName}</h2>
                            <p className="truncate text-[11px] text-slate-500">
                              {chatGrade ? `นักเรียน · ${chatGrade}` : "แชตส่วนตัวกับนักเรียน"} · คลิกขวาหรือกด ⋯ เพื่อยกเลิกส่ง/ลบ
                            </p>
                          </div>
                        </div>
                      </header>

                      <div className="flex-1 space-y-2.5 overflow-y-auto bg-indigo-50/30 p-4">
                        {chatMessages.map((message) => {
                          const isTeacher = message.sender === "TEACHER";
                          const timeText = formatChatTime(message.createdAt);
                          const isPureImage = Boolean(!message.unsent && message.hasAttachment && message.attachmentKind === "IMAGE" && !message.messageText?.trim());
                          const isLastOwn = message.id === lastOwnSentMessageId;
                          const openMsgMenu = (x: number, y: number) => {
                            setChatContextMenu(null);
                            setMessageActionMenu({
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
                              className={`group flex items-end gap-1.5 ${isTeacher ? "justify-end" : "justify-start"}`}
                            >
                              {!isTeacher && (
                                <div className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-indigo-100 text-[11px] font-bold text-indigo-700">
                                  {chatStudentAvatar ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={chatStudentAvatar} alt={chatStudentName} className="h-full w-full object-cover" />
                                  ) : (
                                    chatStudentName.trim().slice(0, 1) || "น"
                                  )}
                                </div>
                              )}
                              {isTeacher && (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    const rect = event.currentTarget.getBoundingClientRect();
                                    openMsgMenu(rect.left - 140, rect.top - 10);
                                  }}
                                  aria-label="ตัวเลือกข้อความ"
                                  title="ยกเลิกส่ง หรือ ลบข้อความ"
                                  className="mb-5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 opacity-65 transition hover:bg-indigo-100 hover:text-violet-700 focus:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
                                >
                                  <MoreHorizontal className="h-4 w-4" />
                                </button>
                              )}
                              <div className={`flex max-w-[76%] flex-col ${isTeacher ? "items-end" : "items-start"}`}>
                                {message.unsent ? (
                                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white/75 px-3.5 py-2 text-xs italic text-slate-400">
                                    {isTeacher ? "คุณยกเลิกส่งข้อความนี้แล้ว" : `${chatStudentName} ยกเลิกส่งข้อความนี้แล้ว`}
                                  </div>
                                ) : isPureImage ? (
                                  <div className="overflow-hidden rounded-2xl border border-indigo-200/70 bg-white shadow-xs">
                                    {message.attachmentPreviewUrl ? (
                                      <button
                                        type="button"
                                        onClick={() => void openChatImageLightbox(message)}
                                        className="block transition hover:opacity-95"
                                        title="คลิกเพื่อดูรูปขนาดเต็ม"
                                      >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                          src={message.attachmentPreviewUrl}
                                          alt={message.attachmentName || "รูปภาพในแชต"}
                                          className="max-h-64 max-w-[260px] object-cover sm:max-w-[300px]"
                                        />
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => void openChatImageLightbox(message)}
                                        className="flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-violet-700 hover:bg-indigo-50"
                                      >
                                        <ImageIcon className="h-4 w-4" /> ดูรูปภาพ ({message.attachmentName || "รูปภาพ"})
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <div
                                    className={`rounded-2xl px-3.5 py-2 text-sm leading-6 whitespace-pre-wrap break-words ${isTeacher
                                      ? "cosmo-user-bubble rounded-br-sm text-white"
                                      : "rounded-bl-sm bg-white text-slate-800 shadow-xs"
                                      }`}
                                  >
                                    {message.hasAttachment && message.attachmentKind === "IMAGE" && (
                                      <button
                                        type="button"
                                        onClick={() => void openChatImageLightbox(message)}
                                        className="mb-1.5 block overflow-hidden rounded-xl border border-white/25 transition hover:opacity-95"
                                        title="คลิกเพื่อดูรูปขนาดเต็ม"
                                      >
                                        {message.attachmentPreviewUrl ? (
                                          // eslint-disable-next-line @next/next/no-img-element
                                          <img
                                            src={message.attachmentPreviewUrl}
                                            alt={message.attachmentName || "รูปภาพที่แนบ"}
                                            className="max-h-56 w-auto rounded-xl object-contain"
                                          />
                                        ) : (
                                          <span className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold">
                                            <ImageIcon className="h-4 w-4" /> ดูรูปภาพ
                                          </span>
                                        )}
                                      </button>
                                    )}
                                    {message.hasAttachment && message.attachmentKind === "DOCUMENT" && (
                                      <button
                                        type="button"
                                        onClick={() => void openChatAttachment(message.id, message.attachmentName)}
                                        className={`mb-1.5 flex items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition ${isTeacher
                                          ? "bg-white/20 text-white hover:bg-white/30"
                                          : "border border-indigo-100 bg-indigo-50/70 text-indigo-800 hover:bg-indigo-100"
                                          }`}
                                      >
                                        <FileText className="h-4 w-4 shrink-0" />
                                        <span className="max-w-52 truncate">{message.attachmentName || "เอกสารแนบ"}</span>
                                        <Download className="h-3.5 w-3.5 shrink-0 opacity-80" />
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
                              {!isTeacher && (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    const rect = event.currentTarget.getBoundingClientRect();
                                    openMsgMenu(rect.right + 4, rect.top - 10);
                                  }}
                                  aria-label="ตัวเลือกข้อความ"
                                  title="ลบข้อความสำหรับฉัน"
                                  className="mb-5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 opacity-65 transition hover:bg-indigo-100 hover:text-violet-700 focus:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
                                >
                                  <MoreHorizontal className="h-4 w-4" />
                                </button>
                              )}
                              {isTeacher && teacherAvatarData && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={teacherAvatarData} alt="ครู" className="h-7 w-7 shrink-0 rounded-full object-cover ring-1 ring-indigo-100" />
                              )}
                            </div>
                          );
                        })}
                        <div ref={chatEndRef} />
                      </div>

                      {!canReplyInRoom ? (
                        <div className="border-t border-amber-200 bg-amber-50/90 px-4 py-3 text-center text-xs font-semibold text-amber-900">
                          เฉพาะครูผู้สอนประจำห้องเรียนนี้ ({school.teacherName || "ผู้สอนประจำวิชา"}) เท่านั้นที่สามารถส่งข้อความ รูปภาพ หรือเอกสารตอบนักเรียนได้
                        </div>
                      ) : (
                        <div className="border-t border-indigo-100 bg-white">
                          {chatAttachment && (
                            <div className="flex items-center justify-between gap-2 border-b border-indigo-50 bg-indigo-50/40 px-3.5 py-2">
                              <div className="flex min-w-0 items-center gap-2.5">
                                {chatAttachment.kind === "IMAGE" && chatAttachment.previewUrl ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={chatAttachment.previewUrl} alt="รูปที่จะส่ง" className="h-11 w-11 shrink-0 rounded-xl object-cover ring-1 ring-indigo-200" />
                                ) : (
                                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
                                    <FileText className="h-5 w-5" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-bold text-slate-800">{chatAttachment.file.name}</p>
                                  <p className="text-[10px] text-slate-500">
                                    {chatAttachment.kind === "IMAGE" ? "รูปภาพพร้อมส่ง" : "เอกสารแนบพร้อมส่ง"} · {(chatAttachment.file.size / 1024).toFixed(0)} KB
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setChatAttachment(null)}
                                className="rounded-full p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                aria-label="เอาไฟล์แนบออก"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          )}

                          <input
                            ref={chatPhotoInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/*"
                            capture="environment"
                            className="hidden"
                            onChange={(e) => { setIsAttachMenuOpen(false); handleSelectChatPhoto(e); }}
                          />
                          <input
                            ref={chatGalleryInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/*"
                            className="hidden"
                            onChange={(e) => { setIsAttachMenuOpen(false); handleSelectChatPhoto(e); }}
                          />
                          <input
                            ref={chatDocInputRef}
                            type="file"
                            accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt,application/pdf"
                            className="hidden"
                            onChange={handleSelectChatDocument}
                          />

                          <form
                            onSubmit={(event) => { event.preventDefault(); void replyToStudent(chatStudentName); }}
                            className="flex items-center gap-2 p-3.5"
                          >
                            {/* ปุ่มแนบไฟล์สไตล์แชทบอท: กดแล้วเด้งเมนูเลือกว่าจะเพิ่มไฟล์อะไร */}
                            <div ref={attachMenuRef} className="relative">
                              <button
                                type="button"
                                disabled={sendingChatReply}
                                onClick={() => setIsAttachMenuOpen((open) => !open)}
                                aria-expanded={isAttachMenuOpen}
                                aria-haspopup="menu"
                                title="แนบรูปภาพ ถ่ายรูป หรือส่งเอกสาร"
                                aria-label="เลือกประเภทไฟล์ที่จะแนบ"
                                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40 ${isAttachMenuOpen
                                  ? "cosmo-user-bubble rotate-45 text-white shadow-sm"
                                  : "bg-indigo-50 text-violet-700 hover:bg-violet-100"
                                  }`}
                              >
                                <Plus className="h-5 w-5" />
                              </button>

                              {isAttachMenuOpen && (
                                <div
                                  role="menu"
                                  className="animate-modal-pop absolute bottom-12 left-0 z-30 w-68 overflow-hidden rounded-2xl border border-indigo-100 bg-white/98 p-1.5 shadow-2xl backdrop-blur-md"
                                >
                                  <p className="px-3 py-1.5 text-[10px] font-bold tracking-wide text-slate-400">
                                    เลือกไฟล์ที่ต้องการส่งให้นักเรียน
                                  </p>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => { setIsAttachMenuOpen(false); chatPhotoInputRef.current?.click(); }}
                                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-indigo-50 hover:text-violet-800"
                                  >
                                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-700">
                                      <Camera className="h-4 w-4" />
                                    </span>
                                    <span>
                                      <span className="block font-bold">ถ่ายรูป (กล้อง)</span>
                                      <span className="block text-[10px] font-normal text-slate-500">ถ่ายภาพกระดานหรือวิธีทำส่งทันที</span>
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => { setIsAttachMenuOpen(false); chatGalleryInputRef.current?.click(); }}
                                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-indigo-50 hover:text-violet-800"
                                  >
                                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-700">
                                      <ImageIcon className="h-4 w-4" />
                                    </span>
                                    <span>
                                      <span className="block font-bold">เลือกรูปภาพจากเครื่อง</span>
                                      <span className="block text-[10px] font-normal text-slate-500">JPG, PNG หรือ WebP (สูงสุด 10 MB)</span>
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => { setIsAttachMenuOpen(false); chatDocInputRef.current?.click(); }}
                                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-indigo-50 hover:text-violet-800"
                                  >
                                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                                      <Paperclip className="h-4 w-4" />
                                    </span>
                                    <span>
                                      <span className="block font-bold">แนบเอกสารจากเครื่อง</span>
                                      <span className="block text-[10px] font-normal text-slate-500">PDF, Word, PPT, Excel (สูงสุด 20 MB)</span>
                                    </span>
                                  </button>

                                  {courseDocuments.length > 0 && (
                                    <div className="mt-1 border-t border-indigo-50 pt-1">
                                      <p className="px-3 py-1 text-[10px] font-bold text-indigo-500">
                                        หรือเลือกจากเอกสารการสอนในวิชานี้
                                      </p>
                                      <div className="max-h-32 space-y-0.5 overflow-y-auto">
                                        {courseDocuments.map((doc) => (
                                          <button
                                            key={doc.id}
                                            type="button"
                                            role="menuitem"
                                            disabled={loadingCourseDocAttach === doc.id}
                                            onClick={() => void attachCourseDocumentToChat(doc)}
                                            className="flex w-full items-center gap-2 rounded-xl px-3 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:bg-violet-50 hover:text-violet-800 disabled:opacity-50"
                                          >
                                            <FileText className="h-3.5 w-3.5 shrink-0 text-violet-600" />
                                            <span className="truncate">
                                              {loadingCourseDocAttach === doc.id ? "กำลังเตรียมไฟล์…" : doc.fileName}
                                            </span>
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                            <input
                              value={draft}
                              onChange={(event) => setReplyDrafts((current) => ({ ...current, [chatStudentName]: event.target.value }))}
                              onPaste={handleChatPaste}
                              maxLength={4000}
                              placeholder={chatAttachment ? `พิมพ์ข้อความประกอบไฟล์ถึง ${chatStudentName}…` : `พิมพ์ตอบ หรือวางรูป (Ctrl+V) ถึง ${chatStudentName}…`}
                              className="min-w-0 flex-1 rounded-full border border-indigo-200 px-4 py-2 text-base outline-none focus:border-violet-400 sm:text-sm"
                            />
                            <button
                              type="submit"
                              disabled={(!draft.trim() && !chatAttachment) || sendingChatReply}
                              className="cosmo-user-bubble flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white disabled:opacity-40"
                              aria-label="ส่งข้อความตอบนักเรียน"
                            >
                              <Send className="h-4 w-4" />
                            </button>
                          </form>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </section>
            )}

            {/* หน้าแก้ไขโปรไฟล์ส่วนตัวของครู (คำนำหน้า ชื่อที่แสดง รูปโปรไฟล์) */}
            {activeTab === "profile" && (() => {
              const previewFullName = formatNameWithPrefix(
                { titlePrefix: profilePrefix, displayName: profileDisplayName },
                authUser?.displayName || "ครูประจำวิชา",
              );
              const activeRoomStyleName = styles.find((style) => style.active)?.name || "สไตล์มาตรฐานของห้องเรียน";
              const selectedPersonaTags = profileTeacherPersona
                .split(",")
                .map((item) => item.trim())
                .filter(Boolean);
              const cleanPersonaPreview = profileTeacherPersona.trim();
              return (
                <section className="animate-card-rise rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                  <div className="mb-5 flex items-center gap-3 border-b border-indigo-100 pb-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
                      <UserRoundCog className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="font-bold text-slate-900">โปรไฟล์ของฉัน</h2>
                      <p className="text-xs text-slate-500">ตั้งค่ารูปโปรไฟล์ คำนำหน้าชื่อ ชื่อที่แสดง และ Persona สไตล์การสอนของครูเพื่อผสานกับ AI ประจำห้องเรียน (แยกอิสระตามบัญชีครูแต่ละคน)</p>
                    </div>
                  </div>

                  <div className="grid gap-6 md:grid-cols-[240px_1fr]">
                    {/* ซ้าย: รูปโปรไฟล์ */}
                    <div className="flex flex-col items-center rounded-2xl border border-indigo-100 bg-indigo-50/40 p-5 text-center">
                      <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full bg-white shadow-sm ring-4 ring-white">
                        {teacherAvatarData ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={teacherAvatarData} alt={previewFullName} className="h-full w-full object-cover" />
                        ) : (
                          <LearnZyMascotAvatar size={80} />
                        )}
                      </div>
                      <p className="mt-3 text-sm font-bold text-slate-900">{previewFullName}</p>
                      <p className="text-[11px] text-slate-500">@{authUser?.username}</p>
                      <div className="mt-4 flex flex-wrap justify-center gap-2">
                        <button
                          type="button"
                          disabled={savingAvatar}
                          onClick={() => avatarInputRef.current?.click()}
                          className="cosmo-user-bubble inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-40"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          {savingAvatar ? "กำลังบันทึก…" : teacherAvatarData ? "เปลี่ยนรูปโปรไฟล์" : "อัปโหลดรูปโปรไฟล์"}
                        </button>
                        {teacherAvatarData && (
                          <button
                            type="button"
                            disabled={savingAvatar}
                            onClick={() => void saveTeacherAvatar("")}
                            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
                          >
                            ลบรูป
                          </button>
                        )}
                      </div>
                    </div>

                    {/* ขวา: ฟอร์มแก้ไขคำนำหน้าและชื่อ */}
                    <form onSubmit={(event) => void saveTeacherProfile(event)} className="space-y-4">
                      <div>
                        <label className="mb-1.5 block text-xs font-bold text-slate-700">คำนำหน้าชื่อ</label>
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => setProfilePrefix("")}
                            className={`rounded-full px-3 py-1 text-xs font-semibold transition ${profilePrefix === ""
                              ? "cosmo-user-bubble text-white shadow-xs"
                              : "border border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700"
                              }`}
                          >
                            ไม่ระบุ
                          </button>
                          {TITLE_PREFIX_PRESETS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setProfilePrefix(preset)}
                              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${profilePrefix === preset
                                ? "cosmo-user-bubble text-white shadow-xs"
                                : "border border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700"
                                }`}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                        <input
                          type="text"
                          value={profilePrefix}
                          onChange={(event) => setProfilePrefix(event.target.value)}
                          maxLength={30}
                          placeholder="หรือพิมพ์คำนำหน้าเอง เช่น Mr., Ms., นาย, นางสาว, ดร."
                          className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-base text-slate-900 outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100 sm:text-sm"
                        />
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-bold text-slate-700">ชื่อที่แสดง</label>
                        <input
                          type="text"
                          value={profileDisplayName}
                          onChange={(event) => setProfileDisplayName(event.target.value)}
                          maxLength={120}
                          required
                          placeholder="เช่น เทส, สมชาย ใจดี"
                          className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-base text-slate-900 outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100 sm:text-sm"
                        />
                      </div>

                      <div>
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <label className="block text-xs font-bold text-slate-700">
                            Persona สไตล์การสอนของครู <span className="font-normal text-slate-500">(ผสานกับ AI สไตล์ของแต่ละห้องเรียน)</span>
                          </label>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setShowTeacherPersonaChat(true)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-violet-300 bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-800 shadow-xs transition hover:bg-violet-100"
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              คุยถาม-ตอบสร้าง Persona ครู
                            </button>
                            {profileTeacherPersona.trim() && (
                              <button
                                type="button"
                                onClick={() => setProfileTeacherPersona("")}
                                className="text-[11px] font-semibold text-slate-400 hover:text-rose-600"
                              >
                                ล้างข้อความ
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {TEACHER_PERSONA_PRESETS.map((preset) => {
                            const isSelected = selectedPersonaTags.includes(preset);
                            return (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => toggleTeacherPersonaPreset(preset)}
                                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${isSelected
                                  ? "cosmo-user-bubble text-white shadow-xs"
                                  : "border border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700"
                                  }`}
                              >
                                {isSelected ? `✓ ${preset}` : `+ ${preset}`}
                              </button>
                            );
                          })}
                        </div>
                        <textarea
                          rows={3}
                          value={profileTeacherPersona}
                          onChange={(event) => setProfileTeacherPersona(event.target.value)}
                          maxLength={500}
                          placeholder="เช่น ชอบยกตัวอย่างจากชีวิตจริงก่อนขึ้นสูตร ถามย่อยทีละขั้น และสรุปประเด็นสำคัญสั้น ๆ ท้ายคำอธิบาย"
                          className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-base text-slate-900 outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100 sm:text-sm"
                        />
                        <p className="mt-1 text-right text-[11px] text-slate-400">{profileTeacherPersona.length}/500</p>
                      </div>

                      <div className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-3.5 text-xs text-indigo-950">
                        <p className="font-bold text-indigo-800">ตัวอย่างการแสดงผลบนหน้านักเรียน</p>
                        <p className="mt-1 text-slate-700">
                          • คำทักทายของพี่ LZ: <span className="font-semibold text-violet-800">“กำลังเรียนวิชา{subjectName} กับ {previewFullName} อยู่ใช่ไหม”</span>
                        </p>
                        <p className="mt-0.5 text-slate-700">
                          • ปุ่มแชตกับผู้สอน: <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 font-semibold text-violet-700 ring-1 ring-violet-200">คุยกับ {previewFullName}</span>
                        </p>
                        <p className="mt-0.5 text-slate-700">
                          • สไตล์การสอนของพี่ LZ ในห้องนี้:{" "}
                          <span className="font-semibold text-indigo-700">{activeRoomStyleName}</span>
                          {cleanPersonaPreview ? (
                            <span className="text-slate-600"> ผสานกับ Persona ครู (“{cleanPersonaPreview}”)</span>
                          ) : (
                            <span className="text-slate-500"> (ยังไม่ได้ระบุ Persona ส่วนตัวของครู)</span>
                          )}
                        </p>
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={savingProfile || !profileDisplayName.trim()}
                          className="cosmo-user-bubble inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white shadow-sm disabled:opacity-40"
                        >
                          <Check className="h-4 w-4" />
                          {savingProfile ? "กำลังบันทึก…" : "บันทึกโปรไฟล์"}
                        </button>
                      </div>
                    </form>
                  </div>
                </section>
              );
            })()}
          </div>
        </div>

      </div>

      {/* เมนูคลิกขวาบนรายชื่อแชตนักเรียน (ทำเครื่องหมายว่าอ่านแล้ว / ยังไม่ได้อ่าน) */}
      {chatContextMenu && (
        <div
          role="menu"
          style={{ left: chatContextMenu.x, top: chatContextMenu.y }}
          onClick={(event) => event.stopPropagation()}
          className="animate-modal-pop fixed z-50 w-56 rounded-2xl border border-indigo-100 bg-white/95 p-1.5 shadow-2xl backdrop-blur-md"
        >
          <p className="truncate px-3 py-1.5 text-[11px] font-bold text-slate-400">
            {chatContextMenu.studentName}
          </p>
          <button
            type="button"
            role="menuitem"
            onClick={() => openChatWithStudent(chatContextMenu.studentName)}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-indigo-50 hover:text-violet-800"
          >
            <MessageCircle className="h-4 w-4 text-violet-600" />
            เปิดห้องแชต
          </button>
          {chatContextMenu.isUnread ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => void markStudentAsRead(chatContextMenu.studentName, true)}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-emerald-700 transition hover:bg-emerald-50"
            >
              <CheckCheck className="h-4 w-4 text-emerald-600" />
              ทำเครื่องหมายว่าอ่านแล้ว
            </button>
          ) : (
            <button
              type="button"
              role="menuitem"
              onClick={() => void markStudentAsUnread(chatContextMenu.studentName)}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-violet-700 transition hover:bg-violet-50"
            >
              <Bell className="h-4 w-4 text-violet-600" />
              ทำเครื่องหมายว่ายังไม่ได้อ่าน
            </button>
          )}
        </div>
      )}

      {/* เมนูจัดการข้อความรายฟอง (ยกเลิกส่ง / ลบสำหรับฉัน) */}
      {messageActionMenu && (
        <div
          role="menu"
          style={{ left: messageActionMenu.x, top: messageActionMenu.y }}
          onClick={(event) => event.stopPropagation()}
          className="animate-modal-pop fixed z-50 w-48 rounded-2xl border border-indigo-100 bg-white/98 p-1.5 shadow-2xl backdrop-blur-md"
        >
          {messageActionMenu.message.sender === "TEACHER" && !messageActionMenu.message.unsent && canReplyInRoom && (
            <button
              type="button"
              role="menuitem"
              onClick={() => void unsendChatMessage(messageActionMenu.message)}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-rose-600 transition hover:bg-rose-50"
            >
              <Undo2 className="h-4 w-4" />
              ยกเลิกส่ง (สำหรับทุกคน)
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => void deleteChatMessageForMe(messageActionMenu.message)}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-rose-50 hover:text-rose-700"
          >
            <Trash2 className="h-4 w-4 text-slate-500" />
            ลบสำหรับฉัน
          </button>
        </div>
      )}

      <ChatImageLightbox
        image={lightboxImage}
        onClose={() => setLightboxImage(null)}
        onDownload={(img) => {
          if (img.messageId) {
            void openChatAttachment(img.messageId, img.name || "photo.jpg");
          }
        }}
      />

      {/* แจ้งเตือนเด้งเมื่อมีข้อความใหม่จากนักเรียน (ลอยเหนือ Bottom Nav บนมือถือ) */}
      {incomingToast && (
        <div className="animate-toast-in fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-3 z-50 w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl border border-violet-200 bg-white/95 p-3.5 shadow-2xl backdrop-blur-md lg:bottom-5 lg:right-5">
          <div className="flex items-start gap-3">
            <div className="cosmo-user-bubble flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white shadow-sm">
              <Bell className="h-4 w-4" />
            </div>
            <button
              type="button"
              onClick={() => openChatWithStudent(incomingToast.studentName)}
              className="min-w-0 flex-1 text-left"
            >
              <p className="text-xs font-extrabold text-violet-900">
                ข้อความใหม่จาก {incomingToast.studentName}
              </p>
              <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{incomingToast.messageText}</p>
              <p className="mt-1 text-[10px] font-semibold text-violet-600">คลิกเพื่อเปิดตอบกลับทันที →</p>
            </button>
            <button
              type="button"
              onClick={() => setIncomingToast(null)}
              className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="ปิดการแจ้งเตือน"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ป๊อปอัพหน้าต่างใหญ่สำหรับเลือกคาแรกเตอร์และสไตล์การสอน */}
      {isStylePickerOpen && styles.length > 0 && (
        <div
          className="animate-modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          role="presentation"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setIsStylePickerOpen(false); }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="เลือกคาแรกเตอร์และสไตล์การสอน"
            className="animate-modal-pop flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl border border-indigo-200/80 bg-white shadow-2xl sm:max-h-[88dvh] sm:rounded-3xl"
          >
            <header className="cosmo-header-glass flex shrink-0 items-center justify-between px-4 py-3.5 text-white sm:px-6 sm:py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold">เลือกคาแรกเตอร์และสไตล์การสอน</h2>
                  <p className="text-xs text-indigo-200">เลือกบุคลิกและแนวทางสอนของ AI ประจำวิชานี้ คลิกที่การ์ดเพื่อสลับใช้งานได้ทันที</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsStylePickerOpen(false)}
                className="rounded-full p-2 text-indigo-100 transition hover:rotate-90 hover:bg-white/15"
                aria-label="ปิดหน้าต่างเลือกสไตล์การสอน"
              >
                <X className="h-5 w-5" />
              </button>
            </header>

            <div className="grid flex-1 grid-cols-1 gap-3.5 overflow-y-auto bg-indigo-50/25 p-5 sm:grid-cols-2 sm:p-6">
              {CHARACTER_PRESETS.map((preset, index) => {
                const style = styles.find((item) => item.presetKey === preset.key);
                if (!style) return null;
                const isSelected = style.id === selectedStyleId;
                const isPicking = pickingStyleId === style.id;
                return (
                  <button
                    key={preset.key}
                    type="button"
                    style={{ animationDelay: `${index * 35}ms` }}
                    onClick={async () => {
                      if (isSelected) {
                        setIsStylePickerOpen(false);
                        return;
                      }
                      setPickingStyleId(style.id);
                      try {
                        const ok = await activateStyle(style.id);
                        if (ok) {
                          playStyleSelectChime();
                          setIsStylePickerOpen(false);
                          setStyleSwapKey((k) => k + 1);
                        }
                      } finally {
                        setPickingStyleId(null);
                      }
                    }}
                    aria-pressed={isSelected}
                    className={`cosmo-shimmer-card animate-card-rise group rounded-2xl border p-4 text-left transition duration-200 hover:-translate-y-1 hover:shadow-lg ${isPicking
                      ? "animate-card-select border-violet-500 bg-violet-100/90 ring-4 ring-violet-300/60"
                      : isSelected
                        ? "border-indigo-400 bg-indigo-50/85 ring-2 ring-indigo-200"
                        : "border-slate-200 bg-white hover:border-indigo-300"
                      }`}
                  >
                    <div className="flex items-center gap-3.5">
                      <div className={`flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br ${preset.color} shadow-xs transition-transform duration-300 group-hover:scale-110 group-hover:rotate-3`}>
                        <Image src={`/personas/${preset.key}.svg`} alt={`รูปคาแรกเตอร์${preset.name}`} width={64} height={64} unoptimized className="h-16 w-16 object-cover" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-bold text-slate-900 group-hover:text-indigo-700">{preset.name}</h3>
                          {(isSelected || isPicking) && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                              <Check className="h-3 w-3" />{isPicking ? "เลือกแล้ว!" : "กำลังใช้"}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs leading-5 text-slate-600">{preset.description}</p>
                      </div>
                    </div>
                    <p className="mt-3 border-t border-slate-200/80 pt-3 text-xs leading-5 text-slate-500">{preset.instructions}</p>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {oralQuizModal && (
        <div className="learnzy-print-backdrop animate-modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setOralQuizModal(null); }}>
          <section role="dialog" aria-modal="true" className="learnzy-print-target animate-modal-pop max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-h-[88dvh] sm:rounded-3xl sm:p-6">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="font-bold text-slate-900">ชุดคำถามสุ่มสอบปากเปล่า · {oralQuizModal.studentName}</h2>
                <p className="text-xs text-slate-500">วิชา {oralQuizModal.subjectName} · {oralQuizModal.generatedByAi ? "สร้างเจาะจงรายบุคคลด้วย Gemini AI" : "สร้างตามหัวข้อและจุดอ่อนของนักเรียน"}</p>
              </div>
              <button type="button" onClick={() => setOralQuizModal(null)} className="learnzy-print-hide rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="ปิด"><X className="h-4 w-4" /></button>
            </div>
            <RichMarkdown content={oralQuizModal.content} />
            <div className="learnzy-print-hide mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button type="button" onClick={() => window.print()} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">พิมพ์ชุดคำถาม</button>
              <button type="button" onClick={() => setOralQuizModal(null)} className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700">ปิดหน้าต่าง</button>
            </div>
          </section>
        </div>
      )}

      {/* แถบเมนูล่างสไตล์แอปมือถือสำหรับหลังบ้านครู (< lg) */}
      <nav
        ref={mobileMoreRef}
        aria-label="เมนูหลักมือถือหลังบ้านครู"
        className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-center px-1 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] backdrop-blur-md lg:hidden"
      >
        {[
          { id: "chat" as const, label: "แชต", icon: MessageCircle, badge: totalUnreadCount > 0 ? totalUnreadCount : 0, badgeTone: "bg-rose-500 text-white" },
          { id: "overview" as const, label: "ภาพรวม", icon: BarChart3, badge: 0, badgeTone: "" },
          { id: "assignments" as const, label: "งาน", icon: ClipboardCheck, badge: 0, badgeTone: "" },
          { id: "students" as const, label: "นักเรียน", icon: ShieldAlert, badge: 0, badgeTone: "" },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMobileMoreOpen(false);
                if (tab.id === "chat") {
                  openChatList();
                } else {
                  setActiveTab(tab.id);
                  if (tab.id === "students") setMobileShowStudentDetail(false);
                }
                setError("");
                setNotice("");
              }}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-bold transition ${
                active ? "text-teal-700" : "text-slate-500"
              }`}
            >
              <span className={`relative flex h-7 w-11 items-center justify-center rounded-full transition ${
                active ? "bg-teal-100 text-teal-800" : ""
              }`}>
                <Icon className="h-4 w-4" />
                {tab.badge > 0 && (
                  <span className={`absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-extrabold ${tab.badgeTone}`}>
                    {tab.badge}
                  </span>
                )}
              </span>
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}

        {(() => {
          const moreActive = activeTab === "classroom" || activeTab === "ai" || activeTab === "marketplace" || activeTab === "profile";
          return (
            <div className="relative flex justify-center">
              {mobileMoreOpen && (
                <div
                  role="menu"
                  aria-label="เมนูเพิ่มเติม"
                  className="animate-modal-pop absolute bottom-[calc(100%+0.5rem)] right-1 z-40 w-56 rounded-2xl border border-indigo-100 bg-white/95 p-1.5 shadow-2xl backdrop-blur-md"
                >
                  {[
                    { id: "classroom" as const, label: "ห้องเรียน & นักเรียน", icon: Users, badge: pendingJoinRequestCount > 0 ? `+${pendingJoinRequestCount}` : "", badgeTone: "bg-amber-400 text-amber-950" },
                    { id: "ai" as const, label: "AI & เอกสาร", icon: Sparkles, badge: "", badgeTone: "" },
                    { id: "marketplace" as const, label: "คลังสื่อการสอน", icon: Store, badge: "", badgeTone: "" },
                    { id: "profile" as const, label: "โปรไฟล์ของฉัน", icon: UserRoundCog, badge: "", badgeTone: "" },
                  ].map((item) => {
                    const ItemIcon = item.icon;
                    const itemActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMobileMoreOpen(false);
                          if (item.id === "profile") {
                            openProfileTab();
                          } else {
                            setActiveTab(item.id);
                            setError("");
                            setNotice("");
                          }
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-bold transition ${
                          itemActive
                            ? "bg-teal-50 text-teal-800"
                            : "text-slate-700 hover:bg-indigo-50/70"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <ItemIcon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.badge && (
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${item.badgeTone}`}>
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={mobileMoreOpen}
                onClick={() => setMobileMoreOpen((v) => !v)}
                className={`relative flex w-full flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-bold transition ${
                  moreActive || mobileMoreOpen ? "text-teal-700" : "text-slate-500"
                }`}
              >
                <span className={`relative flex h-7 w-11 items-center justify-center rounded-full transition ${
                  moreActive ? "bg-teal-100 text-teal-800" : mobileMoreOpen ? "bg-slate-100 text-slate-800" : ""
                }`}>
                  <MoreHorizontal className="h-4 w-4" />
                  {pendingJoinRequestCount > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-extrabold text-amber-950">
                      +{pendingJoinRequestCount}
                    </span>
                  )}
                </span>
                <span className="truncate">เพิ่มเติม</span>
              </button>
            </div>
          );
        })()}
      </nav>
      {showTeacherPersonaChat && (
        <TeacherPersonaChatModal
          classroomId={classroomId}
          subjectName={subjectName}
          teacherName={teacherFormattedName}
          currentPersona={profileTeacherPersona}
          apiUrl={API_URL}
          authFetch={authFetch}
          onClose={() => setShowTeacherPersonaChat(false)}
          onApplyPersona={async (personaText, saveImmediately) => {
            setProfileTeacherPersona(personaText);
            if (saveImmediately) {
              const saved = await persistTeacherProfile(personaText);
              if (!saved) throw new Error("บันทึก Persona ไม่สำเร็จ");
            } else {
              setNotice("นำข้อความ Persona จากการสัมภาษณ์มาใส่ในฟอร์มแล้ว กดบันทึกโปรไฟล์เมื่อพร้อมครับ");
            }
          }}
        />
      )}
    </main>
  );
}
