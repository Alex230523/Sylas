"use client";

import { RemoveShared } from "./share";
import { MessageComposer } from "./message-composer";
import { MessageLinks, type Option } from "./links";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CHANNELS, conversations, initialFilter, type Conversation, type Filter } from "@/domains/messages/inbox";
import {
  categoriesOf,
  GROUPING_LABELS,
  GROUPINGS,
  groupConversations,
  SORT_LABELS,
  sortConversations,
  SORTS,
  type Grouping,
  type Sort,
} from "@/domains/messages/arrange";
import { ThreadAssociation } from "./thread-association";
import { SlackWaitingActions } from "../today/slack-waiting";
import { Avatar } from "../hud";
import { SplitPane, type PaneFormat } from "../split-pane";
import styles from "./inbox.module.css";
import { PersonCardButton } from "../crm/person-card";
import { ThreadConversation } from "./thread-conversation";
import { MessageRecap, type RecapView } from "./recap";
import type { Gestures, RowGesture } from "@/domains/messages/alert-rules";
import type { AlertChoice } from "./alert-mode";
import type { ComposerHandle } from "./message-composer";
import { PullToRefresh } from "./pull-refresh";
import { SWIPE_DISTANCE, useGestures } from "./gestures";
import { api } from "../use-api";

const stamp = new Intl.DateTimeFormat("fr-BE", {
  timeZone: "Europe/Brussels",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
// L'avatar partagé de Mails, Messages et Contacts (Communication V7, étape 03).
function RowAvatar({ row }: { row: Conversation }) {
  return <Avatar name={row.sender} photo={row.photo} channel={row.channel} />;
}

export function MessageInbox({
  items,
  contacts,
  contexts,
  projects,
  today,
  contact,
  paneSizes,
  categoryOptions = [],
  initialSelected,
  recap,
  relay,
  gestures,
  alerts,
  replyFirst = false,
}: {
  items: Conversation[];
  contacts: Option[];
  contexts: Option[];
  /** Les projets qui existent : les seuls où une conversation peut aussi se ranger (15A). */
  projects: Option[];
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
  gestures: Gestures;
  /** La règle d'alerte de chaque conversation qui en a une. */
  alerts: Record<string, AlertChoice>;
  /** Ouvert par « Répondre » d'une notification : le curseur va dans l'éditeur, rien n'est transmis. */
  replyFirst?: boolean;
}) {
  const [filters, setFilters] = useState<Filter>({ ...initialFilter, personId: contact });
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<string | null>(initialSelected ?? null);
  const [replyFocus, setReplyFocus] = useState<string | null>(replyFirst ? (initialSelected ?? null) : null);
  const composer = useRef<ComposerHandle>(null);
  const [done, setDone] = useState<{ text: string; undo: () => Promise<unknown> } | null>(null);
  const [failure, setFailure] = useState("");
  const router = useRouter();
  const categoryLabels = useMemo(
    () => new Map(categoryOptions.flatMap((s) => s.categories.map((c) => [c.id, c.label] as const))),
    [categoryOptions],
  );
  const [arrangement, arrange] = useArrangement();
  const rows = sortConversations(conversations(items, filters), arrangement.sort, categoryLabels);
  const sections = groupConversations(rows, arrangement.group, categoryLabels);
  const accounts = [...new Map(items.flatMap((i) => (i.account && i.accountId ? [[i.accountId, i.account] as const] : [])))];
  // Aucune conversation présélectionnée (MSG6) : sans choix d'Alex, la surface de droite montre le résumé.
  // Lue, une conversation quitte la vue « Non lus » : elle reste ouverte sous les yeux d'Alex jusqu'à ce qu'il en change.
  const [opened, setOpened] = useState<Conversation | null>(null);
  const kept = selected && opened?.key === selected ? { ...opened, unread: 0 } : undefined;
  const active = rows.find((row) => row.key === selected) ?? kept ?? (recap ? undefined : rows[0]);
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
  const refresh = useCallback(() => router.refresh(), [router]);
  const flag = (threadId: string, value: boolean) => api("/api/messages/fils/classement", { body: { threadId, flag: "archived", value } });
  const mark = (threadId: string, read: boolean) => api("/api/messages/fils/lecture", { body: { threadId, read, origin: "geste" } });
  /** Un geste sur une ligne, avec son annulation tant qu'Alex n'en fait pas un autre. */
  const gesture = async (row: Conversation, what: RowGesture) => {
    const id = row.threadId;
    if (!id || what === "aucun") return;
    const name = row.person || row.sender;
    const unread = Boolean(row.unread);
    setFailure("");
    try {
      if (what === "archiver") {
        await flag(id, !row.archived);
        if (selected === row.key) setSelected(null);
        setDone({
          text: row.archived ? `${name} : sortie des archives.` : `${name} : archivée.`,
          undo: () => flag(id, Boolean(row.archived)),
        });
      } else {
        await mark(id, unread);
        // « Lu » a pu partir vers la source : l'annuler ne le reprend que dans SYLAS.
        setDone({ text: unread ? `${name} : lue.` : `${name} : non lue dans SYLAS.`, undo: () => mark(id, !unread) });
      }
      router.refresh();
    } catch (e) {
      setFailure((e as Error).message);
    }
  };
  const badges = [filters.kind, filters.task, filters.channel, filters.personId, filters.contextId, filters.accountId].filter(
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
              {accounts.length > 0 && (
                <label className="field">
                  Compte
                  <select className="select" value={filters.accountId ?? ""} onChange={(e) => update({ accountId: e.target.value })}>
                    <option value="">Tous</option>
                    {accounts.map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button className="btn" onClick={() => update(initialFilter)}>
                Réinitialiser
              </button>
            </div>
          </div>
          <div className={styles.arrange}>
            <label className="field">
              <span>Trier</span>
              <select className="select" value={arrangement.sort} onChange={(e) => arrange({ sort: e.target.value as Sort })}>
                {SORTS.map((s) => (
                  <option key={s} value={s}>
                    {SORT_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Regrouper</span>
              <select className="select" value={arrangement.group} onChange={(e) => arrange({ group: e.target.value as Grouping })}>
                {GROUPINGS.map((g) => (
                  <option key={g} value={g}>
                    {GROUPING_LABELS[g]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className={styles.meta}>
            <span aria-live="polite">
              {rows.length} conversation{rows.length > 1 ? "s" : ""}
            </span>
            <button className="btn" onClick={() => router.refresh()}>
              Actualiser
            </button>
          </div>
          <PullToRefresh enabled={gestures.pullRefresh} onRefresh={refresh} />
          <div role="status">
            {done && (
              <p className="cluster tiny">
                {done.text}
                <button
                  type="button"
                  className="btn small"
                  onClick={() => {
                    void done
                      .undo()
                      .then(() => {
                        setDone(null);
                        router.refresh();
                      })
                      .catch((e: Error) => setFailure(e.message));
                  }}
                >
                  Annuler
                </button>
              </p>
            )}
          </div>
          {failure && (
            <p role="alert" className="tiny">
              {failure}
            </p>
          )}
          <div className={styles.rows}>
            {sections.map((section) => (
              <ListSection key={section.key} label={section.label} count={section.rows.length}>
                {section.rows.map((row) => (
                  <SwipeRow
                    key={row.key}
                    row={row}
                    gestures={gestures}
                    current={row.key === active?.key}
                    onOpen={() => {
                      setSelected(row.key);
                      setOpened(row);
                    }}
                    onGesture={(what) => void gesture(row, what)}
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
                      {row.context && <span>{[row.context, ...(row.otherContexts ?? [])].join(" · ")}</span>}
                      <span>
                        {row.account ?? row.channel} · {row.channel !== "Slack" ? row.place : row.kind === "dm" ? "Privé" : row.place}
                      </span>
                      {arrangement.group === "categorie" && (row.categories?.length ?? 0) > 1 && (
                        <span>Aussi : {categoriesOf(row, categoryLabels).slice(1).join(", ")}</span>
                      )}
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
                  </SwipeRow>
                ))}
              </ListSection>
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
                onReply={(key) => {
                  if (!items.some((i) => i.key === key)) return false;
                  recapScroll.current = window.scrollY;
                  setSelected(key);
                  setReplyFocus(key);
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
              {active.threadId && !active.contextId && !active.privateMode && (
                <ThreadAssociation key={"projet/" + active.threadId} threadId={active.threadId} />
              )}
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
                  mainProject={active.contextId ? { id: active.contextId, label: active.context ?? "Contexte archivé" } : null}
                  otherProjects={active.otherProjects ?? []}
                  projects={projects}
                  archived={Boolean(active.archived)}
                  privateMode={Boolean(active.privateMode)}
                  alert={alerts[active.threadId] ?? "default"}
                  gestures={gestures}
                  appLink={active.link}
                  onQuote={(message) => composer.current?.quote(message)}
                  onArchived={() => setSelected(null)}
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
              {/* MSG9 : la réponse se rédige juste sous le fil, avant les liens et les actions de la conversation. */}
              <MessageComposer
                key={active.key}
                conversationKey={active.key}
                title={active.person || active.sender}
                app={active.channel}
                link={active.link}
                precise={active.channel === "Slack"}
                autoFocus={replyFocus === active.key}
                handle={composer}
              />
              <MessageLinks key={active.key + "/" + active.revision} item={active} contacts={contacts} contexts={contexts} />
              {(active.channel !== "Slack" || (active.threadId && !active.waiting)) && (
                <div className="cluster">
                  <a className="btn" href={active.link} target="_blank" rel="noopener noreferrer">
                    Ouvrir {active.channel}
                  </a>
                  {/* Une conversation durable ne se supprime pas d'ici : Réglages › Messages l'exclut ou efface sa copie. */}
                  {!active.key.startsWith("thread/") && <RemoveShared key={active.key} id={active.sourceId} />}
                </div>
              )}
              {active.channel === "Slack" && (!active.threadId || active.waiting) && (
                <SlackWaitingActions
                  key={active.key}
                  label={active.sender}
                  id={active.sourceId}
                  permalink={active.link}
                  taskId={active.taskId}
                />
              )}
            </>
          )}
        </section>
      </SplitPane>
    </div>
  );
}

/** Le tri et le regroupement choisis, gardés dans ce navigateur : on les retrouve en revenant de Contacts. */
const ARRANGE_KEY = "sylas.messages.liste";
function useArrangement() {
  const [value, setValue] = useState<{ sort: Sort; group: Grouping }>({ sort: "recent", group: "aucun" });
  useEffect(() => {
    try {
      // Lu après l'hydratation : le serveur ne connaît pas ce choix.
      const saved = JSON.parse(window.localStorage.getItem(ARRANGE_KEY) ?? "null") as { sort?: Sort; group?: Grouping } | null;
      if (saved && SORTS.includes(saved.sort!) && GROUPINGS.includes(saved.group!))
        queueMicrotask(() => setValue({ sort: saved.sort!, group: saved.group! }));
    } catch {
      // Stockage refusé ou illisible : l'ordre habituel.
    }
  }, []);
  const change = (patch: Partial<typeof value>) => {
    const next = { ...value, ...patch };
    setValue(next);
    try {
      window.localStorage.setItem(ARRANGE_KEY, JSON.stringify(next));
    } catch {
      // Stockage refusé : le choix vaut pour cette page.
    }
  };
  return [value, change] as const;
}

/** Une section repliable ; sans regroupement, la liste telle quelle. */
function ListSection({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  if (!label) return <>{children}</>;
  return (
    <details className={styles.section} open>
      <summary>
        {label} <span className="tiny soft">{count}</span>
      </summary>
      {children}
    </details>
  );
}

const GESTURE_LABEL = (what: RowGesture, row: Conversation) =>
  what === "archiver" ? (row.archived ? "Sortir des archives" : "Archiver") : what === "lu" ? (row.unread ? "Lu" : "Non lu") : "";

/** Une ligne de la liste. Glisser fait le geste choisi dans les réglages ; Archiver et Lu ont leur bouton dans la conversation. */
function SwipeRow({
  row,
  gestures,
  current,
  onOpen,
  onGesture,
  children,
}: {
  row: Conversation;
  gestures: Gestures;
  current: boolean;
  onOpen: () => void;
  onGesture: (what: RowGesture) => void;
  children: ReactNode;
}) {
  const on = (what: RowGesture) => (row.threadId && what !== "aucun" ? () => onGesture(what) : undefined);
  const { offset, handlers, swallowClick } = useGestures({ onSwipeLeft: on(gestures.swipeLeft), onSwipeRight: on(gestures.swipeRight) });
  return (
    <div className={styles.swipe} data-armed={Math.abs(offset) >= SWIPE_DISTANCE || undefined}>
      {offset !== 0 && (
        <span className={styles.swipeHint} data-side={offset > 0 ? "left" : "right"} aria-hidden="true">
          {GESTURE_LABEL(offset > 0 ? gestures.swipeRight : gestures.swipeLeft, row)}
        </span>
      )}
      <button
        type="button"
        className={styles.row}
        aria-current={current ? "true" : undefined}
        style={offset ? { transform: `translateX(${offset}px)`, background: "var(--panel)" } : undefined}
        onClick={() => {
          if (!swallowClick()) onOpen();
        }}
        {...handlers}
      >
        {children}
      </button>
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
