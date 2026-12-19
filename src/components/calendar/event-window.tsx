"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { placeWindow, type AnchorRect, type WindowPlacement } from "./layout";

/**
 * La fenêtre de l'agenda (plan unique 13) : ouverte à côté de ce qu'on a
 * cliqué — à droite s'il y a la place, sinon à gauche —, en panneau bas sur
 * téléphone. Un <dialog> natif ouvert en modal : focus gardé dedans, Échap
 * ferme, et le focus revient sur le bloc cliqué. La page derrière ne bouge
 * pas : même semaine, même défilement.
 */
export function EventWindow({
  anchor,
  onClose,
  title,
  subtitle,
  children,
}: {
  /** Le rectangle de l'élément cliqué ; `null` : fenêtre fermée. */
  anchor: AnchorRect | null;
  onClose: () => void;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [place, setPlace] = useState<WindowPlacement | null>(null);

  // Ouvrir puis mesurer avant que le navigateur ne peigne : la fenêtre apparaît directement à sa place.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!anchor) {
      if (dialog.open) dialog.close();
      return;
    }
    if (!dialog.open) dialog.showModal();
    const measure = () => {
      const box = dialog.getBoundingClientRect();
      setPlace(placeWindow(anchor, { width: window.innerWidth, height: window.innerHeight }, { width: box.width, height: box.height }));
    };
    measure();
    // Le contenu arrive après coup (la fiche se charge) : la fenêtre se replace pour rester entière à l'écran.
    const observer = new ResizeObserver(measure);
    observer.observe(dialog);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [anchor]);

  return (
    <dialog
      ref={ref}
      className="event-window"
      data-side={place?.side}
      aria-labelledby="event-window-title"
      style={place && place.side !== "bottom" ? { top: place.top, left: place.left } : undefined}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {anchor && (
        <div className="sheet-body">
          <header className="sheet-head">
            <div className="stack" style={{ gap: 2, minWidth: 0 }}>
              <h2 id="event-window-title">{title}</h2>
              {subtitle && <div className="tiny soft">{subtitle}</div>}
            </div>
            <button type="button" className="btn small" onClick={onClose}>
              Fermer
            </button>
          </header>
          {children}
        </div>
      )}
    </dialog>
  );
}

/** Le rectangle d'un élément, figé au moment du clic. */
export function rectOf(element: Element): AnchorRect {
  const r = element.getBoundingClientRect();
  return { top: r.top, left: r.left, right: r.right, bottom: r.bottom };
}
