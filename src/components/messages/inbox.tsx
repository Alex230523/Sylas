"use client";

import { RemoveShared } from "./share";
import { MessageLinks, type Option } from "./links";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CHANNELS, conversations, initialFilter, type Conversation, type Filter } from "@/domains/messages/inbox";
import { SlackWaitingActions } from "../today/slack-waiting";
import { Avatar } from "../hud";
import { SplitPane, type PaneFormat } from "../split-pane";
import styles from "./inbox.module.css";
import { PersonCardButton } from "../crm/person-card";
import { ThreadConversation } from "./thread-conversation";
import { MessageRecap, type RecapView } from "./recap";

const stamp = new Intl.DateTimeFormat("fr-BE", {
  timeZone: "Europe/Brussels",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
// L'avatar partagé de Mails, Messages et Contacts (Communication V7, étape 03).
function RowAvatar({ row }: { row: Conversation }) {
  return <Avatar name={row.sender} channel={row.channel} />;
}

export function MessageInbox({
  items,
  contacts,
  contexts,
  today,
  contact,
  paneSizes,
  categoryOptions = [],
  initialSelected,
  recap,
  relay,
}: {
  items: Conversation[];
  contacts: Option[];
  contexts: Option[];
  today: string;
  contact?: string;
  /** Les largeurs de colonne mémorisées pour cet écran (Réglages › Apparence, M4). */
  paneSizes?: Partial<Record<PaneFormat, Record<string, number>>>;
  /** Les 22 catégories communes, par section, pour classer une conversation entière (MSG5). */
  categoryOptions?: { section: string; categories: { id: string; label: string }[] }[];
  /** La conversation ouverte par un lien direct (`?fil=`). */
  initialSelected?: string;
  /** MSG6 : le résumé, montré quand aucune conversation n'est ouverte. */
  recap?: RecapView;
  relay?: { lastSeen: string | null; late: boolean };
}) {
  const [filters, setFilters] = useState<Filter>({ ...initialFilter, personId: contact });
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<string | null>(initialSelected ?? null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const router = useRouter();
  const rows = conversations(items, filters);
  // Aucune conversation présélectionnée (MSG6) : sans choix d'Alex, la surface de droite montre le résumé.
  const active = rows.find((row) => row.key === selected) ?? (recap ? undefined : rows[0]);
  const draft = active ? (drafts[active.key] ?? "") : "";
  const open = active && active.key === selected;
  // Sur téléphone, une entrée ordinaire montre le résumé, avec un accès explicite aux conversations.
  const [listOnPhone, setListOnPhone] = useState(false);
  const showDetail = open || (recap && !active && !listOnPhone);
  // Le lot du résumé est figé au premier affichage de cet écran ; un rafraîchissement ne fait que signaler du nouveau.
  const [frozenRecap] = useState(recap);
  const recapScroll = useRef<number | null>(null);
  const backToRecap = () => {
    setSelected(null);
    const y = recapScroll.current;
    if (y !== null) requestAnimationFrame(() => window.scrollTo({ top: y }));
  };
  const badges = [filters.kind, filters.task, filters.channel, filters.personId, filters.contextId, filters.deadline].filter(
    (v) => v && v !== "all",
  ).length;
  function update(values: Partial<Filter>) {
    setFilters(values === initialFilter ? initialFilter : { ...filters, ...values });
    setSelected(null);
  }
  return (
    <div className={styles.layout} data-open={showDetail ? "yes" : "no"}>
      <SplitPane
        view="messages"
        handle="liste"
        label="Largeur de la liste des conversations"
        min={292}
        max={520}
        initial={360}
        saved={paneSizes}
      >
        <section className={styles.list} aria-label="Conversations">
          <div className={styles.toolbar}>
            <input
              type="search"
              className="input"
              placeholder="Rechercher…"
              aria-label="Rechercher dans les messages"
              value={filters.term}
              onChange={(e) => update({ term: e.target.value })}
            />
            <button className="btn" aria-expanded={expanded} aria-controls="message-filters" onClick={() => setExpanded(!expanded)}>
              Filtres{badges > 0 ? " · " + badges : ""}
            </button>
          </div>
          <div id="message-filters" hidden={!expanded}>
            <div className={styles.filters}>
              <label className="field">
                <span>Plateforme</span>
                <select
                  className="select"
                  value={filters.channel}
                  onChange={(e) => update({ channel: e.target.value as Filter["channel"] })}
                >
                  <option value="all">Toutes</option>
                  {CHANNELS.filter((c) => items.some((item) => item.channel === c)).map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Type</span>
                <select className="select" value={filters.kind} onChange={(e) => update({ kind: e.target.value as Filter["kind"] })}>
                  <option value="all">Tous</option>
                  <option value="dm">Messages privés</option>
                  <option value="group">Groupes</option>
                  <option value="mention">Mentions</option>
                </select>
              </label>
              <label className="field">
                <span>Suivi</span>
                <select className="select" value={filters.task} onChange={(e) => update({ task: e.target.value as Filter["task"] })}>
                  <option value="all">Tout</option>
                  <option value="linked">Avec tâche</option>
                  <option value="open">Sans tâche</option>
                </select>
              </label>
              <label className="field">
                Contact
                <select className="select" value={filters.personId ?? ""} onChange={(e) => update({ personId: e.target.value })}>
                  <option value="">Tous</option>
                  {contacts
                    .filter((c) => items.some((i) => i.personId === c.id) || c.id === filters.personId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                </select>
              </label>
              <label className="field">
                Contexte
                <select className="select" value={filters.contextId ?? ""} onChange={(e) => update({ contextId: e.target.value })}>
                  <option value="">Tous</option>
                  {contexts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <input type="checkbox" checked={!!filters.deadline} onChange={(e) => update({ deadline: e.target.checked })} /> Échéances en
                premier
              </label>
              <button className="btn" onClick={() => update(initialFilter)}>
                Réinitialiser
              </button>
            </div>
          </div>
          <div className={styles.meta}>
            <span aria-live="polite">
              {rows.length} à traiter · {filters.deadline ? "Échéances ↑" : "Plus récents ↓"}
            </span>
            <button className="btn" onClick={() => router.refresh()}>
              Actualiser
            </button>
          </div>
          <div className={styles.rows}>
            {rows.map((row) => (
              <button
                type="button"
                className={styles.row}
                key={row.key}
                aria-current={row.key === active?.key ? "true" : undefined}
                onClick={() => setSelected(row.key)}
              >
                <RowAvatar row={row} />
                <span className={styles.summary} data-unread={row.unread ? "" : undefined}>
                  <strong>
                    {row.pinned && (
                      <span className={styles.pin} aria-label="Épinglée">
                        📌{" "}
                      </span>
                    )}
                    {row.person || row.sender}
                    {row.favorite && (
                      <span className={styles.star} aria-label="Favori">
                        {" "}
                        ★
                      </span>
                    )}
                  </strong>
                  {row.context && <span>{row.context}</span>}
                  <span>
                    {row.channel} · {row.channel !== "Slack" ? row.place : row.kind === "dm" ? "Privé" : row.place}
                  </span>
                  <span>{row.excerpt || "Message sans texte"}</span>
                </span>
                <span className={styles.time}>
                  <span title={stamp.format(row.received)}>{row.age}</span>
                  {row.due && (
                    <b>
                      {row.due < today ? "En retard · " : row.due === today ? "Aujourd’hui · " : "Avant le "}
                      {row.due.split("-").reverse().join("/")}
                    </b>
                  )}
                  {row.taskId && <span>Tâche liée</span>}
                  {row.unread ? (
                    <b className={styles.unread} aria-label={`${row.unread} non lu${row.unread > 1 ? "s" : ""}`}>
                      {row.unread}
                    </b>
                  ) : (
                    row.messages > 1 && <b>{row.messages} messages</b>
                  )}
                </span>
              </button>
            ))}
          </div>
          {rows.length === 0 && (
            <div className={styles.empty}>
              {items.length ? "Aucun résultat pour ces filtres." : "Aucun message en attente."}
              {items.length > 0 && (
                <button className="btn" onClick={() => update(initialFilter)}>
                  Tout afficher
                </button>
              )}
            </div>
          )}
        </section>
        <section className={styles.detail} aria-label="Détail du message">
          <button
            className={"btn " + styles.back}
            onClick={() => {
              setSelected(null);
              if (!active) setListOnPhone(true);
            }}
          >
            ← Conversations
          </button>
          {recap && (
            // Monté une fois et seulement masqué : le lot, le filtre et les extraits dépliés survivent à l'aller-retour.
            <div hidden={Boolean(active)}>
              <MessageRecap
                recap={frozenRecap ?? recap}
                latest={recap}
                relay={relay ?? { lastSeen: null, late: false }}
                onOpen={(key) => {
                  if (!items.some((i) => i.key === key)) return false;
                  recapScroll.current = window.scrollY;
                  setSelected(key);
                  return true;
                }}
              />
            </div>
          )}
          {!active && recap ? null : !active ? (
            <div className={styles.empty}>Les extraits des messages à traiter apparaîtront ici.</div>
          ) : (
            <>
              {recap && (
                <button type="button" className="btn small" style={{ alignSelf: "flex-start" }} onClick={backToRecap}>
                  ← Résumé
                </button>
              )}
              <header className={styles.heading}>
                <RowAvatar row={active} />
                <div>
                  <h2>
                    {active.personId ? (
                      // La clé change avec la conversation : une fiche ouverte se referme, jamais l'ancienne personne ici.
                      <PersonCardButton
                        key={active.key + "/" + active.personId}
                        who={{ personId: active.personId }}
                        name={active.person || active.sender}
                      />
                    ) : (
                      active.sender
                    )}
                  </h2>
                  <span className="soft">
                    {active.channel} · {active.channel !== "Slack" ? active.place : active.kind === "dm" ? "Message privé" : active.place}
                  </span>
                </div>
              </header>
              {active.threadId && <OtherThreads current={active} items={items} onSwitch={(key) => setSelected(key)} />}
              {active.threadId ? (
                <ThreadConversation
                  key={active.threadId}
                  threadId={active.threadId}
                  title={active.person || active.sender}
                  group={active.kind === "group"}
                  platform={active.channel}
                  readSortKey={active.readSortKey ?? null}
                  lastMessageAt={active.received}
                  unread={active.unread ?? 0}
                  voluntary={Boolean(open)}
                  favorite={Boolean(active.favorite)}
                  pinned={Boolean(active.pinned)}
                  categories={active.categories ?? []}
                  categoryOptions={categoryOptions}
                />
              ) : (
                <div className={styles.preview}>
                  <span className="tiny muted">
                    {active.key.startsWith("thread/")
                      ? `Dernier message · ${active.messages} dans la conversation`
                      : active.channel === "Slack"
                        ? "Dernier extrait"
                        : active.place === "Beeper"
                          ? "Reçu via Beeper"
                          : "Extrait partagé"}{" "}
                    · {stamp.format(active.received)}
                  </span>
                  <p>{active.excerpt || "Ouvre la conversation pour consulter ce contenu."}</p>
                </div>
              )}
              <MessageLinks key={active.key + "/" + active.revision} item={active} contacts={contacts} contexts={contexts} />
              {active.channel !== "Slack" && (
                <div className="cluster">
                  <a className="btn" href={active.link} target="_blank" rel="noopener noreferrer">
                    Ouvrir {active.channel}
                  </a>
                  {/* Une conversation durable ne se supprime pas d'ici : Réglages › Messages l'exclut ou efface sa copie. */}
                  {!active.key.startsWith("thread/") && <RemoveShared key={active.key} id={active.sourceId} />}
                </div>
              )}
              {active.channel === "Slack" && (
                <SlackWaitingActions
                  key={active.key}
                  label={active.sender}
                  id={active.sourceId}
                  permalink={active.link}
                  taskId={active.taskId}
                />
              )}
              <ReplyDraft key={active.key} draft={draft} setDraft={(value) => setDrafts((old) => ({ ...old, [active.key]: value }))} />
            </>
          )}
        </section>
      </SplitPane>
    </div>
  );
}

/**
 * Les autres conversations directes de la même personne (MSG7), une par application et par compte : on bascule
 * en un clic, chacune garde sa position, ses non-lus et son brouillon. Seulement pour une personne reconnue.
 */
function OtherThreads({ current, items, onSwitch }: { current: Conversation; items: Conversation[]; onSwitch: (key: string) => void }) {
  const others = current.personId
    ? items.filter((i) => i.threadId && i.kind === "dm" && i.personId === current.personId && i.key !== current.key)
    : [];
  if (!others.length) return null;
  return (
    <nav className="cluster" aria-label="Autres conversations de cette personne">
      {others.map((o) => (
        <button key={o.key} type="button" className="btn small" onClick={() => onSwitch(o.key)}>
          {o.channel}
          {o.unread ? ` · ${o.unread} non lu${o.unread > 1 ? "s" : ""}` : ""}
        </button>
      ))}
    </nav>
  );
}

function ReplyDraft({ draft, setDraft }: { draft: string; setDraft: (value: string) => void }) {
  const [copy, setCopy] = useState("");
  return (
    <div className={styles.compose}>
      <label className="field">
        <span>Brouillon personnel</span>
        <textarea
          className="textarea"
          rows={3}
          value={draft}
          placeholder="Préparer ma réponse…"
          onChange={(e) => {
            setDraft(e.target.value);
            setCopy("");
          }}
        />
      </label>
      <p className="tiny soft">
        Le brouillon reste en mémoire sur cet écran. Copie-le puis ouvre la messagerie d’origine pour répondre. Aucune analyse IA.
      </p>
      <div className="cluster">
        <button
          type="button"
          disabled={!draft.trim()}
          className="btn primary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(draft);
              setCopy("Brouillon copié.");
            } catch {
              setCopy("Sélectionne le texte pour le copier manuellement.");
            }
          }}
        >
          Copier la réponse
        </button>
        <span role="status">{copy}</span>
      </div>
    </div>
  );
}
