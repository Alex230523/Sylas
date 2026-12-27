"use client";

import Link from "@/components/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "../hud";
import { useAction, Feedback } from "../use-action";
import { api } from "../use-api";
import { PersonCardButton } from "../crm/person-card";
import { MailBody } from "./mail-detail";
import { openReply } from "./composer/composer-host";

/**
 * Le fil ouvert à droite des Mails (Communication V7, M6 et M7). Les messages vont du plus ancien au plus récent ;
 * les non-lus sont dépliés, les lus repliés. Un message compte comme lu seulement quand son contenu est affiché,
 * déplié, au moins à moitié dans la zone de lecture, dans un onglet visible, pendant un court instant : ni le
 * survol, ni l'aperçu, ni le clic droit, ni un chargement en échec ne le marquent. « Non lu » suspend ce
 * marquage pour ce message jusqu'à la prochaine ouverture volontaire du fil.
 */
export type ThreadMessageView = {
  id: string;
  from: { name: string | null; address: string } | null;
  to: string;
  cc: string;
  date: string;
  dateLabel: string;
  isRead: boolean;
  hasHtml: boolean;
  text: string | null;
  attachments: { name: string; type: string; size: string | null }[];
  removedRemotely: boolean;
  /** Photo de l'expéditeur, si son adresse désigne une seule fiche. */
  photo: string | null;
  sync: { state: "synced" | "pending" | "failed"; error: string | null };
  /** Envoyé par Alex : jamais à « marquer lu », et le nom affiché est le destinataire. */
  outgoing: boolean;
};

const SEEN_DELAY_MS = 700;

export function useSeen(enabled: boolean, onSeen: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!enabled || !node || typeof IntersectionObserver === "undefined") return;
    let visible = false;
    let timer: number | undefined;
    const arm = () => {
      window.clearTimeout(timer);
      if (visible && document.visibilityState === "visible") timer = window.setTimeout(onSeen, SEEN_DELAY_MS);
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = Boolean(entry && entry.intersectionRatio >= 0.5);
        arm();
      },
      { threshold: [0, 0.5, 1] },
    );
    observer.observe(node);
    document.addEventListener("visibilitychange", arm);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener("visibilitychange", arm);
    };
  }, [enabled, onSeen]);
  return ref;
}

export function ThreadView({ messages, initiallyOpen }: { messages: ThreadMessageView[]; initiallyOpen: string[] }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(initiallyOpen));
  // Lu localement dès l'envoi de la demande : le même message n'en envoie jamais une deuxième.
  const [readNow, setReadNow] = useState<Record<string, boolean>>({});
  const [suspended, setSuspended] = useState<Set<string>>(() => new Set());
  const { error, run } = useAction();

  const firstUnread = messages.find((m) => !m.isRead && !m.outgoing)?.id;
  const anchor = useRef<HTMLElement | null>(null);
  useEffect(() => {
    // Se placer sur le premier non-lu ; si tout est lu, le plus récent.
    const target = firstUnread ?? messages.at(-1)?.id;
    const node = target ? document.getElementById(`message-${target}`) : null;
    if (node && node !== anchor.current) {
      anchor.current = node;
      // Le premier message est déjà sous l'objet et les actions du fil : y défiler les cacherait.
      if (target === messages[0]?.id) return;
      // Sur ordinateur, seule la colonne de lecture défile ; sur téléphone, où elle n'a pas de défilement propre, la page.
      const reader = node.closest<HTMLElement>(".mail-reader");
      if (reader && /auto|scroll/.test(getComputedStyle(reader).overflowY) && reader.scrollHeight > reader.clientHeight)
        reader.scrollTop += node.getBoundingClientRect().top - reader.getBoundingClientRect().top - 12;
      else node.scrollIntoView({ block: "start" });
    }
  }, [firstUnread, messages]);

  const setRead = useCallback(
    async (ids: string[], read: boolean, origin: "vue" | "geste") => {
      setReadNow((prev) => ({ ...prev, ...Object.fromEntries(ids.map((id) => [id, read])) }));
      const ok = await run(() => api("/api/mails/lecture", { body: { mailIds: ids, read, origin } }));
      if (!ok) setReadNow((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.includes(id))));
    },
    [run],
  );

  const unreadIds = messages.filter((m) => !(readNow[m.id] ?? m.isRead)).map((m) => m.id);
  return (
    <div className="stack thread-view">
      <div className="cluster thread-tools">
        <button
          type="button"
          className="btn small"
          onClick={() => setOpen(new Set(messages.map((m) => m.id)))}
          disabled={open.size === messages.length}
        >
          Tout développer
        </button>
        <button
          type="button"
          className="btn small"
          disabled={unreadIds.length === 0}
          onClick={() => void setRead(unreadIds, true, "geste")}
        >
          Marquer tout le fil comme lu
        </button>
        <Feedback error={error} />
      </div>
      <ol className="thread-messages">
        {messages.map((m) => (
          <ThreadMessage
            key={m.id}
            message={m}
            first={m.id === firstUnread}
            open={open.has(m.id)}
            read={readNow[m.id] ?? m.isRead}
            suspended={suspended.has(m.id)}
            onToggle={() =>
              setOpen((prev) => {
                const next = new Set(prev);
                if (next.has(m.id)) next.delete(m.id);
                else next.add(m.id);
                return next;
              })
            }
            onSeen={() => void setRead([m.id], true, "vue")}
            onMarkUnread={() => {
              setSuspended((prev) => new Set(prev).add(m.id));
              void setRead([m.id], false, "geste");
            }}
            onMarkRead={() => void setRead([m.id], true, "geste")}
          />
        ))}
      </ol>
    </div>
  );
}

