"use client";

import { useState } from "react";
import { isLimbKind, MANUAL_KINDS, MEASURES, SEGMENT_LABELS, SEGMENTS, type ManualKind } from "@/domains/health/catalog";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

const number = (data: FormData, key: string) => {
  const text = String(data.get(key) ?? "")
    .trim()
    .replace(",", ".");
  return text && Number.isFinite(Number(text)) ? Number(text) : undefined;
};

/**
 * Saisir une mesure à la main (ADR 0058) : pour un appareil qui n'envoie rien
 * (tensiomètre simple, mètre ruban). L'unité est celle affichée ; le serveur
 * refuse une valeur hors des bornes techniques.
 */
export function ObservationForm({ today, now }: { today: string; now: string }) {
  const { busy, error, notice, run } = useAction();
  const [kind, setKind] = useState<ManualKind>("weight");
  const unit = MEASURES[kind].unit;
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api("/api/medical/observations", {
              body: {
                kind,
                day: String(data.get("day") ?? ""),
                time: String(data.get("time") ?? ""),
                value: number(data, "value"),
                systolic: number(data, "systolic"),
                diastolic: number(data, "diastolic"),
                // Le membre ne vaut que pour une mesure qui existe par membre.
                segment: isLimbKind(kind) ? String(data.get("segment") ?? "") : "",
              },
            }),
          "Mesure enregistrée.",
        );
        if (ok) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Mesure</span>
          <select className="select" name="kind" value={kind} onChange={(e) => setKind(e.target.value as ManualKind)}>
            {MANUAL_KINDS.map((k) => (
              <option key={k} value={k}>
                {MEASURES[k].label}
              </option>
            ))}
          </select>
        </label>
        {kind === "blood_pressure" ? (
          <>
            <label className="field">
              <span>Systolique ({unit})</span>
              <input className="input mono" name="systolic" inputMode="numeric" required maxLength={3} />
            </label>
            <label className="field">
              <span>Diastolique ({unit})</span>
              <input className="input mono" name="diastolic" inputMode="numeric" required maxLength={3} />
            </label>
          </>
        ) : (
          <label className="field">
            <span>Valeur ({unit})</span>
            <input className="input mono" name="value" inputMode="decimal" required maxLength={8} />
          </label>
        )}
        {isLimbKind(kind) && (
          <label className="field">
            <span>Partie du corps</span>
            <select className="select" name="segment" defaultValue="">
              {SEGMENTS.map((segment) => (
                <option key={segment} value={segment}>
                  {SEGMENT_LABELS[segment]}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>Jour</span>
          <input className="input" type="date" name="day" required defaultValue={today} max={today} />
        </label>
        <label className="field">
          <span>Heure</span>
          <input className="input" type="time" name="time" required defaultValue={now} />
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy}>
          Enregistrer la mesure
        </button>
      </div>
    </form>
  );
}
