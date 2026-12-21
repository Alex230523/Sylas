"use client";

import { useState } from "react";
import { Empty } from "../hud";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Semaine d'entraînement proposée (plan unique 44) : chaque ligne se garde ou
 * se retire, change de jour, d'heure, de durée ou de séance. « Vérifier »
 * montre exactement ce qui sera inscrit ; seul « Inscrire dans l'agenda »
 * écrit, et le serveur revérifie les chevauchements.
 */

export type CoachLine = {
  key: string;
  date: string;
  time: string;
  minutes: number;
  section: "salle" | "course";
  sessionId: string;
  reasons: string[];
};
export type CoachChoice = { id: string; name: string };

type Row = CoachLine & { keep: boolean };

export function CoachWeek({
  weekStart,
  days,
  lines,
  routines,
  templates,
  canWrite,
}: {
  weekStart: string;
  /** Les sept jours de la semaine : valeur et libellé. */
  days: { date: string; label: string }[];
  lines: CoachLine[];
  routines: CoachChoice[];
  templates: CoachChoice[];
  /** Un calendrier modifiable existe : sans lui, rien ne s'inscrit. */
  canWrite: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  const [rows, setRows] = useState<Row[]>(() => lines.map((l) => ({ ...l, keep: true })));
  const [review, setReview] = useState(false);
  const update = (key: string, patch: Partial<Row>) => {
    setRows((current) => current.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setReview(false);
  };
  const kept = rows.filter((r) => r.keep);
  const dayLabel = (date: string) => days.find((d) => d.date === date)?.label ?? date;
  const sessionName = (r: Row) => (r.section === "salle" ? routines : templates).find((s) => s.id === r.sessionId)?.name ?? "—";

  return (
    <div className="stack">
      {rows.length === 0 && <Empty>Rien à proposer cette semaine. Les raisons sont à côté.</Empty>}
      <ol className="list coach-week" style={{ gap: 14 }} hidden={rows.length === 0}>
        {rows.map((r) => {
          const label = `${r.section === "salle" ? "Salle" : "Course"}, ${dayLabel(r.date)}`;
          return (
            <li key={r.key} className="stack coach-line" data-kept={r.keep} style={{ gap: 6 }}>
              <label className="toggle">
                <input type="checkbox" checked={r.keep} onChange={(e) => update(r.key, { keep: e.target.checked })} /> <b>{label}</b>
              </label>
              <div className="form-grid">
                <label className="field">
                  <span>Jour</span>
                  <select
                    className="select"
                    value={r.date}
                    disabled={!r.keep}
                    aria-label={`Jour — ${label}`}
                    onChange={(e) => update(r.key, { date: e.target.value })}
                  >
                    {days.map((d) => (
                      <option key={d.date} value={d.date}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Heure</span>
                  <input
                    className="input mono"
                    type="time"
                    value={r.time}
                    disabled={!r.keep}
                    aria-label={`Heure — ${label}`}
                    onChange={(e) => update(r.key, { time: e.target.value })}
                  />
                </label>
                <label className="field">
                  <span>Durée (min)</span>
                  <input
                    className="input mono"
                    type="number"
                    min={10}
                    max={720}
                    value={r.minutes}
                    disabled={!r.keep}
                    aria-label={`Durée — ${label}`}
                    onChange={(e) => update(r.key, { minutes: Number(e.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>{r.section === "salle" ? "Séance type" : "Modèle de sortie"}</span>
                  <select
                    className="select"
                    value={r.sessionId}
                    disabled={!r.keep}
                    aria-label={`Séance — ${label}`}
                    onChange={(e) => update(r.key, { sessionId: e.target.value })}
                  >
                    {(r.section === "salle" ? routines : templates).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <ul className="tiny soft coach-reasons">
                {r.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </li>
          );
        })}
      </ol>

      {review ? (
        <section className="stack coach-review" aria-labelledby="coach-review-title" style={{ gap: 8 }}>
          <h3 id="coach-review-title" className="lbl">
            <span>À inscrire dans l&apos;agenda</span>
          </h3>
          {kept.length === 0 ? (
            <p className="tiny soft">Aucune séance gardée.</p>
          ) : (
            <ul className="list" style={{ gap: 4 }}>
              {[...kept]
                .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
                .map((r) => (
                  <li key={r.key}>
                    {dayLabel(r.date)} à {r.time} — {sessionName(r)} ({r.minutes} min)
                  </li>
                ))}
            </ul>
          )}
          <div className="cluster">
            <button
              type="button"
              className="btn primary"
              disabled={busy || kept.length === 0 || !canWrite}
              onClick={async () => {
                const ok = await run(
                  () =>
                    api("/api/sport/conseils", {
                      body: {
                        weekStart,
                        lines: kept.map((r) => ({
                          section: r.section,
                          routineId: r.section === "salle" ? r.sessionId : null,
                          runTemplateId: r.section === "course" ? r.sessionId : null,
                          date: r.date,
                          time: r.time,
                          durationMinutes: r.minutes,
                        })),
                      },
                    }),
                  `${kept.length} séance${kept.length > 1 ? "s inscrites" : " inscrite"} dans l'agenda.`,
                );
                // Les lignes inscrites quittent la proposition ; la page relue les montre dans « Déjà prévu ».
                if (ok) {
                  setRows((current) => current.filter((r) => !r.keep));
                  setReview(false);
                }
              }}
            >
              Inscrire dans l&apos;agenda
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => setReview(false)}>
              Modifier encore
            </button>
          </div>
        </section>
      ) : (
        rows.length > 0 && (
          <div>
            <button type="button" className="btn primary" disabled={kept.length === 0} onClick={() => setReview(true)}>
              Vérifier avant d&apos;inscrire
            </button>
          </div>
        )
      )}
      <Feedback error={error} notice={notice} />
    </div>
  );
}
