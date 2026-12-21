"use client";
import { useState } from "react";
import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";

/**
 * Réglages › Messages › Conversations relevées (Communication V7, MSG3). Chaque groupe et chaque
 * conversation d'un compte activé est relevé d'office ; ici on en exclut un, on le passe en mode
 * privé, ou on efface la copie gardée par SYLAS. Rien de tout cela ne touche l'application d'origine.
 */
export type InventoryRow = {
  id: string;
  platform: string;
  kind: "direct" | "group" | "channel";
  title: string | null;
  excluded: boolean;
  privateMode: boolean;
  entries: number;
  lastMessage: string | null;
  history: string;
};

const KIND = { direct: "Conversation", group: "Groupe", channel: "Canal" } as const;

export function ThreadInventory({ rows }: { rows: InventoryRow[] }) {
  const [term, setTerm] = useState("");
  const [kind, setKind] = useState<"groups" | "direct" | "all">("groups");
  const { run, busy, error, notice } = useAction();
  const words = term.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rows.filter((row) => {
    if (kind === "groups" && row.kind === "direct") return false;
    if (kind === "direct" && row.kind !== "direct") return false;
    const text = `${row.title ?? ""} ${row.platform}`.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    return words.every((w) => text.includes(w));
  });
  // La case suit le clic tout de suite (le serveur confirme ensuite) ; un échec la remet comme avant.
  const [optimistic, setOptimistic] = useState<Record<string, boolean>>({});
  const set = (path: string, id: string, value: boolean, done: string) => {
    const key = `${path}/${id}`;
    const checked = path.endsWith("exclusion") ? !value : value;
    setOptimistic((old) => ({ ...old, [key]: checked }));
    void run(() => api(path, { body: { id, value } }), done).then((ok) => {
      if (!ok)
        setOptimistic((old) => {
          const { [key]: _, ...rest } = old;
          return rest;
        });
    });
  };
  const checkedOf = (path: string, id: string, fallback: boolean) => optimistic[`${path}/${id}`] ?? fallback;
  return (
    <div className="stack">
      <div className="cluster">
        <label className="field">
          <span>Chercher</span>
          <input className="input" type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Nom ou plateforme" />
        </label>
        <label className="field">
          <span>Afficher</span>
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="groups">Groupes et canaux</option>
            <option value="direct">Conversations directes</option>
            <option value="all">Tout</option>
          </select>
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      {!shown.length ? (
        <p className="soft">{rows.length ? "Aucune conversation ne correspond." : "Aucune conversation relevée pour l'instant."}</p>
      ) : (
        <ul className="list">
          {shown.map((row) => {
            const name = row.title ?? `${KIND[row.kind]} sans nom`;
            return (
              <li key={row.id} className="row" style={{ alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                <div className="grow">
                  <strong>{name}</strong>
                  <div className="tiny muted">
                    {row.platform} · {KIND[row.kind]} · {row.entries} message{row.entries > 1 ? "s" : ""}
                    {row.lastMessage ? ` · dernier ${row.lastMessage}` : ""} · {row.history}
                    {row.excluded ? " · exclue" : ""}
                    {row.privateMode ? " · privée" : ""}
                  </div>
                </div>
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={checkedOf("/api/messages/fils/exclusion", row.id, !row.excluded)}
                    disabled={busy}
                    aria-label={`Relever ${name}`}
                    onChange={(e) =>
                      set(
                        "/api/messages/fils/exclusion",
                        row.id,
                        !e.target.checked,
                        e.target.checked ? "Conversation réintégrée." : "Conversation exclue : plus rien n'est relevé.",
                      )
                    }
                  />{" "}
                  Relever
                </label>
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={checkedOf("/api/messages/fils/prive", row.id, row.privateMode)}
                    disabled={busy}
                    aria-label={`Mode privé pour ${name}`}
                    onChange={(e) =>
                      set(
                        "/api/messages/fils/prive",
                        row.id,
                        e.target.checked,
                        e.target.checked ? "Mode privé activé." : "Mode privé désactivé.",
                      )
                    }
                  />{" "}
                  Privée
                </label>
                {row.excluded && row.entries > 0 && (
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy}
                    onClick={() => {
                      if (
                        !window.confirm(
                          `Effacer de SYLAS les ${row.entries} messages gardés de « ${name} » ? Rien n'est supprimé dans ${row.platform}.`,
                        )
                      )
                        return;
                      void run(() => api("/api/messages/fils/copie", { body: { id: row.id } }), "Copie locale effacée.");
                    }}
                  >
                    Effacer la copie locale
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
