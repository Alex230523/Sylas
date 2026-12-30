"use client";

import { useRouter } from "next/navigation";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Séances (lot 5) : confirmer ou écarter une arrivée à la salle, saisir une
 * séance, corriger une séance (sport, séance de la rotation, ressenti, notes,
 * matériel, durée, distance), la retirer du journal.
 */
export type Option = { id: string; label: string };

const FEELINGS = ["Très dure", "Dure", "Correcte", "Bonne", "Facile"];

const numberOrNull = (value: FormDataEntryValue | null) => {
  const text = String(value ?? "")
    .trim()
    .replace(",", ".");
  return text ? Number(text) : null;
};

/**
 * Confirmer une arrivée à la salle en un geste (30/12/2026) : « Oui, faite » prend la durée estimée d'après les
 * passages reçus, s'il y en a une ; « Corriger la durée » la laisse changer avant.
 */
export function PendingWorkoutActions({
  id,
  label,
  estimateMinutes = null,
}: {
  id: string;
  label: string;
  estimateMinutes?: number | null;
}) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="cluster"
      style={{ alignItems: "center" }}
      onSubmit={submitHandler(async (data) => {
        if (data.get("intent") === "ecarter") {
          await run(() => api(`/api/sport/seances/${id}/ecarter`, { body: {} }));
          return;
        }
        const minutes = numberOrNull(data.get("minutes"));
        await run(() => api(`/api/sport/seances/${id}/confirmer`, { body: { durationMinutes: minutes } }));
      })}
    >
      <button type="submit" name="intent" value="confirmer" className="btn primary" disabled={busy}>
        Oui, faite<span className="sr"> : {label}</span>
      </button>
      <button type="submit" name="intent" value="ecarter" className="btn" disabled={busy}>
        Pas de séance<span className="sr"> : {label}</span>
      </button>
      <details className="pending-fix">
        <summary>
          Corriger la durée<span className="sr"> : {label}</span>
        </summary>
        <label className="field" style={{ maxWidth: 160 }}>
          <span>Durée (min)</span>
          <input
            className="input mono"
            name="minutes"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="facultatif"
            defaultValue={estimateMinutes ?? ""}
          />
        </label>
      </details>
      <Feedback error={error} />
    </form>
  );
}

/** Plusieurs séances à confirmer : toutes d'un coup, chacune avec sa durée estimée quand il y en a une. */
export function ConfirmAllPending({ items }: { items: { id: string; minutes: number | null }[] }) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            for (const item of items) await api(`/api/sport/seances/${item.id}/confirmer`, { body: { durationMinutes: item.minutes } });
          })
        }
      >
        Tout confirmer ({items.length})
      </button>
      <Feedback error={error} />
    </span>
  );
}

