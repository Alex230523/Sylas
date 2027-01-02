"use client";

import {
  COMMUTE_MODE_LABELS,
  COMMUTE_MODES,
  PLACE_KIND_LABELS,
  PLACE_KINDS,
  type CommuteMode,
  type PlaceKind,
} from "@/domains/calendar/commute-format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Trajets et lieux (ADR 0085) : ajouter, modifier ou retirer un lieu fréquent ; dire comment un trajet mesuré a
 * été fait, ou le retirer quand il est faux (un détour, un arrêt en route).
 */
export type PlaceValue = { id: string; name: string; kind: PlaceKind; address: string | null };

export function PlaceForm({ place }: { place?: PlaceValue }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      method="post"
      className="form-grid"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          name: String(data.get("name") ?? ""),
          kind: String(data.get("kind") ?? "other"),
          address: String(data.get("address") ?? "").trim() || null,
        };
        const ok = await run(
          () => (place ? api(`/api/agenda/lieux/${place.id}`, { method: "PATCH", body }) : api("/api/agenda/lieux", { body })),
          place ? "Lieu enregistré." : "Lieu ajouté.",
        );
        if (ok && !place) form.reset();
      })}
    >
      <label className="field">
        <span>Nom</span>
        <input
          className="input"
          name="name"
          required
          maxLength={60}
          defaultValue={place?.name ?? ""}
          placeholder="Domicile"
          autoComplete="off"
        />
      </label>
      <label className="field">
        <span>Genre</span>
        <select className="select" name="kind" defaultValue={place?.kind ?? "other"}>
          {PLACE_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {PLACE_KIND_LABELS[kind]}
            </option>
          ))}
        </select>
      </label>
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Adresse (facultative)</span>
        <input
          className="input"
          name="address"
          maxLength={200}
          defaultValue={place?.address ?? ""}
          autoComplete="off"
          aria-describedby={`adresse-aide-${place?.id ?? "nouveau"}`}
        />
      </label>
      <p id={`adresse-aide-${place?.id ?? "nouveau"}`} className="tiny soft" style={{ gridColumn: "1 / -1" }}>
        L&apos;adresse reste dans SYLAS. Elle ne part chez Google que si tu branches les itinéraires et demandes une estimation.
      </p>
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn primary" disabled={busy}>
          {place ? "Enregistrer" : "Ajouter le lieu"}
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}

export function RemovePlace({ id, name }: { id: string; name: string }) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        aria-label={`Retirer le lieu ${name}`}
        onClick={() => void run(() => api(`/api/agenda/lieux/${id}`, { method: "DELETE" }), "Lieu retiré.")}
      >
        Retirer ce lieu
      </button>
      <Feedback error={error} />
    </span>
  );
}

/** Le moyen de transport d'un trajet mesuré : il s'enregistre dès qu'on le choisit. */
export function CommuteModeSelect({ id, mode, label }: { id: string; mode: CommuteMode | null; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <select
        className="select"
        aria-label={`Moyen de transport : ${label}`}
        defaultValue={mode ?? ""}
        disabled={busy}
        onChange={(event) => {
          const value = event.currentTarget.value || null;
          void run(() => api(`/api/agenda/trajets/${id}`, { method: "PATCH", body: { mode: value } }));
        }}
      >
        <option value="">Moyen non précisé</option>
        {COMMUTE_MODES.map((m) => (
          <option key={m} value={m}>
            {COMMUTE_MODE_LABELS[m]}
          </option>
        ))}
      </select>
      <Feedback error={error} />
    </span>
  );
}

export function RemoveCommute({ id, label }: { id: string; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        aria-label={`Retirer le trajet ${label}`}
        onClick={() => void run(() => api(`/api/agenda/trajets/${id}`, { method: "DELETE" }))}
      >
        Retirer
      </button>
      <Feedback error={error} />
    </span>
  );
}
