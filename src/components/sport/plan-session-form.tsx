"use client";

import Link from "@/components/link";
import { useState } from "react";
import { PLAN_SECTION_IDS, PLAN_SECTIONS, type PlanSection } from "@/domains/sport/running";
import { formatDay } from "../format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Planifier une séance (plan unique 42) : choisir Salle, Course, Trek ou
 * Autres, puis « + » ouvre la bibliothèque de cette section (séances types,
 * modèles de sortie, ou une séance libre et son sport). Le rendez-vous part
 * vers l'agenda avec un titre générique ; le détail reste dans SYLAS.
 */
export type LibraryEntry = { id: string; label: string; detail: string };

type Choice = { kind: "routine" | "run"; id: string; label: string } | { kind: "free"; sport: string; label: string };

export function PlanSessionForm({
  library,
  sports,
  calendars,
  initial,
  today,
}: {
  library: { salle: LibraryEntry[]; course: LibraryEntry[] };
  sports: { id: string; label: string }[];
  calendars: { id: string; label: string; isDefault: boolean }[];
  initial: { section: PlanSection; choice: Choice | null };
  today: string;
}) {
  const { busy, error, notice, run } = useAction();
  const [section, setSection] = useState<PlanSection>(initial.section);
  const [choice, setChoice] = useState<Choice | null>(initial.choice);
  const [open, setOpen] = useState(false);
  const [planned, setPlanned] = useState<{ workoutId: string; eventId: string; date: string }[]>([]);
  const entries = section === "salle" ? library.salle : section === "course" ? library.course : [];
  const freeSports = section === "autres" ? sports.filter((s) => !["strength", "running", "hiking", "calisthenics"].includes(s.id)) : [];
  const pick = (c: Choice) => {
    setChoice(c);
    setOpen(false);
  };

  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        const body = {
          section,
          routineId: choice?.kind === "routine" ? choice.id : null,
          runTemplateId: choice?.kind === "run" ? choice.id : null,
          sport: choice?.kind === "free" ? choice.sport : null,
          date: String(data.get("date")),
          time: String(data.get("time")),
          durationMinutes: Number(data.get("duration")) || null,
          weeks: Number(data.get("weeks")) || 1,
          calendarId: String(data.get("calendarId") ?? "") || null,
        };
        let result: { sessions: { workoutId: string; eventId: string; date: string }[] } | null = null;
        const ok = await run(async () => {
          result = await api("/api/sport/planifier", { body });
        }, "Séance planifiée dans l'agenda.");
        if (ok && result) setPlanned((result as { sessions: { workoutId: string; eventId: string; date: string }[] }).sessions);
      })}
    >
      <fieldset className="stack" style={{ gap: 8 }}>
        <legend>Section</legend>
        <div className="cluster">
          {PLAN_SECTION_IDS.map((s) => (
            <label key={s} className="toggle">
              <input
                type="radio"
                name="section"
                value={s}
                checked={section === s}
                onChange={() => {
                  setSection(s);
                  setChoice(null);
                  setOpen(false);
                }}
              />
              {PLAN_SECTIONS[s]}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="row routine-head">
        <p style={{ margin: 0 }}>
          Séance : <b>{choice ? choice.label : section === "autres" ? "à choisir" : `${PLAN_SECTIONS[section]} libre`}</b>
        </p>
        <button
          type="button"
          className="btn small"
          aria-expanded={open}
          aria-controls="bibliotheque-filtree"
          onClick={() => setOpen(!open)}
        >
          +<span className="sr"> Choisir dans la bibliothèque {PLAN_SECTIONS[section]}</span>
        </button>
      </div>
      {open && (
        <div
          id="bibliotheque-filtree"
          role="region"
          aria-label={`Bibliothèque ${PLAN_SECTIONS[section]}`}
          className="prescription-item stack"
        >
          {entries.length > 0 && (
            <ul className="list" style={{ gap: 6 }}>
              {entries.map((e) => (
                <li key={e.id} className="row routine-head">
                  <span>
                    <b>{e.label}</b> <span className="tiny soft">{e.detail}</span>
                  </span>
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => pick({ kind: section === "salle" ? "routine" : "run", id: e.id, label: e.label })}
                  >
                    Choisir<span className="sr"> {e.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {section === "salle" && entries.length === 0 && (
            <p className="tiny soft">
              Aucune séance type : crée-les dans <Link href="/sport/plan">Plan</Link>.
            </p>
          )}
          {section === "course" && entries.length === 0 && (
            <p className="tiny soft">
              Aucun modèle de sortie : crée-les dans <Link href="/sport/course#sorties">Course</Link>.
            </p>
          )}
          {section === "autres" ? (
            <ul className="list" style={{ gap: 6 }} aria-label="Sports">
              {freeSports.map((s) => (
                <li key={s.id} className="row routine-head">
                  <span>{s.label}</span>
                  <button type="button" className="btn small" onClick={() => pick({ kind: "free", sport: s.id, label: s.label })}>
                    Choisir<span className="sr"> {s.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div>
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  setChoice(null);
                  setOpen(false);
                }}
              >
                Séance libre<span className="sr"> {PLAN_SECTIONS[section]}</span>
              </button>
            </div>
          )}
        </div>
      )}

      <div className="form-grid">
        <label className="field">
          <span>Jour</span>
          <input className="input" type="date" name="date" required defaultValue={today} />
        </label>
        <label className="field">
          <span>Heure</span>
          <input className="input" type="time" name="time" required defaultValue="18:00" />
        </label>
        <label className="field">
          <span>Durée (min)</span>
          <input className="input" name="duration" inputMode="numeric" placeholder={choice?.kind === "run" ? "d'après le modèle" : "60"} />
        </label>
        <label className="field">
          <span>Répéter</span>
          <select className="select" name="weeks" defaultValue="1">
            <option value="1">Une seule fois</option>
            {[2, 3, 4, 6, 8, 12].map((n) => (
              <option key={n} value={n}>
                Chaque semaine, {n} fois
              </option>
            ))}
          </select>
        </label>
        {calendars.length > 1 && (
          <label className="field">
            <span>Calendrier</span>
            <select className="select" name="calendarId" defaultValue={calendars.find((c) => c.isDefault)?.id ?? ""}>
              {calendars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p className="tiny soft" style={{ margin: 0 }}>
        Dans Apple Calendar, le rendez-vous s&apos;appelle seulement «{" "}
        {PLAN_SECTIONS[section] === "Autres" ? "Sport" : PLAN_SECTIONS[section]} » : le détail de la séance reste ici.
      </p>
      <div>
        <button type="submit" className="btn primary" disabled={busy || (section === "autres" && choice?.kind !== "free")}>
          Planifier dans l&apos;agenda
        </button>
      </div>
      <Feedback error={error} notice={notice} />
      {planned.length > 0 && (
        <ul className="list" aria-label="Séances planifiées" style={{ gap: 4 }}>
          {planned.map((p) => (
            <li key={p.workoutId} className="row routine-head">
              <Link href={`/sport/seances/${p.workoutId}`}>Séance du {formatDay(p.date)}</Link>
              <Link href={`/agenda/evenements/${p.eventId}`}>
                Rendez-vous<span className="sr"> du {formatDay(p.date)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
