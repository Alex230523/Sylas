"use client";

/**
 * Suivre un geste sur la grille de l'agenda (plan unique 14), à la souris ou
 * au doigt, sans bibliothèque :
 * - souris ou stylet : le geste commence après 4 px de mouvement (un simple
 *   clic reste un clic) ;
 * - doigt : appui long (400 ms) d'abord ; bouger avant, c'est faire défiler la
 *   page, comme d'habitude. Une fois le geste lancé, le défilement est retenu
 *   le temps du geste seulement ;
 * - Échap ou une interruption du navigateur annulent, sans rien écrire.
 */
export type GestureHandlers = {
  onStart: () => void;
  onMove: (x: number, y: number) => void;
  onEnd: () => void;
  onCancel: () => void;
};

export const LONG_PRESS_MS = 400;

export function trackGesture(origin: PointerEvent | React.PointerEvent, handlers: GestureHandlers): () => void {
  const touch = origin.pointerType === "touch";
  const id = origin.pointerId;
  const x0 = origin.clientX;
  const y0 = origin.clientY;
  let active = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const holdScroll = (event: TouchEvent) => {
    if (active) event.preventDefault();
  };
  const cleanup = () => {
    clearTimeout(timer);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", key, true);
    document.removeEventListener("touchmove", holdScroll);
  };
  const activate = () => {
    active = true;
    handlers.onStart();
  };
  function move(event: PointerEvent) {
    if (event.pointerId !== id) return;
    if (!active) {
      const far = Math.hypot(event.clientX - x0, event.clientY - y0);
      if (touch) {
        // Le doigt a bougé avant l'appui long : c'est un défilement, pas un geste.
        if (far > 8) cleanup();
        return;
      }
      if (far < 4) return;
      activate();
    }
    handlers.onMove(event.clientX, event.clientY);
  }
  function up(event: PointerEvent) {
    if (event.pointerId !== id) return;
    cleanup();
    if (active) handlers.onEnd();
  }
  function cancel(event: PointerEvent) {
    if (event.pointerId !== id) return;
    cleanup();
    if (active) handlers.onCancel();
  }
  function key(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    cleanup();
    if (active) handlers.onCancel();
  }

  if (touch) {
    timer = setTimeout(activate, LONG_PRESS_MS);
    document.addEventListener("touchmove", holdScroll, { passive: false });
  }
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", key, true);
  return cleanup;
}
