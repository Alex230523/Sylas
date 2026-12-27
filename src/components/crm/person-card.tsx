"use client";

import Link from "@/components/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CardResult, PersonCard } from "@/domains/crm/person-card";
import { INTERACTION_KINDS } from "@/domains/crm/format";
import { Avatar, Tag } from "../hud";
import { api } from "../use-api";
import { AddSenderToContacts } from "./sender-contact";

/**
 * Fiche compacte flottante (Communication V7, M8) : 336 px au bord droit de la zone de travail, par-dessus la
 * lecture sans la déplacer. Elle s'ouvre sur le nom ou le portrait d'un correspondant (Mails, Messages) et se
 * ferme par la croix, Échap ou un clic à côté — ce clic ne déclenche rien d'autre. Le focus revient au nom.
 * Changer de personne vide la fiche avant de charger la suivante : jamais les données de l'une sous le nom de
 * l'autre.
 */
type Who = { personId?: string; email?: string; phone?: string };

const day = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Brussels" });
const meeting = new Intl.DateTimeFormat("fr-BE", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Brussels",
});
const KIND: Record<string, string> = INTERACTION_KINDS;

export function PersonCardButton({
  who,
  name,
  children,
  className = "person-card-trigger",
}: {
  who: Who;
  /** Le nom affiché (ou l'adresse) : contenu par défaut du bouton, titre d'attente, nom d'une fiche à créer. */
  name: string;
  children?: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={opener}
        type="button"
        className={className}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {/* Le nom accessible commence par le texte visible (WCAG 2.5.3) ; la fin dit ce que fait le bouton. */}
        {children ?? name}
        <span className="sr"> — ouvrir la fiche</span>
      </button>
      {open && (
        <FloatingCard
          who={who}
          name={name}
          onClose={() => {
            setOpen(false);
            opener.current?.focus();
          }}
          opener={opener}
        />
      )}
    </>
  );
}

