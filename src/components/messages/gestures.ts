"use client";

import { useRef, useState, type TouchEvent } from "react";

/**
 * Gestes tactiles de Messages (Communication V7, étape 09E). Doigt seulement : la souris garde la sélection de texte.
 * Un geste parti du bord de l'écran appartient au système (revenir en arrière) ; un geste d'abord vertical est un
 * défilement. Chaque geste double un bouton : rien n'est accessible seulement au doigt.
 */
const EDGE = 24;
const START = 10;
export const SWIPE_DISTANCE = 72;
/** Avant la sélection native (400 ms sur Android, 500 ms sur l'iPhone) ; le menu montre le texte, à sélectionner. */
const LONG_PRESS_MS = 350;
const DOUBLE_TAP_MS = 300;

type Options = {
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  onLongPress?: () => void;
  onDoubleTap?: () => void;
};

export function useGestures({ onSwipeLeft, onSwipeRight, onLongPress, onDoubleTap }: Options) {
  const [offset, setOffset] = useState(0);
  const start = useRef<{ x: number; y: number; axis: "x" | "y" | null } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const lastTap = useRef(0);
  const consumed = useRef(false);

  const cancel = () => {
    window.clearTimeout(timer.current);
    start.current = null;
    setOffset(0);
  };
  return {
    offset,
    handlers: {
      onTouchStart: (e: TouchEvent) => {
        consumed.current = false;
        const t = e.touches[0]!;
        if (e.touches.length > 1 || t.clientX < EDGE || t.clientX > window.innerWidth - EDGE) return cancel();
        start.current = { x: t.clientX, y: t.clientY, axis: null };
        window.clearTimeout(timer.current);
        if (onLongPress)
          timer.current = window.setTimeout(() => {
            // Une sélection de texte commencée l'emporte sur le menu.
            if (!start.current || start.current.axis || window.getSelection()?.toString()) return;
            consumed.current = true;
            start.current = null;
            onLongPress();
          }, LONG_PRESS_MS);
      },
      onTouchMove: (e: TouchEvent) => {
        const s = start.current;
        const t = e.touches[0]!;
        if (!s) return;
        const [dx, dy] = [t.clientX - s.x, t.clientY - s.y];
        if (!s.axis && Math.max(Math.abs(dx), Math.abs(dy)) > START) {
          s.axis = Math.abs(dx) > Math.abs(dy) * 1.5 ? "x" : "y";
          window.clearTimeout(timer.current);
        }
        if (s.axis !== "x") return;
        const allowed = dx < 0 ? onSwipeLeft : onSwipeRight;
        setOffset(allowed ? Math.max(-120, Math.min(120, dx)) : 0);
      },
      onTouchEnd: (e: TouchEvent) => {
        const s = start.current;
        window.clearTimeout(timer.current);
        start.current = null;
        setOffset(0);
        if (!s) {
          // Le doigt se lève après un appui long : sans cela, le clic qui suit presserait le bouton apparu dessous.
          if (consumed.current && e.cancelable) e.preventDefault();
          return;
        }
        const dx = e.changedTouches[0]!.clientX - s.x;
        if (s.axis === "x") {
          consumed.current = true;
          if (dx <= -SWIPE_DISTANCE) onSwipeLeft?.();
          else if (dx >= SWIPE_DISTANCE) onSwipeRight?.();
          return;
        }
        if (s.axis || !onDoubleTap) return;
        const now = Date.now();
        // Un lien touché deux fois reste un lien.
        if (now - lastTap.current < DOUBLE_TAP_MS && !(e.target as Element).closest("a, button")) {
          lastTap.current = 0;
          onDoubleTap();
        } else lastTap.current = now;
      },
      onTouchCancel: cancel,
    },
    /** Le clic qui suit un geste n'ouvre pas la conversation. */
    swallowClick: () => {
      const was = consumed.current;
      consumed.current = false;
      return was;
    },
  };
}
