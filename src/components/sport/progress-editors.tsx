"use client";

import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Objectifs (lot 5) et matériel : créer un objectif de volume ou une course,
 * l'abandonner ou le retirer ; ajouter un vélo ou des chaussures, suivre un
 * entretien, le marquer fait.
 */
type Option = { id: string; label: string };

const decimal = (value: FormDataEntryValue | null) =>
  Number(
    String(value ?? "")
      .trim()
      .replace(",", "."),
  );

export function GoalForm({ sports, today, yearEnd }: { sports: Option[]; today: string; yearEnd: string }) {
  const { busy, error, notice, run } = useAction();
  const [kind, setKind] = useState<"volume" | "race">("volume");
  // La sorte d'objectif est un état React que `form.reset()` ne touche pas : les champs sont recréés après un ajout.
  const [round, setRound] = useState(0);
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const sport = String(data.get("sport") ?? "") || null;
        const body =
          kind === "volume"
            ? {
                kind,
                title: String(data.get("title") ?? ""),
                sport,
                metric: String(data.get("metric") ?? "sessions"),
                target: decimal(data.get("target")),
                startsOn: String(data.get("startsOn") ?? today),
                endsOn: String(data.get("endsOn") ?? yearEnd),
                hallOfFame: data.get("hallOfFame") === "on",
              }
            : {
                kind,
                title: String(data.get("title") ?? ""),
                sport,
                raceOn: String(data.get("raceOn") ?? ""),
                distanceKm: decimal(data.get("distanceKm")),
                targetMinutes: data.get("targetMinutes") ? Number(data.get("targetMinutes")) : null,
                eventName: String(data.get("eventName") ?? "") || null,
                hallOfFame: data.get("hallOfFame") === "on",
              };
        const ok = await run(() => api("/api/sport/objectifs", { body }), "Objectif ajouté.");
        if (ok) {
          form.reset();
          setKind("volume");
          setRound((r) => r + 1);
        }
      })}
    >
      <div key={round} className="stack">
        <fieldset className="cluster" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="tiny muted">Sorte d&apos;objectif</legend>
          <label className="toggle">
            <input type="radio" name="kind" value="volume" checked={kind === "volume"} onChange={() => setKind("volume")} /> Volume sur une
            période
          </label>
          <label className="toggle">
            <input type="radio" name="kind" value="race" checked={kind === "race"} onChange={() => setKind("race")} /> Course datée
          </label>
        </fieldset>
        <div className="form-grid">
          <label className="field">
            <span>Objectif</span>
            <input
              className="input"
              name="title"
              required
              maxLength={120}
              placeholder={kind === "volume" ? "500 km de course en 2027" : "Semi-marathon de Liège"}
            />
          </label>
          <label className="field">
            <span>Sport</span>
            <select className="select" name="sport" defaultValue={kind === "race" ? "running" : ""}>
              <option value="">Tous les sports</option>
              {sports.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          {kind === "volume" ? (
            <>
              <label className="field">
                <span>Mesure</span>
                <select className="select" name="metric" defaultValue="distance">
                  <option value="sessions">Séances</option>
                  <option value="distance">Kilomètres</option>
                  <option value="duration">Heures</option>
                </select>
              </label>
              <label className="field">
                <span>Cible</span>
                <input className="input mono" name="target" inputMode="decimal" required />
              </label>
              <label className="field">
                <span>Du</span>
                <input className="input mono" type="date" name="startsOn" defaultValue={today} required />
              </label>
              <label className="field">
                <span>Au</span>
                <input className="input mono" type="date" name="endsOn" defaultValue={yearEnd} required />
              </label>
            </>
          ) : (
            <>
              <label className="field">
                <span>Épreuve (facultatif)</span>
                <input className="input" name="eventName" maxLength={120} placeholder="20 km de Bruxelles" />
              </label>
              <label className="field">
                <span>Jour de la course</span>
                <input className="input mono" type="date" name="raceOn" required />
              </label>
              <label className="field">
                <span>Distance (km)</span>
                <input className="input mono" name="distanceKm" inputMode="decimal" required placeholder="21,1" />
              </label>
              <label className="field">
                <span>Temps visé (min, facultatif)</span>
                <input className="input mono" name="targetMinutes" type="number" min={1} max={10080} />
              </label>
            </>
          )}
        </div>
        <label className="toggle">
          <input type="checkbox" name="hallOfFame" />{" "}
          {kind === "race" ? "Inscrire le résultat confirmé au Hall of Fame" : "Inscrire l'objectif atteint au Hall of Fame"}
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Ajouter l&apos;objectif
        </button>
      </div>
    </form>
  );
}

