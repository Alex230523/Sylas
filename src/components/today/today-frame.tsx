"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { MOMENTS, MOMENT_LABELS, perimeterFor, type Moment } from "@/lib/today";

export type Hat = { id: string; label: string; color: string | null };

/**
 * Cadre de la page « Aujourd'hui » : le moment (matin, journée, soir) et la
 * casquette. Les données sont toutes rendues par le serveur ; le cadre ne fait
 * que poser `data-moment` (la feuille de style montre le bloc du moment) et
 * masquer les éléments `data-hat` d'une autre casquette. Rien n'est relu.
 */
export function TodayFrame({
  initialMoment,
  hats,
  parents = {},
  initialHat,
  banner,
  heading,
  children,
}: {
  initialMoment: Moment;
  hats: Hat[];
  /** Sous-casquette → casquette mère : filtrer « Perso » montre aussi Couple, Famille, Amis… */
  parents?: Record<string, string>;
  initialHat: string;
  /** Le bandeau « Prochaine chose », au-dessus des commandes. */
  banner?: ReactNode;
  /** Le titre de la page, entre le bandeau et les commandes. */
  heading: ReactNode;
  children: ReactNode;
}) {
  const [moment, setMoment] = useState<Moment>(initialMoment);
  const [hat, setHat] = useState(initialHat);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const apply = () => {
      node.querySelectorAll<HTMLElement>("[data-hat]").forEach((el) => {
        const own = el.dataset.hat ?? "";
        const hide = hat !== "" && own !== hat && parents[own] !== hat;
        if (el.hidden !== hide) el.hidden = hide;
      });
      // Plan unique 27 : un bloc Finances par périmètre ; on montre celui de la casquette (ou « pas de budget »).
      const scopes = [...node.querySelectorAll<HTMLElement>("[data-fin-scope]")];
      const shown = perimeterFor(hat, scopes.map((el) => el.dataset.finScope ?? "").filter(Boolean), parents);
      scopes.forEach((el) => {
        const hide = (el.dataset.finScope || null) !== shown;
        if (el.hidden !== hide) el.hidden = hide;
      });
    };
    apply();
    // Une liste rafraîchie après un enregistrement arrive sans le filtre : on le repose.
    const observer = new MutationObserver(apply);
    observer.observe(node, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [hat, parents]);

  return (
    <div ref={root} className="today" data-moment={moment} data-filtered={hat ? "" : undefined}>
      {banner}
      {heading}
      <div className="today-controls">
        <div role="group" aria-label="Moment de la journée" className="segmented">
          {MOMENTS.map((m) => (
            <button key={m} type="button" aria-pressed={moment === m} onClick={() => setMoment(m)}>
              {MOMENT_LABELS[m]}
            </button>
          ))}
        </div>
        {hats.length > 0 && (
          <div role="group" aria-label="Casquette" className="hats">
            <button type="button" className="hat" aria-pressed={hat === ""} onClick={() => setHat("")}>
              Tout
            </button>
            {hats.map((h) => (
              <button
                key={h.id}
                type="button"
                className="hat"
                aria-pressed={hat === h.id}
                onClick={() => setHat(hat === h.id ? "" : h.id)}
                style={h.color ? ({ "--chip": h.color } as CSSProperties) : undefined}
              >
                <span className="hat-dot" aria-hidden="true" />
                {h.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}
