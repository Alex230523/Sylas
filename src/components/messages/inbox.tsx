"use client";

import { RemoveShared } from "./share";
import { MessageLinks, type Option } from "./links";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CHANNELS, conversations, initialFilter, type Conversation, type Filter } from "@/domains/messages/inbox";
import { SlackWaitingActions } from "../today/slack-waiting";
import styles from "./inbox.module.css";

const stamp = new Intl.DateTimeFormat("fr-BE", {
  timeZone: "Europe/Brussels",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
function Avatar({ row }: { row: Conversation }) {
  return (
    <span aria-hidden="true" className={styles.avatar}>
      {row.sender.trim().slice(0, 1).toLocaleUpperCase("fr")}
      {row.channel !== "Slack" && (
        <span
          style={{
            position: "absolute",
            bottom: -5,
            right: -7,
            color: "white",
            fontSize: 10,
            border: "2px solid white",
            borderRadius: 6,
            padding: "2px 4px",
            background:
              ({ WhatsApp: "#087f50", LinkedIn: "#0a66c2", Messenger: "#165de9", Instagram: "#b71f65" } as Record<string, string>)[
                row.channel
              ] ?? "#48546a",
          }}
        >
          {row.channel === "LinkedIn" ? "in" : row.channel.slice(0, 2)}
        </span>
      )}
      {row.channel === "Slack" && (
        <svg viewBox="0 0 24 24" width="21" height="21">
          {["#36c5f0", "#2eb67d", "#ecb22e", "#e01e5a"].map((fill, i) => (
            <g key={fill} fill={fill} transform={"rotate(" + 90 * i + " 12 12)"}>
              <rect x="1" y="6.6" width="10.4" height="4.8" rx="2.4" />
              <path d="M11.4 5.7H9A2.4 2.4 0 1 1 11.4 3.3Z" />
            </g>
          ))}
        </svg>
      )}
    </span>
  );
}

export function MessageInbox({
  items,
  contacts,
  contexts,
  today,
  contact,
}: {
  items: Conversation[];
  contacts: Option[];
  contexts: Option[];
  today: string;
  contact?: string;
}) {
  const [filters, setFilters] = useState<Filter>({ ...initialFilter, personId: contact });
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const router = useRouter();
  const rows = conversations(items, filters);
  const active = rows.find((row) => row.key === selected) ?? rows[0];
  const draft = active ? (drafts[active.key] ?? "") : "";
  const open = active && active.key === selected;
  const badges = [filters.kind, filters.task, filters.channel, filters.personId, filters.contextId, filters.deadline].filter(
    (v) => v && v !== "all",
  ).length;
  function update(values: Partial<Filter>) {
    setFilters(values === initialFilter ? initialFilter : { ...filters, ...values });
    setSelected(null);
  }
  return (
    <div className={styles.layout} data-open={open ? "yes" : "no"}>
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
              <select className="select" value={filters.channel} onChange={(e) => update({ channel: e.target.value as Filter["channel"] })}>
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
              <Avatar row={row} />
              <span className={styles.summary}>
                <strong>{row.person || row.sender}</strong>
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
                {row.messages > 1 && <b>{row.messages} messages</b>}
              </span>
            </button>
          ))}
        </div>
        {!active && (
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
        <button className={"btn " + styles.back} onClick={() => setSelected(null)}>
          ← Conversations
        </button>
        {!active ? (
          <div className={styles.empty}>Les extraits des messages à traiter apparaîtront ici.</div>
        ) : (
          <>
            <header className={styles.heading}>
              <Avatar row={active} />
              <div>
                <h2>{active.sender}</h2>
                <span className="soft">
                  {active.channel} · {active.channel !== "Slack" ? active.place : active.kind === "dm" ? "Message privé" : active.place}
                </span>
              </div>
            </header>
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
    </div>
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
