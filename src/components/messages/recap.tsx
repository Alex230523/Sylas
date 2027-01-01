"use client";

import Link from "@/components/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Avatar, Tag } from "../hud";
import { useAction, Feedback } from "../use-action";
import { api } from "../use-api";
import { formatDayYear } from "../format";
import styles from "./catch-up.module.css";
import { ScrollTabs } from "@/components/scroll-tabs";
import { ToolButton } from "./tool-icons";

/**
 * « Derniers messages reçus » (Communication V7, MSG6), dans la grande surface de droite quand aucune conversation
 * n'est ouverte. Le lot est figé au premier affichage : les allers-retours entre une conversation et le résumé le
 * gardent tel quel, et un message arrivé entre-temps se signale sans déplacer les cartes. Le repère n'avance que
 * pour « Depuis ma dernière consultation », une fois le résumé affiché et visible. Le résumé ne marque rien lu.
 */
export type RecapView = {
  period: "depuis" | "24h" | "7j" | "precedent";
  from: string;
  until: string;
  firstVisit: boolean;
  hasPrevious: boolean;
  conversations: number;
  incoming: number;
  awaitingReply: number;
  demands: number;
  changes: number;
  cards: {
    key: string;
    kind: "thread" | "slack";
    threadId: string | null;
    title: string;
    photo: string | null;
    members: string[];
    memberPhotos?: Record<string, string>;
    platform: string;
    group: boolean;
    lastAt: string;
    incoming: number;
    authors: string[];
    context: string | null;
    categories: string[];
    excerpts: { entryId: string; author: string | null; at: string; text: string; media: number; voice: "lu" | "non-lu" | null }[];
    answered: boolean | null;
    /** Un canal n'attend pas de réponse, sauf mention. */
    channel: boolean;
    mention: boolean;
    decision: { entryId: string; text: string } | null;
    /** 17A : ce qui a changé et ce qui est demandé, chacun avec son message. */
    changes: { entryId: string; summary: string }[];
    demands: {
      entryId: string;
      author: string | null;
      text: string;
      to: "toi" | "groupe";
      date: string | null;
      vague: string | null;
      state: "attend" | "repondu" | "a-verifier";
    }[];
    entryIds: string[];
    read: boolean;
  }[];
};

const when = new Intl.DateTimeFormat("fr-BE", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Brussels",
});
const hour = new Intl.DateTimeFormat("fr-BE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" });
const PERIODS = [
  ["depuis", "Depuis ma dernière consultation"],
  ["24h", "24 heures"],
  ["7j", "7 jours"],
] as const;
const SEEN_DELAY_MS = 1000;

