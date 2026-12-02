export type BackdropSubject = "general" | "math" | "science" | "language" | "computing";

export const BACKDROP_SUBJECT_EVENT = "learnzy-backdrop-subject";
export const STUDY_CELEBRATE_EVENT = "learnzy-study-celebrate";

function resolveBackdropSubject(subjectName?: string | null): BackdropSubject {
  const s = (subjectName || "").toLowerCase();
  if (!s) return "general";
  if (/(วิทยาการคำนวณ|คอม|คำนวณ|โปรแกรม|coding|computer|tech|สารสนเทศ|ดิจิทัล)/.test(s)) return "computing";
  if (/(คณิต|math|พีชคณิต|เรขาคณิต|ตรีโกณ|แคลคูลัส|สถิติ)/.test(s)) return "math";
  if (/(วิทย์|วิทยา|ฟิสิกส์|เคมี|ชีว|science|physics|chem|bio)/.test(s)) return "science";
  if (/(ภาษา|อังกฤษ|ไทย|english|reading|writing|วรรณคดี|สังคม|ประวัติ)/.test(s)) return "language";
  return "general";
}

export function setBackdropSubject(subjectName?: string | null) {
  if (typeof window === "undefined") return;
  const subject = resolveBackdropSubject(subjectName);
  window.dispatchEvent(new CustomEvent<BackdropSubject>(BACKDROP_SUBJECT_EVENT, { detail: subject }));
}

export function triggerStudyCelebration(intensity: "small" | "big" = "small") {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<{ intensity: "small" | "big" }>(STUDY_CELEBRATE_EVENT, { detail: { intensity } }));
}