export function GoalActions({
  id,
  title,
  status,
  hideRemove = false,
}: {
  id: string;
  title: string;
  status: "active" | "achieved" | "abandoned";
  /** Sur la fiche de l'objectif, « Retirer » ramène aux progrès (RemoveGoalButton). */
  hideRemove?: boolean;
}) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      {status === "active" && (
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void run(() => api(`/api/sport/objectifs/${id}`, { method: "PATCH", body: { status: "abandoned" } }))}
        >
          Abandonner<span className="sr"> « {title} »</span>
        </button>
      )}
      {status === "abandoned" && (
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void run(() => api(`/api/sport/objectifs/${id}`, { method: "PATCH", body: { status: "active" } }))}
        >
          Reprendre<span className="sr"> « {title} »</span>
        </button>
      )}
      {!hideRemove && (
        <button
          type="button"
          className="btn small danger"
          disabled={busy}
          onClick={() =>
            window.confirm(`Retirer l'objectif « ${title} » ?`) && void run(() => api(`/api/sport/objectifs/${id}`, { method: "DELETE" }))
          }
        >
          Retirer<span className="sr"> « {title} »</span>
        </button>
      )}
      <Feedback error={error} />
    </span>
  );
}

// ── Matériel ──────────────────────────────────────────────────────────

export type EquipmentRow = {
  id: string;
  kind: "bike" | "shoes";
  name: string;
  initialKm: number;
  isDefault: boolean;
  stravaGearId: string | null;
};

