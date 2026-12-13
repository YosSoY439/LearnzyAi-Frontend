export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8081/api";

const AUTH_TOKEN_KEY = "learnzy-auth-token-v1";
const AUTH_USER_KEY = "learnzy-auth-user-v1";

export type UserRole = "STUDENT" | "TEACHER" | "ADMIN";

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  titlePrefix?: string;
  role: UserRole;
  gradeLevel: string;
  interests: string;
  schoolName: string;
  avatarData?: string;
  teacherPersona?: string;
}

export function formatNameWithPrefix(
  user?: Pick<AuthUser, "displayName" | "titlePrefix"> | null,
  fallback = "ครูประจำวิชา",
): string {
  const prefix = (user?.titlePrefix || "").trim();
  const name = (user?.displayName || "").trim();
  if (!name) return prefix || fallback;
  if (!prefix) return name;
  if (name.toLowerCase().startsWith(prefix.toLowerCase())) return name;
  return `${prefix}${name}`;
}

export function getAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredUser(): AuthUser | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(AUTH_USER_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

function clearCachedStudentState() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem("learnzy-student-profile-v1");
    window.localStorage.removeItem("learnzy-teacher-classroom-id-v1");
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (
        k &&
        (k.startsWith("learnzy-chat-archives-v1:") ||
          k.startsWith("learnzy-archive-cursor-v1:") ||
          k.startsWith("learnzy-gamify-v1:"))
      ) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
    const sessionKeysToRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith("learnzy-active-room:")) {
        sessionKeysToRemove.push(k);
      }
    }
    sessionKeysToRemove.forEach((k) => window.sessionStorage.removeItem(k));
  } catch {
    // ignore storage cleanup errors
  }
}

export const AUTH_CHANGE_EVENT = "learnzy-auth-changed";

export function saveAuthSession(token: string, user: AuthUser) {
  if (typeof window === "undefined") return;
  const previous = getStoredUser();
  const previousToken = getAuthToken();
  if (!previous || previous.id !== user.id) {
    clearCachedStudentState();
  } else if (previousToken !== token) {
    try {
      window.sessionStorage.removeItem(`learnzy-active-room:${user.id}`);
    } catch {
      // ignore
    }
  }
  try {
    window.localStorage.setItem(AUTH_TOKEN_KEY, token);
    window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
  } catch {
    // ignore storage quota/security errors
  }
  window.dispatchEvent(new CustomEvent(AUTH_CHANGE_EVENT));
}

export function clearAuthSession() {
  if (typeof window === "undefined") return;
  const token = getAuthToken();
  if (token) {
    // Best-effort server token revocation on logout (protects shared computer-lab machines)
    void fetch(`${API_URL}/auth/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      keepalive: true,
    }).catch(() => undefined);
  }
  try {
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
    window.localStorage.removeItem(AUTH_USER_KEY);
    window.sessionStorage.removeItem("learnzy-pending-join-code");
  } catch {
    // ignore
  }
  clearCachedStudentState();
  window.dispatchEvent(new CustomEvent(AUTH_CHANGE_EVENT));
}

export function authFetch(input: string, init: RequestInit = {}) {
  const token = getAuthToken();
  const headers = new Headers(init.headers);
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(input, { ...init, headers });
}