function FloatingCard({
  who,
  name,
  onClose,
  opener,
}: {
  who: Who;
  name: string;
  onClose: () => void;
  opener: React.RefObject<HTMLButtonElement | null>;
}) {
  const [result, setResult] = useState<CardResult | null>(null);
  const [error, setError] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(who);

  useEffect(() => {
    let live = true;
    // Pas de setState ici avant la réponse : la fiche vient d'être montée pour cette personne, elle est vide.
    api<CardResult>("/api/contacts/carte", { body: who })
      .then((r) => live && setResult(r))
      .catch((e: Error) => live && setError(e.message || "Fiche indisponible."));
    return () => {
      live = false;
    };
    // `key` résume `who` : une autre personne remonte la fiche (voir le parent), pas une mise à jour en place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    ref.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    // Un clic à côté ferme la fiche et s'arrête là : le bouton ou le lien sous le clic n'est pas actionné.
    const away = (event: PointerEvent) => {
      const target = event.target as Node;
      if (ref.current?.contains(target) || opener.current?.contains(target)) return;
      const swallow = (click: MouseEvent) => {
        click.preventDefault();
        click.stopPropagation();
      };
      document.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => document.removeEventListener("click", swallow, { capture: true }), 400);
      onClose();
    };
    document.addEventListener("keydown", keydown);
    document.addEventListener("pointerdown", away, true);
    return () => {
      document.removeEventListener("keydown", keydown);
      document.removeEventListener("pointerdown", away, true);
    };
  }, [onClose, opener]);

  const card = result?.status === "found" ? result.card : null;
  return (
    <div
      ref={ref}
      className="floating-card enter-card"
      role="dialog"
      aria-modal="false"
      aria-labelledby="floating-card-title"
      tabIndex={-1}
    >
      <header className="floating-card-head">
        <button type="button" className="floating-card-close" aria-label="Fermer la fiche" onClick={onClose}>
          ×
        </button>
        {card ? (
          <CardIdentity card={card} />
        ) : (
          <h2 id="floating-card-title" className="floating-card-name">
            {name}
          </h2>
        )}
      </header>
      <div className="floating-card-body">
        {error && <p className="soft">{error}</p>}
        {!result && !error && (
          <p className="soft" role="status">
            Chargement…
          </p>
        )}
        {result?.status === "unknown" && (
          <div className="stack">
            <p className="soft">
              Aucune fiche ne correspond à cette adresse ou à ce numéro. Un nom seul ne suffit pas à relier quelqu&apos;un.
            </p>
            {who.email && <AddSenderToContacts name={name} address={who.email} />}
          </div>
        )}
        {result?.status === "ambiguous" && (
          <div className="stack">
            <p className="soft">Plusieurs fiches partagent cette coordonnée : laquelle est-ce ?</p>
            <ul className="list">
              {result.candidates.map((c) => (
                <li key={c.personId}>
                  <Link href={`/contacts/${c.personId}`}>{c.label}</Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {card && <CardDetails card={card} />}
      </div>
      {card && (
        <footer className="floating-card-foot">
          <Link className="btn primary" href={`/contacts/${card.id}`}>
            Voir la fiche complète
          </Link>
        </footer>
      )}
    </div>
  );
}

function CardIdentity({ card }: { card: PersonCard }) {
  return (
    <div className="floating-card-identity">
      <Avatar name={card.displayName} photo={card.photo} size={72} />
      <div style={{ minWidth: 0 }}>
        <h2 id="floating-card-title" className="floating-card-name">
          {card.displayName}
        </h2>
        {(card.jobTitle || card.organization) && (
          <p className="soft tiny">{[card.jobTitle, card.organization].filter(Boolean).join(" · ")}</p>
        )}
        <div className="cluster" style={{ marginTop: 6 }}>
          {card.projects.slice(0, 1).map((p) => (
            <Tag key={p.id} kind="project" color={p.color}>
              {p.label}
            </Tag>
          ))}
          {card.projects.length > 1 && <Tag>+{card.projects.length - 1}</Tag>}
          {card.relations.slice(0, 2).map((r) => (
            <Tag key={r.label + (r.contextId ?? "")} kind="relation">
              {r.label}
            </Tag>
          ))}
        </div>
      </div>
    </div>
  );
}

function CardDetails({ card }: { card: PersonCard }) {
  const phone = card.phones[0]?.value;
  const email = card.emails[0]?.value;
  // Aucune rangée vide : une coordonnée absente ne laisse ni titre ni tiret.
  return (
    <div className="stack">
      <div className="round-actions">
        {phone && (
          <a href={`tel:${phone.replace(/[^\d+]/g, "")}`}>
            <span aria-hidden="true">☎</span>
            Appeler
          </a>
        )}
        {email && (
          <a href={`mailto:${email}`}>
            <span aria-hidden="true">@</span>
            Mail
          </a>
        )}
        <Link href={`/messages?contact=${card.id}`}>
          <span aria-hidden="true">✉</span>
          Message
        </Link>
        <Link href={`/contacts/${card.id}?onglet=agenda#rendez-vous`}>
          <span aria-hidden="true">◷</span>
          Rendez-vous
        </Link>
      </div>
      <dl className="floating-card-facts">
        {email && (
          <>
            <dt>Mail</dt>
            <dd>{email}</dd>
          </>
        )}
        {phone && (
          <>
            <dt>Téléphone</dt>
            <dd>{phone}</dd>
          </>
        )}
        {card.platforms.length > 0 && (
          <>
            <dt>Messageries</dt>
            <dd>{[...new Set(card.platforms.map((p) => p.platform))].join(", ")}</dd>
          </>
        )}
        {card.lastExchangeAt && (
          <>
            <dt>Dernier échange</dt>
            <dd>{day.format(new Date(card.lastExchangeAt))}</dd>
          </>
        )}
        {card.nextMeetingAt && (
          <>
            <dt>Prochain rendez-vous</dt>
            <dd>{meeting.format(new Date(card.nextMeetingAt))}</dd>
          </>
        )}
      </dl>
      {card.exchanges.length > 0 && (
        <section aria-label="Échanges récents">
          <h3 className="lbl tiny">Échanges récents</h3>
          <ul className="list" style={{ gap: 4 }}>
            {card.exchanges.map((x) => (
              <li key={x.id} className="row">
                <span className="truncate">
                  <span className="muted">{KIND[x.kind] ?? x.kind} · </span>
                  {x.href ? (
                    <Link href={x.href} aria-label={`Ouvrir l'échange : ${x.title ?? KIND[x.kind] ?? ""}`}>
                      {x.title}
                    </Link>
                  ) : (
                    x.title
                  )}
                </span>
                <span className="mono tiny muted">{day.format(new Date(x.occurredAt))}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {card.tasks.length > 0 && (
        <section aria-label="Tâches ouvertes">
          <h3 className="lbl tiny">Tâches ouvertes</h3>
          <ul className="list" style={{ gap: 4 }}>
            {card.tasks.map((t) => (
              <li key={t.id}>
                <Link href={`/taches/${t.id}`}>{t.title}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {card.files.length > 0 && (
        <section aria-label="Fichiers partagés">
          <h3 className="lbl tiny">Fichiers</h3>
          <ul className="list" style={{ gap: 4 }}>
            {card.files.map((f) => (
              <li key={f.id}>
                <Link href={`/elements/${f.id}`}>{f.title}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
