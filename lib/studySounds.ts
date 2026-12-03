"use client";

import { COOKIE_CONSENT_CHANGE_EVENT, hasPreferenceStorageConsent } from "@/lib/cookieConsent";

const SOUND_PREF_KEY = "learnzy-sound-fx-v1";

let sharedAudioCtx: AudioContext | null = null;
let memorySoundEnabled: boolean | null = null;
let consentListenerBound = false;

function ensureResetListener() {
  if (typeof window === "undefined" || consentListenerBound) return;
  consentListenerBound = true;
  const reset = () => { memorySoundEnabled = null; };
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SOUND_PREF_KEY || event.key === "learnzy-cookie-consent-v1") {
      memorySoundEnabled = null;
    }
  };
  window.addEventListener(COOKIE_CONSENT_CHANGE_EVENT, reset);
  window.addEventListener("storage", onStorage);
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!isSoundEnabled()) return null;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === "suspended") {
      void sharedAudioCtx.resume();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function isSoundEnabled(): boolean {
  if (typeof window === "undefined") return true;
  ensureResetListener();
  if (memorySoundEnabled !== null) return memorySoundEnabled;
  try {
    return window.localStorage.getItem(SOUND_PREF_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  memorySoundEnabled = enabled;
  try {
    if (hasPreferenceStorageConsent()) {
      window.localStorage.setItem(SOUND_PREF_KEY, enabled ? "on" : "off");
    } else {
      window.localStorage.removeItem(SOUND_PREF_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = "sine",
) {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

/** เสียง "ติ๊ง!" นุ่ม ๆ ตอนตอบถูก */
export function playCorrectChime(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 523.25, 0, 0.14, 0.09, "triangle");     // C5
  playTone(ctx, 659.25, 0.09, 0.22, 0.1, "triangle");   // E5
}

/** เสียงทุ้มเบา ๆ ไม่บาดหูตอนตอบยังไม่ถูก */
export function playWrongTone(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 260, 0, 0.14, 0.07, "sine");
  playTone(ctx, 210, 0.1, 0.18, 0.06, "sine");
}

/** เสียงคอมโบตอบถูกติดกัน (โทนสูงขึ้นตามจำนวนคอมโบ) */
export function playComboChime(streak: number): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const semitoneBoost = Math.min(streak - 1, 5);
  const ratio = Math.pow(2, semitoneBoost / 12);
  playTone(ctx, 523.25 * ratio, 0, 0.12, 0.085, "triangle");
  playTone(ctx, 659.25 * ratio, 0.07, 0.14, 0.09, "triangle");
  playTone(ctx, 783.99 * ratio, 0.14, 0.24, 0.1, "sine");
}

/** เสียงตีบอสลดหัวใจ 1 ดวง */
export function playBossHitSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 392.0, 0, 0.1, 0.1, "triangle");        // G4
  playTone(ctx, 587.33, 0.07, 0.14, 0.11, "triangle");  // D5
  playTone(ctx, 880.0, 0.14, 0.2, 0.09, "sine");        // A5
}

/** เสียงแจ้งเตือนข้อความเข้าสำหรับครู (ใช้ shared AudioContext ไม่รั่วทรัพยากร) */
export function playTeacherNotificationBeep(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 740, 0, 0.14, 0.08, "sine");
  playTone(ctx, 988, 0.09, 0.22, 0.08, "sine");
}

/** เสียงเปลี่ยนสไตล์การสอน AI */
export function playTeacherStyleChime(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 523.25, 0, 0.12, 0.08, "triangle");
  playTone(ctx, 659.25, 0.08, 0.14, 0.08, "triangle");
  playTone(ctx, 783.99, 0.16, 0.2, 0.08, "sine");
}

/** เสียงฉลองชัยชนะ (ปราบบอส / อัปขั้นไอเทม / ครบ 100%) */
export function playVictoryFanfare(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 523.25, 0, 0.14, 0.09, "triangle");     // C5
  playTone(ctx, 659.25, 0.11, 0.14, 0.095, "triangle"); // E5
  playTone(ctx, 783.99, 0.22, 0.16, 0.1, "triangle");   // G5
  playTone(ctx, 1046.5, 0.34, 0.36, 0.11, "sine");      // C6
}
