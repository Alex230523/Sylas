"use client";

import Link from "@/components/link";
import { useMemo, useState } from "react";
import { appointmentDraft, DEFAULT_APPOINTMENT_MINUTES } from "@/domains/calendar/appointment-draft";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

type Option = { id: string; label: string };
type Fields = { title: string; date: string; time: string; durationMinutes: number; contextId: string; allDay: boolean };
type Touched = Partial<Record<keyof Fields, boolean>>;

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];

/**
 * Un rendez-vous depuis la capture d'Aujourd'hui (plan unique 09). La phrase
 * remplit un aperçu — titre, jour, heure, durée, casquette — que l'on corrige
 * avant d'enregistrer ; un champ corrigé à la main n'est plus réécrit par la
 * frappe. Ce qui est ambigu est dit sous l'aperçu.
 */
export function AppointmentCapture({ today, contexts }: { today: string; contexts: Option[] }) {
  const { busy, error, errorCode, notice, run } = useAction();
  const [text, setText] = useState("");
  const [edits, setEdits] = useState<Partial<Fields>>({});
  const [touched, setTouched] = useState<Touched>({});
  const [created, setCreated] = useState<{ id: string; title: string } | null>(null);

  const draft = useMemo(() => (text.trim() ? appointmentDraft(text, { today, contexts }) : null), [text, today, contexts]);
  const fromDraft: Fields = {
    title: draft?.title ?? "",
    date: draft?.date ?? today,
    time: draft?.time ?? "",
    durationMinutes: draft?.durationMinutes ?? DEFAULT_APPOINTMENT_MINUTES,
    contextId: draft?.contextId ?? "",
    allDay: false,
  };
  const value = <K extends keyof Fields>(key: K): Fields[K] => (touched[key] ? (edits[key] as Fields[K]) : fromDraft[key]);
  const set = <K extends keyof Fields>(key: K, v: Fields[K]) => {
    setEdits((e) => ({ ...e, [key]: v }));
    setTouched((t) => ({ ...t, [key]: true }));
  };
  const title = value("title").trim();
  const allDay = value("allDay");
  const time = value("time");
  // Un doute réglé à la main (heure saisie, jour choisi) n'est plus affiché.
  const doubts = (draft?.doubts ?? []).filter(
    (d) => !(d.startsWith("Heure") && (time || allDay)) && !(d.startsWith("Jour") && touched.date),
  );
  const missing = !title ? "Donne un titre au rendez-vous." : !allDay && !time ? "Précise l'heure, ou coche « Journée entière »." : "";

  return (
    <form
      className="capture-appointment stack"
      aria-label="Nouveau rendez-vous"
      onSubmit={submitHandler(async () => {
        // Un second envoi pendant le premier est ignoré par submitHandler (double validation).
        if (missing) return;
        const ok = await run(async () => {
          const { event } = await api<{ event: { id: string } }>("/api/calendar/events", {
            body: {
              title,
              startDate: value("date"),
              startTime: allDay ? null : time,
              allDay,
              durationMinutes: allDay ? null : value("durationMinutes"),
              contextId: value("contextId") || null,
            },
          });
          setCreated({ id: event.id, title });
        }, "Rendez-vous ajouté à l'agenda.");
        if (ok) {
          setText("");
          setEdits({});
          setTouched({});
        }
      })}
    >
      <label className="field">
        <span>Rendez-vous</span>
        <input
          className="input"
          value={text}
          maxLength={500}
          autoComplete="off"
          placeholder="Dentiste jeudi 14h30 ~45min #perso"
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      {text.trim() && (
        <fieldset className="appointment-preview" disabled={busy}>
          <legend className="tiny soft">Aperçu, modifiable avant d&apos;enregistrer</legend>
          <label className="field">
            <span>Titre</span>
            <input className="input" value={value("title")} maxLength={500} onChange={(e) => set("title", e.target.value)} />
          </label>
          <label className="field">
            <span>Jour</span>
            <input
              className="input"
              type="date"
              min="1850-01-01"
              max="2200-12-31"
              value={value("date")}
              onChange={(e) => set("date", e.target.value || today)}
            />
          </label>
          <label className="field">
            <span>Heure</span>
            <input className="input" type="time" value={time} disabled={allDay} onChange={(e) => set("time", e.target.value)} />
          </label>
          <label className="field">
            <span>Durée</span>
            <select
              className="select"
              value={value("durationMinutes")}
              disabled={allDay}
              onChange={(e) => set("durationMinutes", Number(e.target.value))}
            >
              {[...new Set([...DURATIONS, value("durationMinutes")])]
                .sort((a, b) => a - b)
                .map((m) => (
                  <option key={m} value={m}>
                    {m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ""}`}
                  </option>
                ))}
            </select>
          </label>
          <label className="field">
            <span>Casquette</span>
            <select className="select" value={value("contextId")} onChange={(e) => set("contextId", e.target.value)}>
              <option value="">Celle du calendrier</option>
              {contexts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={allDay} onChange={(e) => set("allDay", e.target.checked)} />
            <span>Journée entière</span>
          </label>
        </fieldset>
      )}
      {text.trim() && doubts.length > 0 && (
        <ul className="appointment-doubts tiny" aria-label="À confirmer">
          {doubts.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
      <div className="cluster">
        <button type="submit" className="btn primary" disabled={busy || !text.trim() || Boolean(missing)}>
          {busy ? "Enregistrement…" : "Ajouter à l'agenda"}
        </button>
        {text.trim() && missing && <span className="tiny warn">{missing}</span>}
        {created && (
          <Link className="tiny" href={`/agenda/evenements/${created.id}`}>
            Ouvrir « {created.title} »
          </Link>
        )}
      </div>
      <Feedback error={error} notice={notice} code={errorCode} />
    </form>
  );
}
