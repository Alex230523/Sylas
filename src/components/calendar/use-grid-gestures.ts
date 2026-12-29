"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { addDays } from "@/lib/time";
import { trackGesture } from "./gestures";
import { minutesAtPercent, movedSpan, selectionSpan, spanFields, type AnchorRect } from "./layout";
import type { WeekSegment } from "./week-planner";

/** Un créneau tracé sur la grille vide (plan unique 14) : il devient « Nouvel événement ». */
export type GridDraft = { date: string; start: number; end: number; open: boolean };
/** Un rendez-vous en cours de déplacement : sa place d'arrivée, puis l'attente de l'enregistrement. */
export type GridMove = {
  segment: WeekSegment;
  date: string;
  start: number;
  end: number;
  saving: boolean;
  /** Plan unique 15 : ce que la place d'arrivée chevauche ; le déplacement attend le choix d'Alex. */
  ask?: WeekSegment[];
};

const percentIn = (element: HTMLElement, y: number) => {
  const rect = element.getBoundingClientRect();
  return ((y - rect.top) / rect.height) * 100;
};

/**
 * Les gestes de la grille (plan unique 14) : tracer un créneau sur le vide,
 * déplacer un rendez-vous. Rien n'est écrit pendant le geste ; un créneau
 * tracé ouvre le formulaire, un déplacement s'enregistre au lâcher (une seule
 * fois : un second geste attend la fin du premier).
 */
