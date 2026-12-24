"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Nuits et air de la chambre (ADR 0060) : Alex désigne les capteurs de sa
 * chambre et active le rapprochement, ou le coupe. Coupé par défaut.
 */
export function SleepEnvironmentForm({
  enabled,
  selected,
  sensors,
}: {
  enabled: boolean;
  selected: string[];
  sensors: { entityId: string; label: string }[];
}) {
  const { busy, error, notice, run } = useAction();
  const save = (next: boolean, entityIds: string[]) =>
    run(
      () => api("/api/medical/sleep-environment", { method: "PUT", body: { enabled: next, entityIds } }),
      next ? "Rapprochement activé." : "Rapprochement coupé.",
    );
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        await save(true, data.getAll("entityIds").map(String));
      })}
    >
      <fieldset className="stack" style={{ gap: 6 }}>
        <legend className="tiny soft">Capteurs de la chambre (ceux dont Maison garde l&apos;historique)</legend>
        {sensors.map((s) => (
          <label key={s.entityId} className="cluster">
            <input type="checkbox" name="entityIds" value={s.entityId} defaultChecked={selected.includes(s.entityId)} />
            <span>{s.label}</span>
          </label>
        ))}
      </fieldset>
      <Feedback error={error} notice={notice} />
      <div className="cluster">
        <button type="submit" className="btn small" disabled={busy}>
          {enabled ? "Enregistrer les capteurs" : "Activer le rapprochement"}
        </button>
        {enabled && (
          <button type="button" className="btn small" disabled={busy} onClick={() => void save(false, selected)}>
            Couper le rapprochement
          </button>
        )}
      </div>
    </form>
  );
}
