"use client";

import { useEffect, useState } from "react";

const DISTANCE = 90;

/** Tirer pour actualiser : seulement tout en haut de la page, vers le bas ; le bouton « Actualiser » fait la même chose. */
export function PullToRefresh({ enabled, onRefresh }: { enabled: boolean; onRefresh: () => void }) {
  const [pull, setPull] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const root = document.documentElement;
    const previous = root.style.overscrollBehaviorY;
    // Sinon le navigateur rechargerait toute la page pour le même geste.
    root.style.overscrollBehaviorY = "contain";
    let from: { x: number; y: number } | null = null;
    let distance = 0;
    // Un cadre qui défile (la conversation, une fenêtre) garde son propre geste.
    const inScroller = (target: EventTarget | null) => target instanceof Element && target.closest(".thread-conv-scroll, dialog, textarea");
    const start = (e: TouchEvent) => {
      const t = e.touches[0]!;
      distance = 0;
      from = e.touches.length === 1 && window.scrollY <= 0 && !inScroller(e.target) ? { x: t.clientX, y: t.clientY } : null;
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      const t = e.touches[0]!;
      const dy = t.clientY - from.y;
      distance = dy > 0 && dy > Math.abs(t.clientX - from.x) * 1.5 ? dy : 0;
      setPull(Math.min(distance, DISTANCE + 20));
    };
    const end = () => {
      if (from && distance >= DISTANCE) onRefresh();
      from = null;
      distance = 0;
      setPull(0);
    };
    window.addEventListener("touchstart", start, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", end);
    window.addEventListener("touchcancel", end);
    return () => {
      root.style.overscrollBehaviorY = previous;
      window.removeEventListener("touchstart", start);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", end);
      window.removeEventListener("touchcancel", end);
    };
  }, [enabled, onRefresh]);
  if (pull < 20) return null;
  return (
    <p className="tiny muted" aria-hidden="true" style={{ textAlign: "center", height: pull / 2 }}>
      {pull >= DISTANCE ? "Relâche pour actualiser" : "Tire pour actualiser"}
    </p>
  );
}
