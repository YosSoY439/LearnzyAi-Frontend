import type { Metadata, Viewport } from "next";
import { Noto_Sans_Thai } from "next/font/google";
import { ClickEffectsLayer } from "@/components/ClickEffectsLayer";
import { CookieConsentBanner } from "@/components/CookieConsentBanner";
import { FeedbackProvider } from "@/components/FeedbackProvider";
import { PrivacyConsentGate } from "@/components/PrivacyConsentGate";
import { StudyBackdrop } from "@/components/StudyBackdrop";
import { ThemeSync } from "@/components/ThemeToggle";
import "./globals.css";

const notoSansThai = Noto_Sans_Thai({
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-noto-sans-thai",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export const metadata: Metadata = {
  title: {
    default: "Learnzy — ผู้ช่วยสอน AI ประจำห้องเรียน",
    template: "%s | Learnzy",
  },
  description: "แพลตฟอร์มผู้ช่วยสอน AI ชวนคิดทีละขั้นสำหรับห้องเรียน นักเรียน และคุณครู",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="th" className={`${notoSansThai.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <ThemeSync />
        <StudyBackdrop />
        <FeedbackProvider>
          <CookieConsentBanner />
          <PrivacyConsentGate>{children}</PrivacyConsentGate>
          <ClickEffectsLayer />
        </FeedbackProvider>
      </body>
    </html>
  );
}
