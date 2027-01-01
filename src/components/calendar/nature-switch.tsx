"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "../dialog";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Changer un bloc de l'agenda de nature (demande d'Alex du 30/12/2026) :
 * « Transformer en tâche » sur un événement, « Transformer en événement » sur
 * une tâche placée. Le bloc ne bouge pas : même créneau, mêmes liens
 * (automations/event-task.ts). Quand un événement ne peut pas devenir une
 * tâche, la raison est écrite à la place du bouton.
 */
export type Nature =
  { kind: "task"; taskId: string } | { kind: "event"; convertible: true } | { kind: "event"; convertible: false; reason: string };

export function NatureSwitch({ eventId, nature, onDone }: { eventId: string; nature: Nature; onDone?: () => void }) {
  const { busy, error, notice, run } = useAction();
  if (nature.kind === "event" && !nature.convertible) {
    return <p className="tiny soft">Ne se transforme pas en tâche. {nature.reason}</p>;
  }
  const toTask = nature.kind === "event";
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div>
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={async () => {
            const ok = await run(
              () =>
                toTask
                  ? api(`/api/calendar/events/${eventId}/tache`, { body: {} })
                  : api(`/api/tasks/${nature.taskId}/evenement`, { body: {} }),
              toTask ? "C'est maintenant une tâche, au même créneau." : "C'est maintenant un événement, au même créneau.",
            );
            if (ok) onDone?.();
          }}
        >
          {toTask ? "Transformer en tâche" : "Transformer en événement"}
        </button>
      </div>
      <p className="tiny soft">
        {toTask
          ? "Même créneau, mêmes notes et mêmes liens ; le bloc gagne sa case à cocher."
          : "Même créneau ; la tâche est archivée et reste reliée à l'événement."}
      </p>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

/**
 * Sur la fiche d'une tâche sans créneau : « Transformer en événement »
 * demande le jour, l'heure et la durée, puis ouvre l'événement créé.
 */
export function TaskToEventForm({ taskId, today, estimateMinutes }: { taskId: string; today: string; estimateMinutes: number | null }) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        let eventId = "";
        const ok = await run(
          async () => {
            const created = await api<{ eventId: string }>(`/api/tasks/${taskId}/evenement`, {
              body: {
                slot: {
                  date: String(data.get("date")),
                  time: String(data.get("time")),
                  durationMinutes: Number(data.get("durationMinutes")),
                },
              },
            });
            eventId = created.eventId;
          },
          "C'est maintenant un événement.",
          { refresh: false },
        );
        if (ok) router.push(`/agenda/evenements/${eventId}`);
      })}
    >
      <p className="tiny soft">
        La tâche devient un événement de l&apos;agenda (il part vers Apple Calendar). Elle est archivée, jamais supprimée, et reste reliée à
        l&apos;événement.
      </p>
      <div className="form-grid">
        <label className="field">
          <span>Jour</span>
          <input className="input" type="date" name="date" defaultValue={today} required />
        </label>
        <label className="field">
          <span>Heure</span>
          <input className="input" type="time" name="time" defaultValue="09:00" required />
        </label>
        <label className="field">
          <span>Durée (minutes)</span>
          <input
            className="input"
            type="number"
            name="durationMinutes"
            min={5}
            max={720}
            step={5}
            defaultValue={estimateMinutes ?? 30}
            required
          />
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Transformer en événement
        </button>
      </div>
    </form>
  );
}

/** Sur la fiche d'une tâche déjà placée : son créneau redevient un événement, qui s'ouvre. */
export function TaskToEventButton({ taskId }: { taskId: string }) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div>
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={async () => {
            let eventId = "";
            const ok = await run(
              async () => {
                eventId = (await api<{ eventId: string }>(`/api/tasks/${taskId}/evenement`, { body: {} })).eventId;
              },
              "C'est maintenant un événement.",
              { refresh: false },
            );
            if (ok) router.push(`/agenda/evenements/${eventId}`);
          }}
        >
          Transformer en événement
        </button>
      </div>
      <p className="tiny soft">Son créneau redevient un événement ordinaire ; la tâche est archivée et reste reliée à l&apos;événement.</p>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

/** Le bouton de la fiche d'une tâche sans créneau : il ouvre la fenêtre qui demande le jour et l'heure. */
export function TaskToEventWindow(props: { taskId: string; today: string; estimateMinutes: number | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn small" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Transformer en événement
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Transformer en événement">
        <TaskToEventForm {...props} />
      </Dialog>
    </>
  );
}