export function useGridGestures({
  days,
  segments,
  canCreate,
  onDraftReady,
  onMove,
}: {
  days: string[];
  segments: WeekSegment[];
  canCreate: boolean;
  /** Le créneau tracé, et le rectangle de son aperçu pour y ancrer la fenêtre. */
  onDraftReady: (draft: GridDraft, anchor: AnchorRect) => void;
  /** Le déplacement validé ; rend `true` si le serveur l'a accepté. `keep` : les chevauchements gardés cette fois. */
  onMove: (segment: WeekSegment, fields: ReturnType<typeof spanFields>, keep: WeekSegment[]) => Promise<boolean>;
}) {
  const columns = useRef(new Map<string, HTMLDivElement>());
  const [draft, setDraft] = useState<GridDraft | null>(null);
  const [move, setMove] = useState<GridMove | null>(null);
  const [hint, setHint] = useState("");
  // Un clic suit toujours le lâcher : après un déplacement, il ne doit pas ouvrir la fenêtre.
  const swallowClick = useRef(false);

  // Enregistré : l'aperçu reste jusqu'à ce que la semaine relue montre le bloc à sa nouvelle place.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- l'aperçu suit la relecture des données, pas un rendu
    setMove((current) => (current?.saving ? null : current));
  }, [segments]);

  const columnAt = (x: number): string | null => {
    for (const [day, element] of columns.current) {
      const rect = element.getBoundingClientRect();
      if (x >= rect.left && x < rect.right) return day;
    }
    return null;
  };

  const startDraw = (day: string) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!canCreate || move?.saving || (event.pointerType === "mouse" && event.button !== 0)) return;
    const target = event.target as HTMLElement;
    if (target.closest(".event, a, button, input, select, textarea")) return;
    const column = event.currentTarget;
    const origin = minutesAtPercent(percentIn(column, event.clientY));
    // À la souris, pas de sélection de texte pendant le tracé.
    if (event.pointerType === "mouse") event.preventDefault();
    let last: GridDraft = { date: day, ...selectionSpan(origin, origin), open: false };
    trackGesture(event, {
      onStart: () => setDraft(last),
      onMove: (_x, y) => {
        last = { date: day, ...selectionSpan(origin, minutesAtPercent(percentIn(column, y))), open: false };
        setDraft(last);
      },
      onEnd: () => {
        const opened = { ...last, open: true };
        setDraft(opened);
        // L'aperçu vient d'être peint : la fenêtre s'ancre à lui.
        requestAnimationFrame(() => {
          const ghost = column.querySelector<HTMLElement>(".slot-draft");
          const rect = (ghost ?? column).getBoundingClientRect();
          onDraftReady(opened, { top: rect.top, left: rect.left, right: rect.right, bottom: rect.bottom });
        });
      },
      onCancel: () => setDraft(null),
    });
  };

  const startMove = (segment: WeekSegment) => (event: ReactPointerEvent<HTMLAnchorElement>) => {
    if (segment.allDay || (event.pointerType === "mouse" && event.button !== 0)) return;
    if (!segment.movable) {
      // Une tâche se glisse vers le carnet (glisser natif) ; le reste dit pourquoi il ne bouge pas.
      if (segment.taskId) return;
      const reason = !segment.writable
        ? "Calendrier en lecture seule : ce rendez-vous se déplace à sa source."
        : segment.recurring
          ? "Une date d'une série ne se déplace pas ici : SYLAS ne change jamais toute la série sans ton choix. Ouvre la fiche."
          : segment.cancelled
            ? "Rendez-vous annulé : rien à déplacer."
            : "Sur plusieurs jours : change ses dates dans sa fenêtre.";
      trackGesture(event, { onStart: () => setHint(reason), onMove: () => {}, onEnd: () => {}, onCancel: () => {} });
      return;
    }
    if (move?.saving) {
      setHint("Un déplacement s'enregistre encore : attends-le.");
      return;
    }
    const column = columns.current.get(segment.date);
    if (!column) return;
    const origin = minutesAtPercent(percentIn(column, event.clientY));
    let last: GridMove = { segment, date: segment.date, start: segment.startMinutes, end: segment.endMinutes, saving: false };
    trackGesture(event, {
      onStart: () => {
        setHint("");
        swallowClick.current = true;
        setMove(last);
      },
      onMove: (x, y) => {
        const day = columnAt(x) ?? last.date;
        const target = columns.current.get(day) ?? column;
        const delta = minutesAtPercent(percentIn(target, y)) - origin;
        last = { segment, date: day, ...movedSpan(segment.startMinutes, segment.endMinutes, delta), saving: false };
        setMove(last);
      },
      onEnd: () => {
        // Le clic qui suit le lâcher part tout de suite ; au-delà, un vrai clic doit à nouveau ouvrir la fenêtre.
        setTimeout(() => (swallowClick.current = false), 0);
        if (last.date === segment.date && last.start === segment.startMinutes) {
          setMove(null);
          return;
        }
        // Plan unique 15 : la place d'arrivée chevauche un rendez-vous ? Alex choisit avant toute écriture.
        // Une activité flexible (salle, habitude) ne demande rien : elle reste signalée discrètement.
        const strict = segments.filter(
          (s) =>
            s.date === last.date &&
            !s.allDay &&
            !s.cancelled &&
            !s.flexible &&
            // Le créneau d'une tâche ne bloque pas un rendez-vous : ils peuvent se chevaucher (29/12/2026).
            !s.taskId &&
            !s.doneTaskId &&
            s.eventId !== segment.eventId &&
            s.startMinutes < last.end &&
            s.endMinutes > last.start,
        );
        if (strict.length) {
          setMove({ ...last, ask: strict });
          return;
        }
        save(last, []);
      },
      onCancel: () => {
        setMove(null);
        setTimeout(() => (swallowClick.current = false), 0);
      },
    });
  };

  /** Enregistre le déplacement (une seule fois) ; refusé, le bloc revient à sa place et le message dit pourquoi. */
  function save(target: GridMove, keep: WeekSegment[]) {
    const saving = { ...target, ask: undefined, saving: true };
    setMove(saving);
    void onMove(
      target.segment,
      spanFields(saving.date, saving.start, saving.end, (d) => addDays(d, 1)),
      keep,
    ).then((ok) => {
      if (!ok) setMove(null);
    });
  }

  /** À appeler dans le clic d'un bloc : vrai si ce clic termine un déplacement (à ignorer). */
  const consumeClick = () => {
    const swallow = swallowClick.current;
    swallowClick.current = false;
    return swallow;
  };

  return {
    columnRef: (day: string) => (element: HTMLDivElement | null) => {
      if (element) columns.current.set(day, element);
      else columns.current.delete(day);
    },
    draft,
    move,
    hint,
    clearDraft: () => setDraft(null),
    /** « Garder les deux cette fois » : le déplacement s'enregistre, et ces paires-là n'alertent plus. */
    keepMove: () => {
      if (move?.ask) save(move, move.ask);
    },
    /** « Déplacer » : l'aperçu s'efface, le rendez-vous se glisse ailleurs. */
    retryMove: () => {
      setMove(null);
      setHint("Glisse le rendez-vous vers un autre moment.");
    },
    /** « Annuler » : rien n'est écrit, le rendez-vous reste à sa place. */
    cancelMove: () => setMove(null),
    clearHint: () => setHint(""),
    startDraw,
    startMove,
    consumeClick,
    days,
  };
}
