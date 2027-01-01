"use client";
import Link from "@/components/link";
import { useState } from "react";
import type { Conversation } from "@/domains/messages/inbox";
import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";
export type Option = { id: string; label: string };
export function MessageLinks({ item, contacts, contexts }: { item: Conversation; contacts: Option[]; contexts: Option[] }) {
  const [person, setPerson] = useState(item.personId ?? "");
  const [context, setContext] = useState(item.contextId ?? "");
  const [identity, setIdentity] = useState(item.showIdentity);
  const [term, setTerm] = useState("");
  const { run, busy, error, notice } = useAction();
  // Le lien vers la fiche prend l'identifiant du carnet, jamais la valeur lue dans le menu (CodeQL : texte du DOM réinterprété).
  const chosen = contacts.find((p) => p.id === person);
  const options = contacts.filter((p) => p.id === person || p.label.toLowerCase().includes(term.trim().toLowerCase()));
  return (
    <details className="thread-links">
      {/* Sans fiche reliée, le bouton dit ce qu'il y a à faire en premier. */}
      <summary className="btn small">
        {item.personId ? "Contact, contexte et échéance" : "Relier à une fiche, contexte et échéance"}
      </summary>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          const due = new FormData(event.currentTarget).get("due") || null;
          void run(
            () =>
              api("/api/messages/liens", {
                body: {
                  id: item.sourceId,
                  revision: item.revision,
                  personId: person || null,
                  contextId: context || null,
                  due,
                  showIdentity: Boolean(person && identity && item.sourceId.startsWith("dm:")),
                },
              }),
            "Liens enregistrés.",
          );
        }}
      >
        <fieldset disabled={busy} className="stack" style={{ border: 0, padding: 0, minWidth: 0 }}>
          {contacts.length > 15 && (
            <input
              className="input"
              type="search"
              aria-label="Filtrer le carnet"
              placeholder="Filtrer le carnet…"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
          )}
          <label className="field">
            Contact
            <select
              className="select"
              value={person}
              onChange={(e) => {
                setPerson(e.target.value);
                setIdentity(false);
              }}
            >
              <option value="">Aucun</option>
              {person && !contacts.some((p) => p.id === person) && (
                <option disabled value={person}>
                  Fiche indisponible
                </option>
              )}
              {options.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          {chosen && (
            <Link className="lnk" target="_blank" rel="noopener" href={`/contacts/${encodeURIComponent(chosen.id)}`}>
              Vérifier la fiche ↗
            </Link>
          )}
          <label className="field">
            Projet ou contexte
            <select
              className="select"
              value={context}
              onChange={(e) => {
                setContext(e.target.value);
                setIdentity(false);
              }}
            >
              <option value="">Aucun</option>
              {context && !contexts.some((p) => p.id === context) && (
                <option disabled value={context}>
                  Contexte archivé
                </option>
              )}
              {contexts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Répondre avant le
            <input type="date" className="input" min="2000-01-01" max="9999-12-31" name="due" defaultValue={item.due ?? ""} />
          </label>
          {item.sourceId.startsWith("dm:") && person && (
            <label>
              <input type="checkbox" checked={identity} onChange={(e) => setIdentity(e.target.checked)} /> Afficher le nom et le contexte
              dans les notifications de cette conversation, y compris sur l’écran verrouillé.
            </label>
          )}
          {item.channel === "Slack" && !item.sourceId.startsWith("thread:") && (
            <p className="tiny soft">
              Le contexte et l’échéance enregistrés seront repris à la création d’une tâche. Les tâches existantes restent inchangées.
            </p>
          )}
          <button className="btn primary" type="submit">
            Enregistrer les liens
          </button>
        </fieldset>
        <Feedback error={error} notice={notice} />
      </form>
    </details>
  );
}
