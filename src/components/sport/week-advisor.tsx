"use client";

import Link from "@/components/link";
import { Empty } from "@/components/hud";
import { formatDayTime } from "@/components/format";
import { ADVICE_KIND_LABELS, ADVICE_SOURCE_LABELS } from "@/domains/sport/advice-labels";
import type { WeekAdvisor } from "@/domains/sport/advisor";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

const ACCEPTED = { move: "Séance déplacée.", add: "Séance inscrite à l'agenda.", cancel: "Séance annulée." } as const;

/**
 * Le conseil de la semaine (31/12/2026, maquette « Un seul conseiller ») : le texte d'ensemble, puis les
 * propositions, d'où qu'elles viennent — règle de SYLAS ou IA —, chacune avec « Accepter » et « Refuser ».
 * Rien ne bouge sans ce clic ; chaque décision va à l'historique.
 */
export function WeekAdvisorBlock({ advisor }: { advisor: WeekAdvisor }) {
  const { busy, error, notice, run } = useAction();
  const decide = (keys: string[], decision: "accepted" | "refused", done: string) =>
    run(() => api("/api/sport/conseils/decision", { body: { keys, decision } }), done);
  const { overview, lines, notes } = advisor;
  return (
    <div className="stack">
      {overview && (
        <div className="stack" style={{ gap: 4 }}>
          <p style={{ margin: 0 }}>
            <b>{overview.headline}</b> {overview.text}
          </p>
          <p className="tiny soft" style={{ margin: 0 }}>
            <span className="tag">IA</span> Écrit par Claude, {formatDayTime(overview.generatedAt)}. Sans conseil de l&apos;IA, seules les
            propositions « Règle » s&apos;affichent.
          </p>
        </div>
      )}
      {lines.length === 0 && notes.length === 0 ? (
        <Empty>
          {advisor.hasSessions
            ? "Rien à changer : pas de séance manquée, pas de séances dures collées, du repos dans la semaine."
            : "Rien de prévu ni de fait ces jours-ci : il n'y a pas encore de quoi conseiller."}
        </Empty>
      ) : (
        <ul className="list" aria-label="Propositions du conseiller">
          {lines.map((l) => (
            <li key={l.key} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
              <div className="stack" style={{ gap: 4, flex: "1 1 280px" }}>
                <p style={{ margin: 0 }}>
                  <span className="tag">{ADVICE_KIND_LABELS[l.kind]}</span> <b>{l.title}</b>
                </p>
                <p className="tiny soft" style={{ margin: 0 }}>
                  {l.why} · {ADVICE_SOURCE_LABELS[l.source]}
                </p>
              </div>
              <span className="cluster">
                <button
                  type="button"
                  className="btn small primary"
                  disabled={busy}
                  aria-label={`Accepter : ${l.title}`}
                  onClick={() => decide([l.key], "accepted", ACCEPTED[l.kind])}
                >
                  Accepter
                </button>
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  aria-label={`Refuser : ${l.title}`}
                  onClick={() => decide([l.key], "refused", "Proposition refusée : elle ne reviendra pas.")}
                >
                  Refuser
                </button>
              </span>
            </li>
          ))}
          {notes.map((n) => (
            <li key={n.title} className="stack" style={{ gap: 4 }}>
              <p style={{ margin: 0 }}>
                <b>{n.title}</b>
              </p>
              {n.why && (
                <p className="tiny soft" style={{ margin: 0 }}>
                  {n.why}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="cluster">
        {lines.length > 1 && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() =>
              decide(
                lines.map((l) => l.key),
                "accepted",
                "Toutes les propositions sont appliquées.",
              )
            }
          >
            Tout accepter
          </button>
        )}
        <Link className="btn small" href="/sport/plan/historique">
          Historique des conseils
        </Link>
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

/** Effacer un conseil de l'historique, ou tout l'historique (après confirmation). */
export function ForgetAdviceButton({ id, label }: { id: string; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        // Le nom lu doit contenir le texte visible (WCAG 2.5.3) : « Tout effacer » se suffit, une ligne précise laquelle.
        aria-label={id === "all" ? undefined : `Effacer : ${label}`}
        onClick={() => {
          if (id === "all" && !window.confirm("Effacer tout l'historique des conseils ?")) return;
          void run(() => api("/api/sport/conseils/historique", { method: "DELETE", body: { id } }));
        }}
      >
        {id === "all" ? "Tout effacer" : "Effacer"}
      </button>
      <Feedback error={error} />
    </>
  );
}