export function MessageRecap({
  recap,
  latest,
  relay,
  keep,
  onOpen,
  reply,
}: {
  /** Le lot figé, affiché. */
  recap: RecapView;
  /** Le dernier calcul du serveur, pour signaler ce qui est arrivé depuis. */
  latest: RecapView;
  /** La dernière relève, et si elle est en retard : « rien de neuf » ne se confond pas avec « source hors ligne ». */
  relay: { lastSeen: string | null; late: boolean };
  /** Les conversations retenues par les filtres de la liste (16B) ; absent : aucun filtre. */
  keep?: ReadonlySet<string>;
  onOpen: (key: string) => boolean;
  /** La zone de réponse d'une conversation, ouverte sous sa ligne par la flèche (1er janvier 2027). */
  reply?: (key: string) => ReactNode;
}) {
  const lot = recap;
  const [filter, setFilter] = useState<"toutes" | "a-repondre" | "mentions" | "demandes" | "changements">("toutes");
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [replyTo, setReplyTo] = useState<string | null>(null);
  // Dites « lues » depuis cette page : elles sortent de la liste tout de suite (le lot affiché, lui, est figé).
  const [done, setDone] = useState<Set<string>>(() => new Set());
  const [withRead, setWithRead] = useState(false);
  const { busy, error, notice, run } = useAction();
  const sent = useRef(false);
  const filtered = Boolean(keep);
  const root = useRef<HTMLElement>(null);
  // Arrivés depuis l'affichage du lot : un repère discret, jamais une carte qui bouge sous le pointeur.
  const kept = (cards: RecapView["cards"]) => (keep ? cards.filter((c) => keep.has(c.key)) : cards);
  const scoped = kept(lot.cards);
  const newer = kept(latest.cards).filter((c) => new Date(c.lastAt) > new Date(lot.until)).length;

  useEffect(() => {
    // Le premier accès (24 h proposées) pose aussi le premier repère : sans lui, chaque ouverture resterait un « premier accès ».
    if ((lot.period !== "depuis" && !lot.firstVisit) || sent.current) return;
    // Un résumé filtré ne fait pas avancer le repère : ce qu'il masque n'a pas été vu.
    if (filtered) return;
    const node = root.current;
    if (!node) return;
    let timer: number | undefined;
    let inView = false;
    // Vu = affiché, visible à l'écran et onglet au premier plan pendant une seconde ; masqué derrière une conversation, il attend.
    const arm = () => {
      window.clearTimeout(timer);
      if (inView && document.visibilityState === "visible" && !sent.current)
        timer = window.setTimeout(() => {
          sent.current = true;
          void api("/api/messages/resume/vu", { body: { until: lot.until } }).catch(() => {
            sent.current = false;
          });
        }, SEEN_DELAY_MS);
    };
    const observer = new IntersectionObserver((entries) => {
      inView = entries.some((e) => e.isIntersecting);
      arm();
    });
    observer.observe(node);
    document.addEventListener("visibilitychange", arm);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener("visibilitychange", arm);
    };
  }, [lot, filtered]);

  const matching =
    filter === "a-repondre"
      ? scoped.filter((c) => c.answered === false)
      : filter === "mentions"
        ? scoped.filter((c) => c.mention)
        : filter === "demandes"
          ? scoped.filter((c) => c.demands.length > 0)
          : filter === "changements"
            ? scoped.filter((c) => c.changes.length > 0)
            : scoped;
  // Une conversation déjà lue sort du résumé ; « Afficher aussi les lues » la remontre (rien n'est supprimé).
  const readCount = matching.filter((c) => c.read || done.has(c.key)).length;
  const cards = withRead ? matching : matching.filter((c) => !c.read && !done.has(c.key));
  // Avec un filtre, « marquer lus » et les nombres ne portent que sur ce qui est montré.
  const entryIds = scoped.flatMap((c) => c.entryIds);
  const totals = keep
    ? {
        conversations: scoped.length,
        incoming: scoped.reduce((n, c) => n + c.incoming, 0),
        awaitingReply: scoped.filter((c) => c.answered === false).length,
        demands: scoped.reduce((n, c) => n + c.demands.length, 0),
        changes: scoped.reduce((n, c) => n + c.changes.length, 0),
      }
    : lot;
  const periodLabel = lot.firstVisit
    ? "Dernières 24 heures"
    : lot.period === "precedent"
      ? "Résumé précédent"
      : (PERIODS.find(([id]) => id === lot.period)?.[1] ?? "");

  return (
    <section ref={root} className="recap" aria-labelledby="recap-titre">
      <header className="recap-head">
        <div>
          <h2 id="recap-titre">Derniers messages reçus</h2>
          <p className="tiny muted">
            {periodLabel} · depuis le {when.format(new Date(lot.from))}
            {relay.lastSeen ? ` · dernière relève à ${hour.format(new Date(relay.lastSeen))}` : ""}
          </p>
          {lot.firstVisit && <p className="tiny">Premier résumé : il couvre les dernières 24 heures.</p>}
        </div>
        {/* Rangés (1er janvier 2027) : la période et la façon dont le résumé est fait ne servent pas à chaque visite. */}
        <details className="recap-options">
          <summary className="btn small">Période et options</summary>
          <div className="cluster">
            <ScrollTabs label="Période du résumé">
              {PERIODS.map(([id, label]) => (
                <Link
                  key={id}
                  href={id === "depuis" ? "/messages" : `/messages?periode=${id}`}
                  aria-current={!lot.firstVisit && lot.period === id ? "page" : undefined}
                >
                  {label}
                </Link>
              ))}
            </ScrollTabs>
            {lot.hasPrevious && lot.period !== "precedent" && (
              <Link className="btn small" href="/messages?periode=precedent">
                Revoir le résumé précédent
              </Link>
            )}
            {/* Un rechargement complet : c'est le seul geste qui remplace le lot figé. */}
            <a className="btn small" href={lot.period === "depuis" ? "/messages" : `/messages?periode=${lot.period}`}>
              Actualiser
            </a>
          </div>
          <p className="tiny muted">
            Résumé fait d&apos;extraits et de règles : aucune IA n&apos;a lu ces messages. Les compteurs portent sur toute la période
            affichée
            {keep ? ", avec les filtres de la liste" : ""}.
          </p>
        </details>
      </header>

      {/* La synthèse générale : des faits comptés, chaque indicateur ouvre son sous-ensemble. */}
      <p className="recap-overview">
        <button type="button" className="link-button" onClick={() => setFilter("toutes")}>
          {totals.conversations} conversation{totals.conversations > 1 ? "s" : ""}
        </button>{" "}
        · {totals.incoming} message{totals.incoming > 1 ? "s" : ""} reçu{totals.incoming > 1 ? "s" : ""} ·{" "}
        <button type="button" className="link-button" onClick={() => setFilter("a-repondre")}>
          {totals.awaitingReply} attend{totals.awaitingReply > 1 ? "ent" : ""} ta réponse
        </button>
        {totals.demands > 0 && (
          <>
            {" · "}
            <button type="button" className="link-button" aria-pressed={filter === "demandes"} onClick={() => setFilter("demandes")}>
              {totals.demands} demande{totals.demands > 1 ? "s" : ""}
            </button>
          </>
        )}
        {totals.changes > 0 && (
          <>
            {" · "}
            <button type="button" className="link-button" aria-pressed={filter === "changements"} onClick={() => setFilter("changements")}>
              {totals.changes} changement{totals.changes > 1 ? "s" : ""}
            </button>
          </>
        )}
      </p>

      <div className="cluster recap-filters">
        <ScrollTabs label="Filtrer le résumé">
          {(
            [
              ["toutes", "Toutes"],
              ["a-repondre", "À répondre"],
              ["mentions", "Mentions"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </ScrollTabs>
        {entryIds.length > 0 && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void run(() => api("/api/messages/resume/lu", { body: { entryIds } }), "Messages du résumé marqués lus.")}
          >
            Marquer les {entryIds.length} messages résumés comme lus
            <span className="sr"> (seulement ceux de ce résumé, pas ceux arrivés depuis)</span>
          </button>
        )}
      </div>
      <Feedback error={error} notice={notice} />
      {newer > 0 && (
        <p className="recap-newer" role="status">
          {newer} conversation{newer > 1 ? "s ont" : " a"} reçu du nouveau depuis l&apos;ouverture ·{" "}
          <a href={lot.period === "depuis" ? "/messages" : `/messages?periode=${lot.period}`}>Actualiser</a>
        </p>
      )}

      {readCount > 0 && (
        <p className="tiny">
          <button type="button" className="link-button" aria-pressed={withRead} onClick={() => setWithRead(!withRead)}>
            {withRead ? "Masquer" : "Afficher aussi"}{" "}
            {readCount > 1 ? `les ${readCount} conversations déjà lues` : "la conversation déjà lue"}
          </button>
        </p>
      )}
      {cards.length === 0 ? (
        <p className="recap-empty">
          {matching.length > 0
            ? "Tout est lu."
            : lot.cards.length > 0
              ? "Aucune conversation ne correspond à ce filtre."
              : relay.late
                ? "Rien de neuf, mais la relève du Mac est en retard : des messages peuvent attendre de l'autre côté."
                : "Rien de neuf depuis ta dernière consultation."}
        </p>
      ) : (
        <ol className="recap-cards">
          {cards.map((c) => {
            const expanded = open.has(c.key);
            const shown = expanded ? c.excerpts : c.excerpts.slice(-1);
            const more = c.excerpts.length > 1;
            const replying = replyTo === c.key;
            return (
              <li key={c.key} className="recap-card" data-read={c.read || undefined}>
                <div className="recap-card-head">
                  <Avatar name={c.title} photo={c.photo} members={c.members} memberPhotos={c.memberPhotos} channel={c.platform} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <h3 className="recap-card-title truncate">{c.title}</h3>
                    <p className="tiny muted">
                      {c.context ?? "Sans projet"}
                      {c.categories.length ? ` · ${c.categories.join(", ")}` : ""} · {c.incoming} nouveau{c.incoming > 1 ? "x" : ""} message
                      {c.incoming > 1 ? "s" : ""}
                      {c.group && c.authors.length ? ` · de ${c.authors.join(", ")}` : ""} ·{" "}
                      <time dateTime={c.lastAt}>{when.format(new Date(c.lastAt))}</time>
                    </p>
                  </div>
                  {/* Une ligne par conversation (1er janvier 2027) : répondre sur place, ouvrir, ou dire « lu ». */}
                  <div className="cluster recap-card-actions">
                    {reply && (
                      <ToolButton
                        icon="reply"
                        label={`Répondre ici : ${c.title}`}
                        pressed={replying}
                        onClick={() => setReplyTo(replying ? null : c.key)}
                      />
                    )}
                    {c.threadId ? (
                      <Link
                        className="btn small"
                        href={`/messages?fil=${c.threadId}`}
                        onClick={(event) => {
                          if (onOpen(c.key)) event.preventDefault();
                        }}
                      >
                        Ouvrir le fil<span className="sr"> : {c.title}</span>
                      </Link>
                    ) : (
                      <button type="button" className="btn small" onClick={() => onOpen(c.key)}>
                        Ouvrir<span className="sr"> : {c.title}</span>
                      </button>
                    )}
                    {c.threadId && !c.read && (
                      <button
                        type="button"
                        className="btn small"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await api("/api/messages/resume/lu", { body: { entryIds: c.entryIds } });
                            setDone((prev) => new Set(prev).add(c.key));
                          }, `${c.title} : marquée lue, retirée d'ici.`)
                        }
                      >
                        ✓ Lu<span className="sr"> : {c.title}</span>
                      </button>
                    )}
                  </div>
                </div>
                {(!c.channel || c.answered === false) && (
                  <p>
                    {c.answered === false ? (
                      <Tag kind="status" tone="warning">
                        En attente de ta réponse
                      </Tag>
                    ) : c.answered ? (
                      <Tag kind="status" tone="ok">
                        Répondu ensuite
                      </Tag>
                    ) : (
                      <Tag kind="status">Réponse à vérifier</Tag>
                    )}
                  </p>
                )}
                {/* Ce qui a changé, ce qui est demandé, ce qui est décidé : toujours visibles, c'est l'essentiel d'un résumé. */}
                {c.changes.length + c.demands.length > 0 && (
                  <ul className={styles.points} aria-label={`À retenir de ${c.title}`}>
                    {c.changes.slice(-2).map((x) => (
                      <li key={`${x.entryId}/${x.summary}`}>
                        <Link href={`/messages?fil=${c.threadId}#bulle-${x.entryId}`}>{x.summary}</Link>
                      </li>
                    ))}
                    {c.demands.slice(-3).map((d) => (
                      <li key={`${d.entryId}/${d.text}`}>
                        <Link href={`/messages?fil=${c.threadId}#bulle-${d.entryId}`}>
                          <span>
                            <strong>
                              {d.to === "toi" ? "On te demande" : "Demandé au groupe"}
                              {d.state === "a-verifier" ? " (tu as écrit ensuite)" : ""} :
                            </strong>{" "}
                            {d.text}
                            {c.group && d.author ? ` — ${d.author}` : ""}
                            {d.date ? ` (${formatDayYear(d.date)})` : ""}
                          </span>
                        </Link>
                      </li>
                    ))}
                    {c.demands.length > 3 && (
                      <li className="tiny">
                        et {c.demands.length - 3} autre{c.demands.length > 4 ? "s" : ""} : « Rattraper » dans la conversation les montre
                        toutes.
                      </li>
                    )}
                  </ul>
                )}
                {c.decision && (
                  <p>
                    <strong>Décidé :</strong> {c.decision.text}
                  </p>
                )}
                <ul className="recap-excerpts" aria-label={`Extraits de ${c.title}`}>
                  {shown.map((x) => (
                    <li key={x.entryId}>
                      <span className="tiny muted">
                        {x.author ?? c.title} · {hour.format(new Date(x.at))}
                        {x.voice === "lu" && " · d'après un vocal"}
                      </span>
                      <span className="recap-excerpt-text">
                        {x.text || (x.voice ? "Vocal non transcrit" : x.media ? "Pièce jointe" : "Message sans texte")}
                      </span>
                    </li>
                  ))}
                </ul>
                {more && (
                  <div className="cluster">
                    <button
                      type="button"
                      className="btn small"
                      aria-expanded={expanded}
                      onClick={() =>
                        setOpen((prev) => {
                          const next = new Set(prev);
                          if (next.has(c.key)) next.delete(c.key);
                          else next.add(c.key);
                          return next;
                        })
                      }
                    >
                      {expanded ? "Replier l'extrait" : `Voir l'extrait (${c.excerpts.length} message${c.excerpts.length > 1 ? "s" : ""})`}
                    </button>
                  </div>
                )}
                {replying && reply && <div className="recap-reply">{reply(c.key)}</div>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
