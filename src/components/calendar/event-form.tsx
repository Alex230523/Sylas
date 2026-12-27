"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { slotKey } from "@/lib/overlaps";
import { zonedTimeToInstant } from "@/lib/time";
import { hhmm, keepBoth, OverlapPrompt, overlapsFor, type BusySlot } from "./overlap-prompt";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Formulaires de l'agenda : créer un événement, le modifier, ajouter une
 * tâche liée (préparation ou suivi). Toute écriture part ensuite vers Apple
 * Calendar ; c'est l'action d'Alex qui la valide.
 */
type Option = { id: string; label: string };

function value(data: FormData, name: string): string | null {
  const v = String(data.get(name) ?? "").trim();
  return v === "" ? null : v;
}

function spanBody(data: FormData, allDay: boolean) {
  return allDay
    ? { allDay: true, startDate: String(data.get("startDate")), endDate: value(data, "endDate"), startTime: null, endTime: null }
    : {
        allDay: false,
        startDate: String(data.get("startDate")),
        startTime: value(data, "startTime"),
        endDate: value(data, "endDate"),
        endTime: value(data, "endTime"),
      };
}

function SpanFields({
  allDay,
  setAllDay,
  defaults,
  locked,
}: {
  allDay: boolean;
  setAllDay: (v: boolean) => void;
  defaults: { startDate: string; startTime: string; endDate: string; endTime: string };
  locked?: boolean;
}) {
  const id = useId();
  return (
    <>
      <label className="cluster" htmlFor={`${id}-allday`} style={{ minHeight: 44 }}>
        <input id={`${id}-allday`} type="checkbox" checked={allDay} disabled={locked} onChange={(e) => setAllDay(e.target.checked)} />
        Journée entière
      </label>
      <div className="form-grid">
        <label className="field">
          <span>Début</span>
          <input className="input" type="date" name="startDate" defaultValue={defaults.startDate} required disabled={locked} />
        </label>
        {!allDay && (
          <label className="field">
            <span>Heure de début</span>
            <input className="input" type="time" name="startTime" defaultValue={defaults.startTime} required disabled={locked} />
          </label>
        )}
        <label className="field">
          <span>Fin (jour)</span>
          <input className="input" type="date" name="endDate" defaultValue={defaults.endDate} disabled={locked} />
        </label>
        {!allDay && (
          <label className="field">
            <span>Heure de fin</span>
            <input className="input" type="time" name="endTime" defaultValue={defaults.endTime} disabled={locked} />
          </label>
        )}
      </div>
    </>
  );
}

