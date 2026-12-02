"use client";

import { useEffect, useState } from "react";

interface ClickBurst {
  id: number;
  x: number;
  y: number;
}

export function ClickEffectsLayer() {
  const [bursts, setBursts] = useState<ClickBurst[]>([]);

  useEffect(() => {
    let nextId = 1;
    const timers = new Set<number>();

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType === "mouse") return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

      const target = event.target as HTMLElement | null;
      const interactive = target?.closest("button, a, [role='button'], input[type='submit'], summary");
      if (!interactive) return;
      if (interactive instanceof HTMLButtonElement && interactive.disabled) return;

      const id = nextId++;
      setBursts((prev) => [...prev.slice(-4), { id, x: event.clientX, y: event.clientY }]);

      const timer = window.setTimeout(() => {
        timers.delete(timer);
        setBursts((prev) => prev.filter((item) => item.id !== id));
      }, 380);
      timers.add(timer);
    };

    window.addEventListener("pointerdown", handlePointerDown, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  if (bursts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[100] overflow-hidden" aria-hidden="true">
      {bursts.map((burst) => (
        <div
          key={burst.id}
          className="fixed"
          style={{ left: burst.x, top: burst.y }}
        >
          <span className="cosmo-click-ring border-blue-500/40" />
        </div>
      ))}
    </div>
  );
}