function ThreadMessage({
  message: m,
  first,
  open,
  read,
  suspended,
  onToggle,
  onSeen,
  onMarkUnread,
  onMarkRead,
}: {
  message: ThreadMessageView;
  first: boolean;
  open: boolean;
  read: boolean;
  suspended: boolean;
  onToggle: () => void;
  onSeen: () => void;
  onMarkUnread: () => void;
  onMarkRead: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const markLoaded = useCallback(() => setLoaded(true), []);
  const bodyRef = useSeen(open && loaded && !read && !suspended && !m.outgoing, onSeen);
  const name = m.from?.name || m.from?.address || "Expéditeur inconnu";
  return (
    <li id={`message-${m.id}`} className="thread-message" data-open={open || undefined} data-unread={read ? undefined : ""}>
      {first && (
        <p className="thread-new" role="note">
          Nouveaux messages
        </p>
      )}
      <div className="thread-head">
        <Avatar name={name} photo={m.photo} size={36} />
        <div className="grow" style={{ minWidth: 0 }}>
          <p className="thread-from">
            {m.from ? (
              <PersonCardButton who={{ email: m.from.address.toLowerCase() }} name={name}>
                {name}
              </PersonCardButton>
            ) : (
              name
            )}
            {!read && <span className="sr"> · non lu</span>}
          </p>
          <button type="button" className="thread-toggle" aria-expanded={open} aria-controls={`corps-${m.id}`} onClick={onToggle}>
            <span className="truncate">{open ? `À ${m.to || "—"}` : m.text?.slice(0, 140) || (m.hasHtml ? "Message HTML" : "(vide)")}</span>
            <span className="sr">{open ? " — replier ce message" : " — déplier ce message"}</span>
          </button>
          {open && m.cc && <p className="tiny muted">Cc {m.cc}</p>}
        </div>
        <div className="thread-meta">
          <time className="mono tiny muted" dateTime={m.date}>
            {m.dateLabel}
          </time>
          {!m.outgoing &&
            (read ? (
              <button type="button" className="btn small" onClick={onMarkUnread}>
                Non lu
              </button>
            ) : (
              <button type="button" className="btn small" onClick={onMarkRead}>
                Lu
              </button>
            ))}
        </div>
      </div>
      {m.removedRemotely && <p className="tiny muted">Supprimé chez le fournisseur : seule la copie de SYLAS reste.</p>}
      {m.sync.state !== "synced" && (
        <p className="tiny" data-tone={m.sync.state === "failed" ? "critical" : undefined}>
          {m.sync.state === "pending"
            ? "Synchronisation en attente : la boîte du fournisseur n'a pas encore confirmé."
            : `Synchronisation en échec${m.sync.error ? ` (${m.sync.error})` : ""} : SYLAS réessaiera.`}
        </p>
      )}
      {open && (
        <div id={`corps-${m.id}`} ref={bodyRef} className="thread-body">
          <MailBody id={m.id} hasHtml={m.hasHtml} text={m.text} onLoaded={markLoaded} />
          {m.attachments.length > 0 && (
            <ul className="cluster thread-attachments" aria-label="Pièces jointes">
              {m.attachments.map((a, i) => (
                <li key={`${a.name}-${i}`} className="chip">
                  {a.name}
                  <span className="muted">
                    {" "}
                    · {a.type}
                    {a.size ? ` · ${a.size}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="cluster thread-reply" role="group" aria-label="Répondre à ce message">
            <button type="button" className="btn small" onClick={() => openReply(m.id, "reply")}>
              Répondre
            </button>
            {/* « À tous » n'a de sens que s'il y a d'autres destinataires que soi et l'expéditeur. */}
            {(m.cc || m.to.includes(",")) && (
              <button type="button" className="btn small" onClick={() => openReply(m.id, "reply_all")}>
                Répondre à tous
              </button>
            )}
            <button type="button" className="btn small" onClick={() => openReply(m.id, "forward")}>
              Transférer
            </button>
          </div>
          <p className="tiny">
            <Link href={`/mails/${m.id}`}>Ouvrir ce mail seul</Link>
            {suspended && <span className="muted"> · laissé non lu jusqu&apos;à la prochaine ouverture</span>}
          </p>
        </div>
      )}
    </li>
  );
}

/**
 * Le corps d'un mail ouvert seul (/mails/<id>) : la même règle que dans le fil — lu une fois affiché, visible
 * et regardé un instant, jamais sur un aperçu ni un échec de chargement.
 */
export function MailBodyRead({ id, isRead, hasHtml, text }: { id: string; isRead: boolean; hasHtml: boolean; text: string | null }) {
  const [loaded, setLoaded] = useState(false);
  const [sent, setSent] = useState(isRead);
  const { error, run } = useAction();
  const markLoaded = useCallback(() => setLoaded(true), []);
  const onSeen = useCallback(() => {
    setSent(true);
    void run(() => api("/api/mails/lecture", { body: { mailIds: [id], read: true, origin: "vue" } }));
  }, [id, run]);
  const ref = useSeen(loaded && !sent, onSeen);
  return (
    <div ref={ref}>
      <MailBody id={id} hasHtml={hasHtml} text={text} onLoaded={markLoaded} />
      <Feedback error={error} />
    </div>
  );
}
