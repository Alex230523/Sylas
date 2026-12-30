"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/** Demander un conseil à l'IA (30/12/2026) : à la demande seulement, chaque appel est compté dans le budget. */
export function AiAdviceRefresh({ label }: { label: string }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={async () => {
          if (await run(() => api("/api/sport/conseil-ia", { body: {} }))) router.refresh();
        }}
      >
        {busy ? "L'IA écrit…" : label}
      </button>
      <Feedback error={error} />
    </>
  );
}

export function AiAdviceClear() {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost"
        disabled={busy}
        onClick={async () => {
          if (await run(() => api("/api/sport/conseil-ia", { method: "DELETE" }))) router.refresh();
        }}
      >
        Effacer ce conseil
      </button>
      <Feedback error={error} />
    </>
  );
}

export type PlanLineView = {
  key: string;
  /** « ven. 1 janv. », déjà mis en forme à Bruxelles. */
  day: string;
  time: string | null;
  minutes: number;
  title: string;
  why: string;
  applied: boolean;
};

/**
 * « Ta semaine, proposée » : les séances que l'IA suggère d'ajouter, à l'heure que SYLAS a trouvée libre.
 * Alex coche celles qu'il veut ; rien ne s'inscrit sans lui. Une séance sans créneau libre ne se coche pas.
 */
export function AiPlanApply({ lines }: { lines: PlanLineView[] }) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const open = lines.filter((l) => !l.applied && l.time);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(open.map((l) => l.key)));
  const chosen = open.filter((l) => picked.has(l.key));
  return (
    <div className="stack">
      <ul className="list" aria-label="Séances proposées pour la semaine">
        {lines.map((l) => (
          <li key={l.key} className="row" style={{ flexWrap: "wrap", alignItems: "center" }}>
            <label className="toggle" style={{ flex: "1 1 260px", minWidth: 0 }}>
              <input
                type="checkbox"
                checked={l.applied || (picked.has(l.key) && Boolean(l.time))}
                disabled={busy || l.applied || !l.time}
                onChange={(e) =>
                  setPicked((before) => {
                    const next = new Set(before);
                    if (e.target.checked) next.add(l.key);
                    else next.delete(l.key);
                    return next;
                  })
                }
              />{" "}
              <span>
                <b>
                  {l.day} · {l.title}
                </b>
                <span className="tiny muted">
                  {" "}
                  · {l.time ? `${l.time}, ${l.minutes} min` : "pas de créneau libre ce jour-là"}
                  {l.applied ? " · inscrite dans l'agenda" : ""}
                </span>
                <br />
                <span className="tiny">{l.why}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {open.length > 0 && (
        <div className="cluster" style={{ alignItems: "center" }}>
          <button
            type="button"
            className="btn"
            disabled={busy || chosen.length === 0}
            onClick={async () => {
              const ok = await run(
                () => api("/api/sport/conseil-ia/semaine", { body: { keys: chosen.map((l) => l.key) } }),
                chosen.length > 1 ? `${chosen.length} séances inscrites dans l'agenda.` : "Séance inscrite dans l'agenda.",
              );
              if (ok) router.refresh();
            }}
          >
            {chosen.length > 1 ? `Inscrire ces ${chosen.length} séances` : "Inscrire cette séance"}
          </button>
          <span className="tiny soft">
            L&apos;heure vient de ton agenda et de tes habitudes ; tu peux la changer ensuite dans l&apos;Agenda.
          </span>
        </div>
      )}
      <Feedback error={error} notice={notice} />
    </div>
  );
}
