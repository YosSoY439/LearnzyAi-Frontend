"use client";

export function LearnZyMascotAvatar({ size = 36, className = "" }: { size?: number; className?: string }) {
  const pad = Math.max(3, Math.round(size * 0.12));
  return (
    <span
      style={{ width: size, height: size, padding: pad }}
      className={`inline-flex shrink-0 items-center justify-center rounded-xl bg-white shadow-xs ring-1 ring-slate-200/80 select-none ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo-mark.png"
        alt="Learnzy"
        width={size - pad * 2}
        height={size - pad * 2}
        className="h-full w-full object-contain"
      />
    </span>
  );
}

export function LearnZyMascotFull({ size = 112, className = "" }: { size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/logo-full.png"
      alt="Learnzy"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`object-contain select-none ${className}`}
    />
  );
}
