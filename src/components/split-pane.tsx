"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { api } from "./use-api";

/**
 * Deux colonnes séparées par une poignée (Communication V7, M4) : la souris ou le doigt la glissent, les
 * flèches la déplacent de 8 px, Début et Fin vont aux bornes, un double-clic rend la largeur de départ. La
 * largeur est mémorisée par écran et par format (« messages@large ») ; sous 1 024 px, les colonnes s'empilent
 * et la poignée disparaît.
 */
export type PaneFormat = "large" | "bureau";

export function formatOf(width: number): PaneFormat {
  return width >= 1440 ? "large" : "bureau";
}

export function clampWidth(width: number, min: number, max: number): number {
  return Math.min(Math.max(Math.round(width), min), max);
}

export function SplitPane({
  view,
  handle,
  label,
  min,
  max,
  initial,
  saved,
  children,
  className,
}: {
  /** L'écran (« messages », « mails ») ; le format s'y ajoute tout seul. */
  view: string;
  /** Le nom de la poignée dans l'écran (« liste »). */
  handle: string;
  /** Ce que la poignée sépare, pour les lecteurs d'écran (« Largeur de la liste »). */
  label: string;
  min: number;
  max: number;
  initial: number;
  /** Les largeurs déjà mémorisées pour cet écran, par format puis par poignée. */
  saved?: Partial<Record<PaneFormat, Record<string, number>>>;
  children: [ReactNode, ReactNode];
  className?: string;
}) {
  const [format, setFormat] = useState<PaneFormat>("bureau");
  const [width, setWidth] = useState(() => clampWidth(saved?.bureau?.[handle] ?? initial, min, max));
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; width: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);

  // Le format se lit après l'hydratation : le serveur ne connaît pas la largeur de l'écran.
  useEffect(() => {
    const update = () => {
      const next = formatOf(window.innerWidth);
      setFormat(next);
      setWidth(clampWidth(saved?.[next]?.[handle] ?? initial, min, max));
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [saved, handle, initial, min, max]);

  const remember = (value: number | null) => {
    window.clearTimeout(timer.current);
    // Un enregistrement par geste, pas un par pixel ; un échec ne défait pas la largeur à l'écran.
    timer.current = window.setTimeout(() => {
      void api("/api/reglages/apparence/colonnes", { body: { view: `${view}@${format}`, handle, width: value } }).catch(() => undefined);
    }, 400);
  };
  const apply = (value: number) => {
    const next = clampWidth(value, min, max);
    setWidth(next);
    remember(next);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { x: event.clientX, width };
    setDragging(true);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    setWidth(clampWidth(start.current.width + event.clientX - start.current.x, min, max));
  };
  const onPointerUp = () => {
    if (!start.current) return;
    start.current = null;
    setDragging(false);
    remember(width);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = { ArrowLeft: width - 8, ArrowRight: width + 8, Home: min, End: max };
    if (!(event.key in moves)) return;
    event.preventDefault();
    apply(moves[event.key]!);
  };
  const reset = () => {
    setWidth(clampWidth(initial, min, max));
    remember(null);
  };

  return (
    <div className={className ? `split ${className}` : "split"} style={{ "--split-left": `${width}px` } as CSSProperties}>
      {children[0]}
      {/* Le motif « séparateur de fenêtre » de l'ARIA : un séparateur qui prend le focus et porte sa valeur. */}
      <div
        role="separator"
        tabIndex={0}
        className="split-handle"
        aria-orientation="vertical"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={width}
        data-dragging={dragging || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        onDoubleClick={reset}
      />
      {children[1]}
    </div>
  );
}
