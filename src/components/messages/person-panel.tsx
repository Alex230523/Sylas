"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PersonPanel } from "@/domains/crm/person-panel";
import { api } from "../use-api";
import { Avatar } from "../hud";
import Link from "../link";
import styles from "./inbox.module.css";

/**
 * Le panneau de la personne, à droite d'une conversation à deux (maquette « À valider · Messages », 2).
 * Monté avec une clé par personne : changer de conversation le vide avant de charger la suivante, jamais
 * l'anniversaire de l'une sous le nom de l'autre.
 */
const day = new Intl.DateTimeFormat("fr-BE", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const shortDay = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
// Une date « AAAA-MM-JJ » est déjà celle de Bruxelles : on la lit à midi UTC pour ne jamais glisser d'un jour.
const at = (date: string) => new Date(`${date}T12:00:00Z`);

function birthdayText(b: NonNullable<PersonPanel["birthday"]>): string {
  const when = b.inDays === 0 ? "aujourd'hui" : b.inDays === 1 ? "demain" : `dans ${b.inDays} jours`;
  return `${day.format(at(b.date))} · ${when}${b.age ? ` · ${b.age} ans` : ""}`;
}

function PersonPanelAside({ personId, name, photo }: { personId: string; name: string; photo?: string | null }) {
  const [panel, setPanel] = useState<PersonPanel | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    api<{ panel: PersonPanel | null }>("/api/contacts/panneau", { body: { personId } })
      .then((r) => live && (r.panel ? setPanel(r.panel) : setFailed(true)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [personId]);

  // Une fiche introuvable ou une panne : pas de panneau, la conversation garde toute la place.
  if (failed) return null;
  return (
    <aside className={styles.person} aria-label={`À propos de ${name}`} aria-busy={!panel}>
      <div className={styles.personHead}>
        <Avatar name={panel?.displayName ?? name} photo={photo} size={56} />
        <strong>{panel?.displayName ?? name}</strong>
        {panel?.subtitle && <span className="tiny soft">{panel.subtitle}</span>}
        {panel && panel.tags.length > 0 && (
          <span className="cluster" style={{ justifyContent: "center" }}>
            {panel.tags.map((t) => (
              <span key={t} className="tag">
                {t}
              </span>
            ))}
          </span>
        )}
      </div>
      {panel && (
        <dl className={styles.personFacts}>
          {panel.birthday && (
            <div>
              <dt>Anniversaire</dt>
              <dd>{birthdayText(panel.birthday)}</dd>
            </div>
          )}
          <div>
            <dt>Dernière rencontre</dt>
            <dd>
              {panel.lastEncounter
                ? `${shortDay.format(at(panel.lastEncounter.on))}${panel.lastEncounter.label ? ` · ${panel.lastEncounter.label}` : ""}`
                : "Aucune notée"}
            </dd>
          </div>
          {panel.channels.length > 0 && (
            <div>
              <dt>Canaux</dt>
              <dd>{panel.channels.join(" · ")}</dd>
            </div>
          )}
          {panel.giftIdea && (
            <div>
              <dt>Idée cadeau</dt>
              <dd>{panel.giftIdea}</dd>
            </div>
          )}
        </dl>
      )}
      <Link className="btn small" href={`/contacts/${personId}`}>
        Fiche complète
      </Link>
    </aside>
  );
}

/** Largeur à partir de laquelle la conversation garde assez de place avec le panneau à sa droite. */
const DOCK_MIN_WIDTH = 640;

/**
 * La conversation et, s'il y a une personne, son panneau : à droite quand la colonne est assez large, en
 * bandeau au-dessus sinon. On mesure la colonne elle-même (le menu des Messages et la liste se replient, la fenêtre ne dit rien).
 */
export function WithPerson({
  person,
  children,
}: {
  person: { id: string; name: string; photo?: string | null } | null;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [docked, setDocked] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setDocked((entry?.contentRect.width ?? 0) >= DOCK_MIN_WIDTH));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className={styles.withPerson} data-docked={person && docked ? "yes" : "no"}>
      {/* Avant la conversation dans la page : en bandeau au-dessus quand la colonne est étroite, à droite sinon. */}
      {person && <PersonPanelAside key={person.id} personId={person.id} name={person.name} photo={person.photo} />}
      {children}
    </div>
  );
}
