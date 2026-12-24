"use client";

import { useCallback, useEffect, useState } from "react";
import { DECISION_STATES, type Decision, type DecisionState } from "@/domains/engagements/detect";
import { formatDateTime } from "../format";
import { Tag } from "../hud";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "./engagements.module.css";

/** Infos → Décisions (V7 MSG9, étape 12C) : l'historique daté, le message qui le prouve, et la correction d'Alex. */
export const DECISION_LABELS: Record<DecisionState, string> = {
  proposition: "Proposée",
  confirmee: "Confirmée",
  remplacee: "Remplacée",
  annulee: "Annulée",
};
type View = { decisions: (Omit<Decision, "at"> & { at: string })[]; hidden: boolean; partial: boolean };

export function ThreadDecisions({ threadId, onShow }: { threadId: string; onShow: (entryId: string) => void }) {
  const [view, setView] = useState<View | null>(null);
  const { busy, error, run } = useAction();
  const load = useCallback(async () => setView(await api<View>(`/api/messages/fils/${threadId}/decisions`)), [threadId]);
  useEffect(() => {
    // La fenêtre s'ouvre sur cet onglet : la lecture part une fois, sans rafraîchir la page derrière.
    queueMicrotask(() => void run(load, "", { refresh: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `run` change à chaque rendu.
  }, [load]);
  if (!view) return error ? <Feedback error={error} /> : <p className="muted">Lecture de la conversation…</p>;
  if (view.hidden) return <p className="muted">Mode privé : SYLAS ne tire rien de cette conversation.</p>;
  return (
    <div className="stack">
      {view.decisions.length === 0 ? (
        <p className="muted">Aucune décision repérée sur un an.</p>
      ) : (
        <ol className={styles.list}>
          {view.decisions.map((d) => (
            <li key={d.entryId} className={styles.item}>
              <p className={d.state === "remplacee" || d.state === "annulee" ? styles.ended : undefined}>{d.text}</p>
              <p className={styles.line}>
                <Tag kind="status" tone={d.state === "confirmee" ? "ok" : undefined}>
                  {DECISION_LABELS[d.state]}
                </Tag>
                {d.conflict && (
                  <Tag kind="status" tone="warning">
                    En contredit une autre
                  </Tag>
                )}
                <span className="tiny soft">
                  {d.author ?? "Vous"}, {formatDateTime(d.at)}
                  {d.corrected && " · corrigée par toi"}
                </span>
              </p>
              <div className="cluster">
                <button type="button" className="btn small" onClick={() => onShow(d.entryId)}>
                  Voir le message<span className="sr"> : {d.text}</span>
                </button>
                {d.endedBy && (
                  <button type="button" className="btn small" onClick={() => onShow(d.endedBy!)}>
                    {d.state === "annulee" ? "Voir l'annulation" : "Voir la suite"}
                    <span className="sr"> de : {d.text}</span>
                  </button>
                )}
                <label className={styles.correct}>
                  <span className="sr">État de : {d.text}</span>
                  <select
                    className="select"
                    value={d.state}
                    disabled={busy}
                    onChange={(e) => {
                      const state = e.target.value;
                      void run(
                        async () => {
                          await api("/api/engagements/decision", {
                            body: { entryId: d.entryId, state: state === "relire" ? null : state },
                          });
                          await load();
                        },
                        "",
                        { refresh: false },
                      );
                    }}
                  >
                    {DECISION_STATES.map((s) => (
                      <option key={s} value={s}>
                        {DECISION_LABELS[s]}
                      </option>
                    ))}
                    <option value="aucune">Pas une décision</option>
                    {d.corrected && <option value="relire">Reprendre la lecture de SYLAS</option>}
                  </select>
                </label>
              </div>
            </li>
          ))}
        </ol>
      )}
      <Feedback error={error} />
      <p className="tiny muted">
        Lu par des règles, sans IA. Une question, un sondage ou un emoji ne confirme rien.
        {view.partial && " Conversation très longue : seuls les messages récents sont lus."}
      </p>
    </div>
  );
}
