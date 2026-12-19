"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { dayChanged, describeCountdown, directionsUrl, nextUp, type UpcomingItem } from "@/lib/today";
import { formatTime } from "../format";

/**
 * En haut de la page : le ruban bleu « Prochaine chose » et, à côté, le mode
 * concentration en bouton blanc (plan unique 08, d'après la maquette du
 * 15 décembre). Le ruban montre le rendez-vous ou la tâche à heure fixe en
 * cours, sinon la suivante, avec un compte à rebours qui se recalcule chaque
 * demi-minute dans le navigateur (aucune requête) ; quand le serveur les
 * connaît, l'heure de départ, le moyen, la durée et la météo du trajet
 * (`travel`, par rendez-vous) ; l'itinéraire quand le rendez-vous a un lieu.
 *
 * Passé minuit, la page montre la veille : elle se relit une fois (rafraîchir
 * les données, pas recharger), pour que le ruban et le briefing suivent le jour.
 */
export function NextUp({
  items,
  renderedAt,
  travel = {},
  focusOngoing = false,
}: {
  items: UpcomingItem[];
  renderedAt: string;
  /** Ligne du trajet par rendez-vous (identifiant de l'élément), rendue par le serveur. */
  travel?: Record<string, ReactNode>;
  /** Plan unique 24 : une séance de concentration est ouverte ; le bouton la reprend au lieu d'en proposer une autre. */
  focusOngoing?: boolean;
}) {
  const router = useRouter();
  const [now, setNow] = useState(() => new Date(renderedAt));
  const refreshedFor = useRef<string | null>(null);
  useEffect(() => {
    // Le rendu serveur date de l'affichage de la page : on se recale tout de suite, puis chaque demi-minute.
    const first = window.setTimeout(() => setNow(new Date()), 0);
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    // Une seule relecture par affichage : si le serveur répond encore la veille, on ne boucle pas.
    if (dayChanged(renderedAt, now) && refreshedFor.current !== renderedAt) {
      refreshedFor.current = renderedAt;
      router.refresh();
    }
  }, [now, renderedAt, router]);
  const found = nextUp(items, now);
  const focusHref = focusOngoing
    ? "/concentration"
    : found?.item.kind === "task"
      ? `/concentration?tache=${found.item.id}`
      : "/concentration";
  return (
    <div className="today-top">
      <section className="next-up" aria-label="Prochaine chose">
        <span className="next-up-label">Prochaine chose</span>
        {found ? (
          <>
            <strong>
              <Link href={found.item.href}>{found.item.title}</Link>
            </strong>
            <span className="next-up-meta">
              {describeCountdown(new Date(found.ongoing ? found.item.end : found.item.start), now, found.ongoing)}
              {" · "}
              {formatTime(new Date(found.item.start))}
            </span>
            {!found.ongoing && travel[found.item.id] && <span className="next-up-meta next-up-trip">{travel[found.item.id]}</span>}
            {found.item.location && (
              <span className="next-up-actions">
                <a className="btn small" href={directionsUrl(found.item.location)} target="_blank" rel="noreferrer noopener">
                  Itinéraire<span className="sr"> vers {found.item.location}</span>
                </a>
              </span>
            )}
          </>
        ) : (
          <span className="next-up-meta">Plus rien d&apos;agendé aujourd&apos;hui.</span>
        )}
      </section>
      <Link className="btn focus-out" href={focusHref}>
        Mode concentration
        {focusOngoing && <span className="focus-out-ongoing"> · en cours</span>}
      </Link>
    </div>
  );
}
