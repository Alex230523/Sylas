"use client";

import { useRouter } from "next/navigation";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Conflit avec Apple Calendar : l'événement a été modifié des deux côtés. Les
 * deux versions côte à côte, ce qui diffère mis en avant ; Alex garde celle
 * d'Apple Calendar ou reprend la sienne. Rien n'est perdu tant qu'il n'a pas choisi.
 */
export type ConflictRow = { label: string; mine: string; theirs: string };

export function ConflictPanel({
  eventId,
  conflictId,
  operation,
  rows,
}: {
  eventId: string;
  conflictId: string;
  operation: "update" | "delete";
  rows: ConflictRow[];
}) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const choose = async (choice: "theirs" | "mine") => {
    const ok = await run(
      () => api(`/api/calendar/events/${eventId}/conflit`, { body: { conflictId, choice } }),
      choice === "theirs"
        ? "Version d'Apple Calendar gardée."
        : operation === "delete"
          ? "Suppression renvoyée."
          : "Ta modification repart vers Apple Calendar.",
    );
    if (ok) {
      if (choice === "mine" && operation === "delete") router.push("/agenda");
      else router.refresh();
    }
  };
  return (
    <div className="stack" style={{ gap: 10 }}>
      <p style={{ margin: 0 }}>
        {operation === "delete"
          ? "Tu as supprimé cet événement dans SYLAS pendant qu'il était modifié dans Apple Calendar. Il a été gardé."
          : "Tu as modifié cet événement dans SYLAS pendant qu'il était modifié dans Apple Calendar. La version d'Apple Calendar est affichée ; la tienne attend ici."}
      </p>
      {operation === "update" && (
        <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Les deux versions de l'événement">
          <table className="table conflict-table">
            <caption className="sr">Les deux versions de l&apos;événement</caption>
            <thead>
              <tr>
                <th scope="col">Champ</th>
                <th scope="col">Apple Calendar (affichée)</th>
                <th scope="col">Ta modification</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const differs = r.mine !== r.theirs;
                return (
                  <tr key={r.label} data-differs={differs || undefined}>
                    <th scope="row">
                      {r.label}
                      {differs && <span className="sr"> (différent)</span>}
                    </th>
                    <td>{r.theirs || "—"}</td>
                    <td>{differs ? <b>{r.mine || "—"}</b> : r.mine || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Feedback error={error} notice={notice} />
      <div className="cluster">
        <button type="button" className="btn" disabled={busy} onClick={() => void choose("theirs")}>
          Garder la version d&apos;Apple Calendar
        </button>
        <button type="button" className="btn primary" disabled={busy} onClick={() => void choose("mine")}>
          {operation === "delete" ? "Supprimer quand même" : "Reprendre ma modification"}
        </button>
      </div>
    </div>
  );
}
