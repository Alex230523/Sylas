"use client";

import Link from "@/components/link";
import { useState } from "react";
import { formatDay, formatMinutes } from "../format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import type { CarnetTask } from "./carnet";
import type { FlowBand } from "./week-planner";

/**
 * Périodes de flow, au clavier comme à la souris : les périodes de la
 * semaine avec leurs tâches (ajouter depuis le carnet, retirer), puis les
 * réglages des périodes elles-mêmes. Le glisser-déposer dans la grille fait
 * la même chose ; ce panneau est le chemin sans souris (WCAG 2.5.7).
 */
export function FlowWeek({ bands, tasks, today }: { bands: FlowBand[]; tasks: CarnetTask[]; today: string }) {
  const { busy, error, notice, run } = useAction();
  const upcoming = bands.filter((b) => b.date >= today);
  if (!upcoming.length) return <p className="empty tiny">Aucune période de flow à venir cette semaine.</p>;
  return (
    <div className="stack" style={{ gap: 12 }}>
      <Feedback error={error} notice={notice} />
      <ul className="flow-week">
        {upcoming.map((b) => {
          const used = b.tasks.reduce((sum, t) => sum + (t.estimateMinutes ?? 30), 0);
          const length = b.endMinutes - b.startMinutes;
          return (
            <li key={b.key} className="flow-week-item">
              <div className="flow-week-head">
                <strong>
                  {formatDay(b.date)} · {b.startTime}–{b.endTime}
                </strong>
                <span className="soft">{b.label}</span>
                <span className="tiny muted">
                  {formatMinutes(Math.min(used, length))} / {formatMinutes(length)}
                </span>
              </div>
              {b.tasks.length > 0 && (
                <ul className="list" style={{ gap: 4 }}>
                  {b.tasks.map((t) => (
                    <li key={t.id} className="flow-week-task">
                      <Link href={`/taches/${t.id}`} data-done={t.done || undefined}>
                        {t.title}
                      </Link>
                      <button
                        type="button"
                        className="btn small"
                        disabled={busy}
                        onClick={() =>
                          void run(() => api(`/api/calendar/flow/taches/${t.id}`, { method: "DELETE" }), "Tâche sortie de la période.")
                        }
                      >
                        Retirer<span className="sr"> « {t.title} » de la période</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {tasks.length > 0 && (
                <form
                  className="cluster"
                  onSubmit={submitHandler(async (data) => {
                    const taskId = String(data.get("taskId") ?? "");
                    if (!taskId) return;
                    await run(
                      () => api("/api/calendar/flow/taches", { body: { taskId, blockId: b.blockId, date: b.date } }),
                      `Tâche rangée dans « ${b.label} ».`,
                    );
                  })}
                >
                  <label className="field" style={{ flex: "1 1 220px" }}>
                    <span>Ajouter une tâche du carnet</span>
                    <select className="select" name="taskId" defaultValue="" required>
                      <option value="" disabled>
                        Choisir…
                      </option>
                      {tasks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                          {t.estimateMinutes ? ` (~${formatMinutes(t.estimateMinutes)})` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="submit" className="btn" disabled={busy}>
                    Ranger<span className="sr"> dans la période du {formatDay(b.date)}</span>
                  </button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export type FlowBlockView = {
  id: string;
  label: string;
  weekdays: number[];
  startTime: string;
  endTime: string;
  contextId: string | null;
  autoFill: boolean;
};

const WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const LONG_WEEKDAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

function daysLabel(days: number[]): string {
  if (days.length === 7) return "tous les jours";
  if (days.join() === "1,2,3,4,5") return "du lundi au vendredi";
  return days.map((d) => LONG_WEEKDAYS[d - 1]).join(", ");
}

export function FlowSettings({ blocks, contexts }: { blocks: FlowBlockView[]; contexts: { id: string; label: string }[] }) {
  const { busy, error, notice, run } = useAction();
  const [editing, setEditing] = useState<string | null>(null);
  // Ouvert au chargement s'il n'y a encore aucune période, puis laissé tel quel : lié à la liste, il se refermait
  // dès la première période créée, et cachait sa confirmation (« Période créée. »).
  const [newOpen] = useState(blocks.length === 0);
  return (
    <div className="stack" style={{ gap: 12 }}>
      <Feedback error={error} notice={notice} />
      {blocks.length > 0 && (
        <ul className="list" style={{ gap: 8 }}>
          {blocks.map((b) => (
            <li key={b.id} className="flow-block">
              <div className="flow-week-head">
                <strong>{b.label}</strong>
                <span className="soft">
                  {daysLabel(b.weekdays)}, {b.startTime}–{b.endTime}
                </span>
                {b.autoFill && <span className="tiny muted">SYLAS propose des tâches</span>}
              </div>
              <div className="cluster">
                <button
                  type="button"
                  className="btn small"
                  aria-expanded={editing === b.id}
                  onClick={() => setEditing(editing === b.id ? null : b.id)}
                >
                  Modifier<span className="sr"> « {b.label} »</span>
                </button>
                <button
                  type="button"
                  className="btn small danger"
                  disabled={busy}
                  onClick={() => {
                    if (!window.confirm(`Retirer la période « ${b.label} » ? Ses tâches retournent au carnet.`)) return;
                    void run(() => api(`/api/calendar/flow/${b.id}`, { method: "DELETE" }), "Période retirée.");
                  }}
                >
                  Retirer<span className="sr"> « {b.label} »</span>
                </button>
              </div>
              {editing === b.id && <FlowBlockForm block={b} contexts={contexts} onDone={() => setEditing(null)} />}
            </li>
          ))}
        </ul>
      )}
      <details className="flow-new" open={newOpen}>
        <summary>Nouvelle période de flow</summary>
        <FlowBlockForm contexts={contexts} />
      </details>
    </div>
  );
}

function FlowBlockForm({
  block,
  contexts,
  onDone,
}: {
  block?: FlowBlockView;
  contexts: { id: string; label: string }[];
  onDone?: () => void;
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="flow-form"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          label: String(data.get("label") ?? "").trim(),
          weekdays: data.getAll("weekdays").map(Number),
          startTime: String(data.get("startTime") ?? ""),
          endTime: String(data.get("endTime") ?? ""),
          contextId: String(data.get("contextId") ?? "") || null,
          autoFill: data.get("autoFill") === "on",
        };
        const ok = await run(
          () => (block ? api(`/api/calendar/flow/${block.id}`, { method: "PATCH", body }) : api("/api/calendar/flow", { body })),
          block ? "Période enregistrée." : "Période créée.",
        );
        if (ok && !block) form.reset();
        if (ok) onDone?.();
      })}
    >
      <label className="field">
        <span>Nom</span>
        <input className="input" name="label" required maxLength={80} defaultValue={block?.label ?? "Travail profond"} />
      </label>
      <fieldset className="flow-days">
        <legend>Jours</legend>
        {WEEKDAYS.map((d, i) => (
          <label key={d} className="flow-day">
            <input type="checkbox" name="weekdays" value={i + 1} defaultChecked={block ? block.weekdays.includes(i + 1) : i < 5} />
            <span>{d}</span>
          </label>
        ))}
      </fieldset>
      <div className="cluster">
        <label className="field">
          <span>Début</span>
          <input className="input" type="time" name="startTime" required defaultValue={block?.startTime ?? "09:00"} />
        </label>
        <label className="field">
          <span>Fin</span>
          <input className="input" type="time" name="endTime" required defaultValue={block?.endTime ?? "11:00"} />
        </label>
        <label className="field">
          <span>Casquette</span>
          <select className="select" name="contextId" defaultValue={block?.contextId ?? ""}>
            <option value="">Aucune</option>
            {contexts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="toggle">
        <input type="checkbox" name="autoFill" defaultChecked={block?.autoFill ?? true} />
        <span>SYLAS me propose des tâches pour la remplir (je valide dans « À valider »)</span>
      </label>
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {block ? "Enregistrer" : "Créer la période"}
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