export function EventCreateForm({
  calendars,
  defaultDate,
  defaultStart = "09:00",
  defaultEnd = "10:00",
  defaultEndDate = "",
  onTitleChange,
  onSaved,
  onCancel,
}: {
  calendars: Option[];
  defaultDate: string;
  defaultStart?: string;
  defaultEnd?: string;
  /** Le jour de fin quand le créneau finit à minuit (le lendemain) ; vide : le même jour. */
  defaultEndDate?: string;
  /** Le titre tapé, pour l'en-tête de la fenêtre (« Nouvel événement » tant qu'il est vide). */
  onTitleChange?: (title: string) => void;
  /** Après l'enregistrement (la fenêtre se ferme) ; rien n'est écrit avant. */
  onSaved?: () => void;
  /** « Annuler » devant un chevauchement : fermer la fenêtre (plan unique 15). */
  onCancel?: () => void;
}) {
  const { busy, error, notice, run } = useAction();
  const [allDay, setAllDay] = useState(false);
  // Plan unique 15 : le rendez-vous en attente d'un choix, et ce qu'il chevauche.
  const [pending, setPending] = useState<{ body: Record<string, unknown>; conflicts: BusySlot[]; form: HTMLFormElement } | null>(null);

  const create = async (body: Record<string, unknown>, keep: readonly BusySlot[], form: HTMLFormElement) => {
    const ok = await run(async () => {
      const created = await api<{ event: { id: string; start: string; end: string } }>("/api/calendar/events", { body });
      const e = created.event;
      await keepBoth(slotKey({ kind: "event", id: e.id, start: new Date(e.start), end: new Date(e.end) }), keep);
    }, "Événement ajouté ; il part vers Apple Calendar.");
    if (ok) {
      setPending(null);
      form.reset();
      onTitleChange?.("");
      onSaved?.();
    }
  };

  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          calendarId: value(data, "calendarId"),
          title: String(data.get("title") ?? ""),
          location: value(data, "location"),
          notes: value(data, "notes"),
          ...spanBody(data, allDay),
        };
        // Avant d'écrire : ce créneau chevauche-t-il un rendez-vous ? Une activité flexible (salle, habitude)
        // ne bloque pas ; elle restera signalée discrètement dans l'agenda.
        if (!body.allDay && body.startTime) {
          // Heures murales de Bruxelles, comme le serveur les lira : pas celles de l'appareil.
          const start = zonedTimeToInstant(body.startDate, body.startTime);
          const end = body.endTime
            ? zonedTimeToInstant(body.endDate ?? body.startDate, body.endTime)
            : new Date(start.getTime() + 3_600_000);
          const strict = end > start ? (await overlapsFor(start, end).catch(() => [])).filter((b) => !b.flexible) : [];
          if (strict.length) {
            setPending({ body, conflicts: strict, form });
            return;
          }
        }
        await create(body, [], form);
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Titre</span>
          <input className="input" name="title" required maxLength={500} onChange={(e) => onTitleChange?.(e.target.value.trim())} />
        </label>
        <label className="field">
          <span>Calendrier</span>
          <select className="select" name="calendarId" defaultValue="">
            <option value="">Par défaut</option>
            {calendars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Lieu</span>
          <input className="input" name="location" maxLength={500} />
        </label>
      </div>
      <SpanFields
        allDay={allDay}
        setAllDay={setAllDay}
        defaults={{ startDate: defaultDate, startTime: defaultStart, endDate: defaultEndDate, endTime: defaultEnd }}
      />
      <label className="field">
        <span>Notes</span>
        <textarea className="input textarea" name="notes" maxLength={5000} rows={2} />
      </label>
      <Feedback error={error} notice={notice} />
      {pending ? (
        <OverlapPrompt
          conflicts={pending.conflicts.map((c) => ({ title: c.title, when: `${hhmm(c.start)}–${hhmm(c.end)}` }))}
          busy={busy}
          onKeep={() => void create(pending.body, pending.conflicts, pending.form)}
          onMove={() => {
            setPending(null);
            pending.form.querySelector<HTMLInputElement>('input[name="startTime"]')?.focus();
          }}
          onCancel={() => {
            setPending(null);
            onCancel?.();
          }}
        />
      ) : (
        <div>
          <button type="submit" className="btn primary" disabled={busy}>
            Enregistrer
          </button>
        </div>
      )}
    </form>
  );
}

export function EventEditor({
  event,
  occurrences = [],
  selected = null,
  onDeleted,
}: {
  event: {
    id: string;
    title: string;
    notes: string | null;
    location: string | null;
    allDay: boolean;
    recurring: boolean;
    writable: boolean;
    startDate: string;
    startTime: string;
    endDate: string;
    endTime: string;
  };
  /** Prochaines dates d'une série (début ISO, libellé), pour en supprimer une. */
  occurrences?: { start: string; label: string }[];
  /** La date ouverte depuis l'agenda. */
  selected?: string | null;
  /** Dans la fenêtre de l'agenda : rester sur la semaine plutôt que revenir à /agenda. */
  onDeleted?: () => void;
}) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const [allDay, setAllDay] = useState(event.allDay);
  if (!event.writable) {
    return <p className="empty">Calendrier en lecture seule (abonnement ou calendrier partagé) : modifie cet événement à sa source.</p>;
  }
  return (
    <form
      className="stack"
      onSubmit={submitHandler((data) =>
        run(
          () =>
            api(`/api/calendar/events/${event.id}`, {
              method: "PATCH",
              body: {
                title: String(data.get("title") ?? ""),
                location: value(data, "location"),
                notes: value(data, "notes"),
                ...(event.recurring ? {} : spanBody(data, allDay)),
              },
            }),
          "Modification enregistrée ; elle part vers Apple Calendar.",
        ),
      )}
    >
      <label className="field">
        <span>Titre</span>
        <input className="input" name="title" defaultValue={event.title} required maxLength={500} />
      </label>
      <label className="field">
        <span>Lieu</span>
        <input className="input" name="location" defaultValue={event.location ?? ""} maxLength={500} />
      </label>
      <SpanFields
        allDay={allDay}
        setAllDay={setAllDay}
        locked={event.recurring}
        defaults={{ startDate: event.startDate, startTime: event.startTime, endDate: event.endDate, endTime: event.endTime }}
      />
      {event.recurring && (
        <p className="tiny muted">Événement répété : ses horaires se changent dans Apple Calendar (titre, lieu et notes ici).</p>
      )}
      <label className="field">
        <span>Notes</span>
        <textarea className="input textarea" name="notes" defaultValue={event.notes ?? ""} maxLength={5000} rows={3} />
      </label>
      <Feedback error={error} notice={notice} />
      <div className="cluster">
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer
        </button>
        {!event.recurring && (
          <button
            type="button"
            className="btn danger"
            disabled={busy}
            onClick={async () => {
              if (await run(() => api(`/api/calendar/events/${event.id}`, { method: "DELETE" }))) {
                if (onDeleted) onDeleted();
                else router.push("/agenda");
              }
            }}
          >
            Supprimer
          </button>
        )}
      </div>
      {event.recurring && <SeriesDelete eventId={event.id} occurrences={occurrences} selected={selected} onDeleted={onDeleted} />}
    </form>
  );
}

