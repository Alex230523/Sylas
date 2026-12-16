"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { describeCountdown, directionsUrl, nextUp, type UpcomingItem } from "@/lib/today";
import { formatTime } from "../format";

/**
 * Bandeau « Prochaine chose », collé en haut de la page : le rendez-vous ou la
 * tâche à heure fixe en cours, sinon la suivante, avec un compte à rebours qui
 * se recalcule chaque demi-minute dans le navigateur (aucune requête). Comme
 * la maquette du 15 décembre : l'itinéraire quand le rendez-vous a un lieu, et
 * le mode concentration, toujours à portée.
 */
export function NextUp({ items, renderedAt }: { items: UpcomingItem[]; renderedAt: string }) {
  const [now, setNow] = useState(() => new Date(renderedAt));
  useEffect(() => {
    // Le rendu serveur date de l'affichage de la page : on se recale tout de suite, puis chaque demi-minute.
    const first = window.setTimeout(() => setNow(new Date()), 0);
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);
  const found = nextUp(items, now);
  return (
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
          <span className="next-up-actions">
            {found.item.location && (
              <a className="btn small" href={directionsUrl(found.item.location)} target="_blank" rel="noreferrer noopener">
                Itinéraire<span className="sr"> vers {found.item.location}</span>
              </a>
            )}
            <Link className="btn small" href={found.item.kind === "task" ? `/concentration?tache=${found.item.id}` : "/concentration"}>
              Mode concentration
            </Link>
          </span>
        </>
      ) : (
        <>
          <span className="next-up-meta">Plus rien d&apos;agendé aujourd&apos;hui.</span>
          <span className="next-up-actions">
            <Link className="btn small" href="/concentration">
              Mode concentration
            </Link>
          </span>
        </>
      )}
    </section>
  );
}
