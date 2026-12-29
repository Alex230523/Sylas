"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatRaceTime, parsePace, parseRaceTime, targetPace } from "@/domains/sport/progress";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Objectif de course relié au reste (29/12/2026) : le créer depuis Sport › Course, choisir de lire les cibles
 * en allure par km ou en temps total, gérer son jour dans l'agenda et ses mails. Chaque geste passe par l'API.
 */

export type TimeDisplay = "pace" | "total";

const decimal = (value: FormDataEntryValue | null) =>
  Number(
    String(value ?? "")
      .trim()
      .replace(",", "."),
  );

/** « Allure par km » ou « Temps total » : le choix vaut partout dans Sport, il est donc enregistré tout de suite. */
export function TimeDisplayChoice({ value, onChange }: { value: TimeDisplay; onChange?: (next: TimeDisplay) => void }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [shown, setShown] = useState(value);
  const choose = async (next: TimeDisplay) => {
    if (next === shown) return;
    setShown(next);
    onChange?.(next);
    const ok = await run(() => api("/api/sport/reglages", { method: "PUT", body: { timeDisplay: next } }));
    if (!ok) {
      setShown(value);
      onChange?.(value);
    } else router.refresh();
  };
  return (
    <>
      <div className="segmented" role="tablist" aria-label="Lire les cibles en">
        <button type="button" role="tab" aria-selected={shown === "pace"} disabled={busy} onClick={() => choose("pace")}>
          Allure par km
        </button>
        <button type="button" role="tab" aria-selected={shown === "total"} disabled={busy} onClick={() => choose("total")}>
          Temps total
        </button>
      </div>
      <Feedback error={error} />
    </>
  );
}

/** Le bouton « + Objectif » de Sport › Course et son formulaire : quatre champs, le reste se relie tout seul. */
export function RaceGoalCreate({ today, display }: { today: string; display: TimeDisplay }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState(display);
  const [distance, setDistance] = useState("");
  const [target, setTarget] = useState("");
  const km = decimal(distance);
  const perKm = mode === "pace" ? parsePace(target) : null;
  const seconds = !target.trim() || !(km > 0) ? null : mode === "pace" ? (perKm ? Math.round(perKm * km) : null) : parseRaceTime(target);
  const unreadable = target.trim() !== "" && km > 0 && seconds === null;

  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        + Objectif
      </button>
    );
  }
  return (
    <form
      className="stack"
      aria-label="Nouvel objectif de course"
      onSubmit={submitHandler(async (data) => {
        if (unreadable) return;
        const body = {
          kind: "race",
          title: String(data.get("title") ?? ""),
          sport: "running",
          raceOn: String(data.get("raceOn") ?? ""),
          distanceKm: km,
          targetSeconds: seconds,
          agenda: data.get("agenda") === "on",
        };
        let created: { id?: string } = {};
        const ok = await run(async () => {
          created = await api<{ id: string }>("/api/sport/objectifs", { body });
        });
        if (ok && created.id) router.push(`/sport/objectifs/${created.id}`);
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Nom de la course</span>
          <input className="input" name="title" required maxLength={120} placeholder="10 km de Bruxelles" autoFocus />
        </label>
        <label className="field">
          <span>Date</span>
          <input className="input mono" type="date" name="raceOn" min={today} required />
        </label>
        <label className="field">
          <span>Distance (km)</span>
          <input
            className="input mono"
            name="distanceKm"
            inputMode="decimal"
            required
            value={distance}
            onChange={(e) => setDistance(e.target.value)}
            placeholder="10"
          />
        </label>
        <div className="field">
          <span id="race-goal-target">Objectif (facultatif)</span>
          <TimeDisplayChoice
            value={mode}
            onChange={(next) => {
              setMode(next);
              setTarget("");
            }}
          />
          <input
            className="input mono"
            aria-labelledby="race-goal-target"
            aria-invalid={unreadable}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder={mode === "pace" ? "5:12" : "52:00"}
          />
          <span className="tiny soft" role="status">
            {unreadable
              ? mode === "pace"
                ? "Écris l'allure comme 5:12 (minutes et secondes par km)."
                : "Écris le temps comme 52:00 ou 1:45:00."
              : seconds && km > 0
                ? mode === "pace"
                  ? `soit ${formatRaceTime(seconds)} sur ${distance.trim()} km`
                  : `soit ${targetPace(km * 1000, seconds)}`
                : mode === "pace"
                  ? "minutes et secondes par km"
                  : "temps total de la course"}
          </span>
        </div>
      </div>
      <label className="toggle">
        <input type="checkbox" name="agenda" defaultChecked /> L&apos;inscrire à l&apos;agenda le jour de la course
      </label>
      <Feedback error={error} />
      <div className="cluster">
        <button className="btn btn-primary" disabled={busy || unreadable}>
          Créer l&apos;objectif
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
          Annuler
        </button>
      </div>
    </form>
  );
}

/** Mettre le jour de la course dans l'agenda, l'en retirer, ou prendre le jour où le rendez-vous a été déplacé. */
export function RaceAgendaButton({ goalId, mode, label }: { goalId: string; mode: "show" | "hide" | "follow"; label: string }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className={mode === "hide" ? "btn btn-ghost" : "btn"}
        disabled={busy}
        onClick={async () => {
          if (await run(() => api(`/api/sport/objectifs/${goalId}/agenda`, { body: { mode } }))) router.refresh();
        }}
      >
        {label}
      </button>
      <Feedback error={error} />
    </>
  );
}

/** Relier un mail proposé à l'objectif, ou détacher un mail déjà relié. */
export function GoalMailButton({
  goalId,
  mailId,
  linkId,
  subject,
}: {
  goalId: string;
  mailId?: string;
  linkId?: string | null;
  subject: string;
}) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const body = mailId ? { mailId } : { linkId };
  return (
    <>
      <button
        type="button"
        className={mailId ? "btn" : "btn btn-ghost"}
        disabled={busy}
        aria-label={`${mailId ? "Relier" : "Détacher"} : ${subject}`}
        onClick={async () => {
          if (await run(() => api(`/api/sport/objectifs/${goalId}/mails`, { body }))) router.refresh();
        }}
      >
        {mailId ? "Relier" : "Détacher"}
      </button>
      <Feedback error={error} />
    </>
  );
}