/**
 * Supprimer dans une série : une date, cette date et les suivantes, ou toute
 * la série. La date vient de l'agenda (le bloc cliqué), ou se choisit ici.
 */
function SeriesDelete({
  eventId,
  occurrences,
  selected,
  onDeleted,
}: {
  eventId: string;
  occurrences: { start: string; label: string }[];
  selected: string | null;
  onDeleted?: () => void;
}) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  // Pas de remontage quand la liste change (une date vient d'être supprimée) : la confirmation resterait
  // le temps d'un éclair. Une date choisie qui n'existe plus laisse place à la première de la liste.
  const [picked, setPicked] = useState(selected ?? occurrences[0]?.start ?? "");
  // Ouverte sur une autre date depuis l'agenda (même page, autre adresse) : cette date est proposée.
  const [asked, setAsked] = useState(selected);
  if (selected !== asked) {
    setAsked(selected);
    setPicked(selected ?? occurrences[0]?.start ?? "");
  }
  const date = occurrences.some((o) => o.start === picked) ? picked : (occurrences[0]?.start ?? "");
  const setDate = setPicked;
  const [scope, setScope] = useState<"this" | "following" | "all">("this");
  const remove = async () => {
    const query =
      scope === "all"
        ? `?occurrence=${encodeURIComponent(date || new Date().toISOString())}&portee=all`
        : `?occurrence=${encodeURIComponent(date)}&portee=${scope}`;
    const ok = await run(
      () => api(`/api/calendar/events/${eventId}${query}`, { method: "DELETE" }),
      scope === "this" ? "Date supprimée de la série (Apple Calendar suit)." : undefined,
    );
    if (ok) {
      if (onDeleted) onDeleted();
      else if (scope === "this") router.refresh();
      else router.push("/agenda");
    }
  };
  return (
    <fieldset className="stack series-delete" style={{ gap: 8 }}>
      <legend>Supprimer</legend>
      {occurrences.length > 0 && (
        <label className="field">
          <span>Date</span>
          <select className="select" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date de la série">
            {occurrences.map((o) => (
              <option key={o.start} value={o.start}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="stack" role="radiogroup" aria-label="Que supprimer" style={{ gap: 4 }}>
        {(
          [
            ["this", "Cette date seulement"],
            ["following", "Cette date et les suivantes"],
            ["all", "Toute la série"],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="cluster" style={{ gap: 6 }}>
            <input type="radio" name="series-scope" value={value} checked={scope === value} onChange={() => setScope(value)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="button" className="btn danger" disabled={busy || (scope !== "all" && !date)} onClick={() => void remove()}>
          {scope === "this"
            ? "Supprimer cette date"
            : scope === "following"
              ? "Supprimer à partir de cette date"
              : "Supprimer toute la série"}
        </button>
      </div>
    </fieldset>
  );
}

/** Nouvelle tâche reliée à l'événement : « Prépare » (avant) ou « Fait suite à » (après). */
export function LinkedTaskForm({ eventId, eventDate, contextId }: { eventId: string; eventDate: string; contextId: string | null }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api("/api/tasks", {
              body: {
                title: String(data.get("title") ?? ""),
                dueOn: value(data, "dueOn"),
                contextId,
                status: "todo",
                link: { itemId: eventId, relation: String(data.get("relation")) },
              },
            }),
          "Tâche ajoutée et reliée à l'événement.",
        );
        if (ok) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Tâche</span>
          <input className="input" name="title" required maxLength={500} placeholder="Imprimer l'ordre du jour" />
        </label>
        <label className="field">
          <span>Lien</span>
          <select className="select" name="relation" defaultValue="prepares">
            <option value="prepares">Prépare l&apos;événement</option>
            <option value="follows_up">Fait suite à l&apos;événement</option>
          </select>
        </label>
        <label className="field">
          <span>Échéance</span>
          <input className="input" type="date" name="dueOn" defaultValue={eventDate} />
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn" disabled={busy}>
          Ajouter la tâche
        </button>
      </div>
    </form>
  );
}