function EquipmentFields({ equipment, stravaGear }: { equipment?: EquipmentRow; stravaGear: Option[] }) {
  return (
    <div className="form-grid">
      <label className="field">
        <span>Sorte</span>
        <select className="select" name="kind" defaultValue={equipment?.kind ?? "bike"}>
          <option value="bike">Vélo</option>
          <option value="shoes">Chaussures</option>
        </select>
      </label>
      <label className="field">
        <span>Nom</span>
        <input className="input" name="name" required maxLength={80} defaultValue={equipment?.name ?? ""} placeholder="Vélo de route" />
      </label>
      <label className="field">
        <span>Kilomètres déjà faits</span>
        <input className="input mono" name="initialKm" inputMode="decimal" defaultValue={equipment?.initialKm ?? 0} />
      </label>
      {stravaGear.length > 0 && (
        <label className="field">
          <span>Matériel Strava (compteur affiché)</span>
          <select className="select" name="stravaGearId" defaultValue={equipment?.stravaGearId ?? ""}>
            <option value="">Aucun</option>
            {stravaGear.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="toggle">
        <input type="checkbox" name="isDefault" defaultChecked={equipment?.isDefault ?? true} /> Par défaut pour les nouvelles séances
      </label>
    </div>
  );
}

const equipmentBody = (data: FormData) => ({
  kind: String(data.get("kind") ?? "bike"),
  name: String(data.get("name") ?? ""),
  initialKm: decimal(data.get("initialKm") || "0"),
  isDefault: data.get("isDefault") === "on",
  stravaGearId: String(data.get("stravaGearId") ?? "") || null,
});

export function EquipmentForm({ stravaGear }: { stravaGear: Option[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(() => api("/api/sport/materiel", { body: equipmentBody(data) }), "Matériel ajouté.");
        if (ok) form.reset();
      })}
    >
      <EquipmentFields stravaGear={stravaGear} />
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Ajouter le matériel
        </button>
      </div>
    </form>
  );
}

export function EquipmentActions({ equipment, stravaGear }: { equipment: EquipmentRow; stravaGear: Option[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <details>
      <summary className="tiny">Modifier {equipment.name}</summary>
      <form
        className="stack"
        style={{ marginTop: 8 }}
        onSubmit={submitHandler(async (data) => {
          if (data.get("intent") === "retirer") {
            if (!window.confirm(`Retirer « ${equipment.name} » ? Ses séances restent, ses rappels d'entretien s'arrêtent.`)) return;
            await run(() => api(`/api/sport/materiel/${equipment.id}`, { method: "DELETE" }));
            return;
          }
          await run(() => api(`/api/sport/materiel/${equipment.id}`, { method: "PUT", body: equipmentBody(data) }), "Matériel enregistré.");
        })}
      >
        <EquipmentFields equipment={equipment} stravaGear={stravaGear} />
        <Feedback error={error} notice={notice} />
        <div className="cluster">
          <button type="submit" name="intent" value="enregistrer" className="btn small primary" disabled={busy}>
            Enregistrer
          </button>
          <button type="submit" name="intent" value="retirer" className="btn small danger" disabled={busy}>
            Retirer ce matériel
          </button>
        </div>
      </form>
    </details>
  );
}

export function MaintenanceForm({ equipmentId, equipmentName, today }: { equipmentId: string; equipmentName: string; today: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <details>
      <summary className="tiny">Suivre un entretien de {equipmentName}</summary>
      <form
        className="stack"
        style={{ marginTop: 8 }}
        onSubmit={submitHandler(async (data, form) => {
          const lastKm = String(data.get("lastDoneKm") ?? "").trim();
          const ok = await run(
            () =>
              api("/api/sport/entretiens", {
                body: {
                  equipmentId,
                  label: String(data.get("label") ?? ""),
                  intervalKm: Number(data.get("intervalKm") ?? 0),
                  lastDoneOn: String(data.get("lastDoneOn") ?? "") || null,
                  lastDoneKm: lastKm ? decimal(lastKm) : null,
                },
              }),
            "Entretien suivi.",
          );
          if (ok) form.reset();
        })}
      >
        <div className="form-grid">
          <label className="field">
            <span>Entretien</span>
            <input className="input" name="label" required maxLength={80} placeholder="Chaîne" />
          </label>
          <label className="field">
            <span>Tous les (km)</span>
            <input className="input mono" name="intervalKm" type="number" min={50} max={100000} required placeholder="2500" />
          </label>
          <label className="field">
            <span>Dernière fois</span>
            <input className="input mono" type="date" name="lastDoneOn" defaultValue={today} max={today} />
          </label>
          <label className="field">
            <span>Compteur ce jour-là (km)</span>
            <input className="input mono" name="lastDoneKm" inputMode="decimal" placeholder="compteur actuel" />
          </label>
        </div>
        <Feedback error={error} notice={notice} />
        <div>
          <button type="submit" className="btn primary small" disabled={busy}>
            Suivre cet entretien
          </button>
        </div>
      </form>
    </details>
  );
}

export function MaintenanceActions({ id, label }: { id: string; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small primary"
        disabled={busy}
        onClick={() => void run(() => api(`/api/sport/entretiens/${id}/fait`, { body: {} }))}
      >
        C&apos;est fait<span className="sr"> : {label}</span>
      </button>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          window.confirm(`Ne plus suivre « ${label} » ?`) && void run(() => api(`/api/sport/entretiens/${id}`, { method: "DELETE" }))
        }
      >
        Ne plus suivre<span className="sr"> : {label}</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}
