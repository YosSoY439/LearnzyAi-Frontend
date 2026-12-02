export function apiErrorMessage(cause: unknown, fallback: string, apiUrl: string) {
  const message = cause instanceof Error ? cause.message : fallback;
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    if (process.env.NODE_ENV === "development") {
      return `เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ที่ ${apiUrl} กรุณาตรวจสอบว่า Backend ทำงานอยู่`;
    }
    return "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ในขณะนี้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง";
  }
  return message || fallback;
}

export async function readJsonSafe<T = Record<string, unknown>>(response: Response): Promise<Partial<T>> {
  try {
    return (await response.json()) as Partial<T>;
  } catch {
    return {};
  }
}