export function WorkoutForm({ sports, routines, today, now }: { sports: Option[]; routines: Option[]; today: string; now: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api("/api/sport/seances", {
              body: {
                sport: String(data.get("sport") ?? "other"),
                activityName: String(data.get("activityName") ?? "").trim() || null,
                day: String(data.get("day") ?? today),
                time: String(data.get("time") ?? now),
                durationMinutes: Number(data.get("durationMinutes") ?? 0),
                distanceKm: numberOrNull(data.get("distanceKm")),
                routineId: String(data.get("routineId") ?? "") || null,
                light: data.get("light") === "on",
                feeling: numberOrNull(data.get("feeling")),
                notes: String(data.get("notes") ?? "") || null,
              },
            }),
          "Séance ajoutée au journal.",
        );
        if (ok) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Sport</span>
          <select className="select" name="sport" defaultValue="strength">
            {sports.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Nom (facultatif)</span>
          <input className="input" name="activityName" maxLength={120} placeholder="Sortie du dimanche" />
        </label>
        <label className="field">
          <span>Jour</span>
          <input className="input mono" type="date" name="day" defaultValue={today} max={today} required />
        </label>
        <label className="field">
          <span>Heure</span>
          <input className="input mono" type="time" name="time" defaultValue={now} required />
        </label>
        <label className="field">
          <span>Durée (min)</span>
          <input className="input mono" name="durationMinutes" type="number" min={1} max={1440} required />
        </label>
        <label className="field">
          <span>Distance (km)</span>
          <input className="input mono" name="distanceKm" inputMode="decimal" placeholder="facultatif" />
        </label>
        {routines.length > 0 && (
          <label className="field">
            <span>Séance de la rotation</span>
            <select className="select" name="routineId" defaultValue="">
              <option value="">Aucune</option>
              {routines.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>Ressenti</span>
          <select className="select" name="feeling" defaultValue="">
            <option value="">—</option>
            {FEELINGS.map((f, i) => (
              <option key={f} value={i + 1}>
                {f}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="toggle">
        <input type="checkbox" name="light" /> Version allégée
      </label>
      <label className="field">
        <span>Notes</span>
        <textarea className="input textarea" name="notes" maxLength={4000} />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Ajouter la séance
        </button>
      </div>
    </form>
  );
}

export type EditableWorkout = {
  id: string;
  sport: string;
  routineId: string | null;
  light: boolean;
  feeling: number | null;
  notes: string | null;
  equipmentId: string | null;
  durationMinutes: number | null;
  distanceKm: number | null;
  fromAppleHealth: boolean;
};

export function WorkoutEditor({
  workout,
  sports,
  routines,
  equipment,
}: {
  workout: EditableWorkout;
  sports: Option[];
  routines: Option[];
  equipment: Option[];
}) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        if (data.get("intent") === "retirer") {
          if (!window.confirm("Retirer cette séance du journal ? Ses records et médailles seront recalculés.")) return;
          const ok = await run(() => api(`/api/sport/seances/${workout.id}`, { method: "DELETE" }));
          if (ok) router.push("/sport/seances");
          return;
        }
        await run(
          () =>
            api(`/api/sport/seances/${workout.id}`, {
              method: "PATCH",
              body: {
                sport: String(data.get("sport")),
                routineId: String(data.get("routineId") ?? "") || null,
                light: data.get("light") === "on",
                feeling: numberOrNull(data.get("feeling")),
                notes: String(data.get("notes") ?? ""),
                equipmentId: String(data.get("equipmentId") ?? "") || null,
                ...(workout.fromAppleHealth
                  ? {}
                  : { durationMinutes: numberOrNull(data.get("durationMinutes")), distanceKm: numberOrNull(data.get("distanceKm")) }),
              },
            }),
          "Séance enregistrée.",
        );
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Sport</span>
          <select className="select" name="sport" defaultValue={workout.sport}>
            {sports.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Séance de la rotation</span>
          <select className="select" name="routineId" defaultValue={workout.routineId ?? ""}>
            <option value="">Aucune</option>
            {routines.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Ressenti</span>
          <select className="select" name="feeling" defaultValue={workout.feeling ?? ""}>
            <option value="">—</option>
            {FEELINGS.map((f, i) => (
              <option key={f} value={i + 1}>
                {f}
              </option>
            ))}
          </select>
        </label>
        {equipment.length > 0 && (
          <label className="field">
            <span>Matériel</span>
            <select className="select" name="equipmentId" defaultValue={workout.equipmentId ?? ""}>
              <option value="">Aucun</option>
              {equipment.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {!workout.fromAppleHealth && (
          <>
            <label className="field">
              <span>Durée (min)</span>
              <input
                className="input mono"
                name="durationMinutes"
                type="number"
                min={1}
                max={1440}
                defaultValue={workout.durationMinutes ?? ""}
              />
            </label>
            <label className="field">
              <span>Distance (km)</span>
              <input className="input mono" name="distanceKm" inputMode="decimal" defaultValue={workout.distanceKm ?? ""} />
            </label>
          </>
        )}
      </div>
      <label className="toggle">
        <input type="checkbox" name="light" defaultChecked={workout.light} /> Version allégée
      </label>
      <label className="field">
        <span>Notes</span>
        <textarea className="input textarea" name="notes" maxLength={4000} defaultValue={workout.notes ?? ""} />
      </label>
      {workout.fromAppleHealth && (
        <p className="tiny soft">
          Durée, distance et cardio viennent d&apos;Apple Santé : un nouvel envoi les met à jour, tes corrections restent.
        </p>
      )}
      <Feedback error={error} notice={notice} />
      <div className="cluster">
        <button type="submit" name="intent" value="enregistrer" className="btn primary" disabled={busy}>
          Enregistrer
        </button>
        <button type="submit" name="intent" value="retirer" className="btn danger" disabled={busy}>
          Retirer du journal
        </button>
      </div>
    </form>
  );
}
