"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { DiagnosticRow } from "@/domains/messages/diagnostic";
import { StatusDot } from "../hud";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

export type DiagnosticView = Omit<DiagnosticRow, "lastSuccess" | "history"> & { lastSuccess: string; history: string; delay: string };

/**
 * « État des plateformes » (Communication V7, étape 09E). Actualiser relit l'état ; Réessayer et Vérifier demandent un
 * nouveau relevé à Slack. Rien n'est effacé, dupliqué ni renvoyé, et le Mac garde la main sur Beeper.
 */
export function MessageDiagnostic({ rows, slackId }: { rows: DiagnosticView[]; slackId: string | null }) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const [checked, setChecked] = useState("");
  const sync = (text: string) => run(() => api(`/api/connectors/${slackId}/sync`, { body: {} }), text);
  return (
    <div className="stack">
      {rows.length === 0 ? (
        <p className="empty">Aucune plateforme relevée pour l&apos;instant.</p>
      ) : (
        <ul className="list" aria-label="État des plateformes" style={{ gap: 14 }}>
          {rows.map((r) => (
            <li key={r.key} className="stack" style={{ gap: 4 }}>
              <h3 style={{ margin: 0, fontSize: "1rem" }}>
                {r.platform}
                {r.account ? ` · ${r.account}` : ""}
              </h3>
              <p style={{ margin: 0 }}>
                <StatusDot status={r.status} label={r.state} />
                {r.reason && <span className="soft"> · {r.reason}</span>}
              </p>
              <dl className="diagnostic-facts tiny">
                <dt>Dernière réussite</dt>
                <dd>{r.lastSuccess}</dd>
                <dt>Retard</dt>
                <dd>{r.delay}</dd>
                <dt>Historique</dt>
                <dd>
                  {r.history} · {r.threads} conversation{r.threads > 1 ? "s" : ""}
                </dd>
                <dt>Lecture</dt>
                <dd>
                  {r.read}
                  {r.pendingReads > 0 && ` · ${r.pendingReads} « lu » en attente du Mac`}
                </dd>
                <dt>Envoi</dt>
                <dd>
                  {r.send}
                  {r.sendsToCheck > 0 && ` · ${r.sendsToCheck} envoi${r.sendsToCheck > 1 ? "s" : ""} à vérifier dans sa conversation`}
                </dd>
              </dl>
              {r.action &&
                (r.action.kind === "sync" && slackId ? (
                  <div>
                    <button
                      type="button"
                      className="btn small"
                      disabled={busy}
                      onClick={() => void sync("Nouveau relevé demandé : une minute environ.")}
                    >
                      {r.action.label}
                      <span className="sr"> {r.platform}</span>
                    </button>
                  </div>
                ) : r.action.kind === "reauthorize" ? (
                  <a href="#slack">{r.action.label}</a>
                ) : (
                  <p style={{ margin: 0 }}>À faire : {r.action.label}.</p>
                ))}
            </li>
          ))}
        </ul>
      )}
      <div className="cluster">
        <button
          type="button"
          className="btn small"
          onClick={() => {
            router.refresh();
            setChecked("État relu.");
          }}
        >
          Actualiser
        </button>
        {slackId && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void sync("Slack va réessayer son jeton : l'état se met à jour dans la minute.")}
          >
            Vérifier les autorisations de Slack
          </button>
        )}
      </div>
      <p className="tiny" role="status">
        {checked}
      </p>
      <p className="tiny muted">
        Beeper se vérifie depuis le Mac : sa relève repasse toutes les deux minutes et SYLAS ne peut pas la déclencher. Un nouveau relevé ne
        change ni tes classements ni tes brouillons, et ne renvoie aucun message.
      </p>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
