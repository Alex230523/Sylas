"use client";

import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import type { CountryOption } from "./trip-forms";

/**
 * Lieux (lot 6) : ajouter un lieu visité à la main (un pin de la carte),
 * corriger un lieu tiré des photos, le retirer.
 */
const text = (value: FormDataEntryValue | null) => String(value ?? "").trim();
const optional = (value: FormDataEntryValue | null) => text(value) || null;

/** « 41.15, -8.61 » → [41.15, -8.61] ; vide → null. */
function coordinates(value: FormDataEntryValue | null): { latitude: number | null; longitude: number | null } {
  const raw = text(value);
  if (!raw) return { latitude: null, longitude: null };
  const [lat, lon] = raw.split(/[,;\s]+/).map(Number);
  return { latitude: lat ?? null, longitude: lon ?? null };
}

const KINDS = [
  ["city", "Ville"],
  ["lodging", "Logement"],
  ["venue", "Salle, stade, musée"],
  ["transport", "Gare, aéroport"],
  ["nature", "Nature"],
  ["other", "Autre"],
  ["country", "Pays"],
  ["region", "Région"],
] as const;

export type PlaceEdit = {
  id: string;
  name: string;
  kind: string;
  city: string | null;
  countryCode: string | null;
  latitude: number | null;
  longitude: number | null;
};

function PlaceFields({ place, countries }: { place?: PlaceEdit; countries: CountryOption[] }) {
  return (
    <div className="form-grid">
      <label className="field">
        <span>Nom du lieu</span>
        <input className="input" name="name" required maxLength={200} defaultValue={place?.name} placeholder="Mont Saint-Michel" />
      </label>
      <label className="field">
        <span>Sorte</span>
        <select className="select" name="kind" defaultValue={place?.kind ?? "city"}>
          {KINDS.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Ville</span>
        <input className="input" name="city" maxLength={160} defaultValue={place?.city ?? ""} />
      </label>
      <label className="field">
        <span>Pays</span>
        <select className="select" name="countryCode" defaultValue={place?.countryCode ?? ""}>
          <option value="">—</option>
          {countries.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Coordonnées (« 48.636, -1.511 »)</span>
        <input
          className="input mono"
          name="coords"
          inputMode="decimal"
          pattern="\s*-?\d+(\.\d+)?\s*[,;\s]\s*-?\d+(\.\d+)?\s*"
          defaultValue={place && place.latitude !== null ? `${place.latitude}, ${place.longitude}` : ""}
        />
      </label>
    </div>
  );
}

export function PlaceForm({ countries, today }: { countries: CountryOption[]; today: string }) {
  const { busy, error, notice, run } = useAction();
  const [round, setRound] = useState(0);
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          name: text(data.get("name")),
          kind: text(data.get("kind")) || "city",
          city: optional(data.get("city")),
          countryCode: optional(data.get("countryCode")),
          ...coordinates(data.get("coords")),
          visitedOn: optional(data.get("visitedOn")),
        };
        if (await run(() => api("/api/voyages/lieux", { body }), "Lieu ajouté.")) {
          form.reset();
          setRound((r) => r + 1);
        }
      })}
    >
      <div key={round} className="stack">
        <PlaceFields countries={countries} />
        <label className="field" style={{ maxWidth: 260 }}>
          <span>Jour de la visite (facultatif)</span>
          <input className="input mono" type="date" name="visitedOn" max={today} />
        </label>
      </div>
      <p className="tiny soft">
        Avec des coordonnées, le lieu devient un pin de la carte ; avec un jour de visite et un pays, il compte dans tes pays.
      </p>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Ajouter le lieu
        </button>
      </div>
    </form>
  );
}

export function PlaceActions({ place, countries }: { place: PlaceEdit; countries: CountryOption[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <details>
      <summary className="btn small">
        Modifier<span className="sr"> « {place.name} »</span>
      </summary>
      <form
        className="stack"
        style={{ marginTop: 8 }}
        onSubmit={submitHandler(async (data) => {
          await run(
            () =>
              api(`/api/voyages/lieux/${place.id}`, {
                method: "PATCH",
                body: {
                  name: text(data.get("name")),
                  kind: text(data.get("kind")) || "city",
                  city: optional(data.get("city")),
                  countryCode: optional(data.get("countryCode")),
                  ...coordinates(data.get("coords")),
                },
              }),
            "Lieu enregistré.",
          );
        })}
      >
        <PlaceFields place={place} countries={countries} />
        <Feedback error={error} notice={notice} />
        <div className="cluster">
          <button type="submit" className="btn small primary" disabled={busy}>
            Enregistrer
          </button>
          <button
            type="button"
            className="btn small danger"
            disabled={busy}
            onClick={() =>
              window.confirm(`Retirer « ${place.name} » de la carte et des itinéraires ?`) &&
              void run(() => api(`/api/voyages/lieux/${place.id}`, { method: "DELETE" }))
            }
          >
            Retirer le lieu
          </button>
        </div>
      </form>
    </details>
  );
}

/** Atlas : une épingle importée sans visite datée — « j'y suis allé » (sans date inventée) ou « pas encore ». */
export function PlacePresenceActions({
  id,
  name,
  presence,
}: {
  id: string;
  name: string;
  presence: "to_confirm" | "confirmed" | "wishlist";
}) {
  const { busy, error, run } = useAction();
  const set = (next: "to_confirm" | "confirmed" | "wishlist") =>
    void run(() => api(`/api/voyages/lieux/${id}`, { method: "PATCH", body: { presence: next } }));
  return (
    <span className="cluster">
      {presence !== "confirmed" && (
        <button type="button" className="btn small" disabled={busy} onClick={() => set("confirmed")}>
          J&apos;y suis allé<span className="sr"> : {name}</span>
        </button>
      )}
      {presence === "to_confirm" && (
        <button type="button" className="btn small" disabled={busy} onClick={() => set("wishlist")}>
          Souhait<span className="sr"> : {name}</span>
        </button>
      )}
      {presence !== "to_confirm" && (
        <button type="button" className="btn small" disabled={busy} onClick={() => set("to_confirm")}>
          Remettre à confirmer<span className="sr"> : {name}</span>
        </button>
      )}
      {error && (
        <span role="alert" className="tiny">
          {error}
        </span>
      )}
    </span>
  );
}
