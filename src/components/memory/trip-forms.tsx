"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Voyages (lot 6) : créer et modifier un voyage, son itinéraire, sa
 * checklist, ses dépenses reliées, ses photos et son carnet.
 */
export type CountryOption = { code: string; name: string };
export type PlaceOption = { id: string; label: string };

const text = (value: FormDataEntryValue | null) => String(value ?? "").trim();
const optional = (value: FormDataEntryValue | null) => text(value) || null;
const amount = (value: FormDataEntryValue | null) => {
  const raw = text(value).replace(/\s/g, "").replace(",", ".");
  return raw ? Number(raw) : null;
};

export function TripForm({ today }: { today: string }) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        let id = "";
        const ok = await run(async () => {
          const created = await api<{ id: string }>("/api/voyages", {
            body: {
              title: text(data.get("title")),
              destination: optional(data.get("destination")),
              startsOn: optional(data.get("startsOn")),
              endsOn: optional(data.get("endsOn")),
              budget: amount(data.get("budget")),
              checklist: data.get("checklist") === "on",
              trek: data.get("trek") === "on",
            },
          });
          id = created.id;
        }, "Voyage créé.");
        if (ok && id) router.push(`/voyages/${id}`);
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Nom du voyage</span>
          <input className="input" name="title" required maxLength={200} placeholder="Lisbonne au printemps" />
        </label>
        <label className="field">
          <span>Destination (facultatif)</span>
          <input className="input" name="destination" maxLength={200} placeholder="Lisbonne, Portugal" />
        </label>
        <label className="field">
          <span>Premier jour</span>
          <input className="input mono" type="date" name="startsOn" min="2000-01-01" />
        </label>
        <label className="field">
          <span>Dernier jour</span>
          <input className="input mono" type="date" name="endsOn" min="2000-01-01" />
        </label>
        <label className="field">
          <span>Budget en euros (facultatif)</span>
          <input className="input mono" name="budget" inputMode="decimal" placeholder="1 200" />
        </label>
      </div>
      <label className="toggle">
        <input type="checkbox" name="checklist" defaultChecked /> Ajouter la checklist type (papiers, logement, assurance, sac…) à un voyage
        daté
      </label>
      <label className="toggle">
        <input type="checkbox" name="trek" /> C&apos;est un trek : la checklist reçoit aussi une liste de sac, et Sport › Treks montre sa
        préparation
      </label>
      <p className="tiny soft">Sans dates, le voyage reste une idée. Aujourd&apos;hui : {today}.</p>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Créer le voyage
        </button>
      </div>
    </form>
  );
}

export type TripEdit = {
  id: string;
  title: string;
  destination: string | null;
  startsOn: string | null;
  endsOn: string | null;
  budgetCents: number | null;
  /** Monnaie du budget ; le taux (euros pour une unité) et son jour ne valent que hors euros. */
  currency: string;
  fxRate: number | null;
  fxOn: string | null;
  trek: boolean;
};

export function TripEditForm({ trip, today }: { trip: TripEdit; today: string }) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const [currency, setCurrency] = useState(trip.currency);
  const foreign = currency.trim().toUpperCase() !== "EUR" && currency.trim() !== "";
  return (
    <div className="stack">
      <form
        className="stack"
        onSubmit={submitHandler(async (data) => {
          await run(
            () =>
              api(`/api/voyages/${trip.id}`, {
                method: "PATCH",
                body: {
                  title: text(data.get("title")),
                  destination: optional(data.get("destination")),
                  startsOn: optional(data.get("startsOn")),
                  endsOn: optional(data.get("endsOn")),
                  budget: amount(data.get("budget")),
                  currency: text(data.get("currency")).toUpperCase() || "EUR",
                  trek: data.get("trek") === "on",
                  // Un budget en euros n'a pas de taux ; hors euros, une case vide efface le taux.
                  ...(foreign ? { rate: amount(data.get("rate")), rateOn: optional(data.get("rateOn")) } : {}),
                },
              }),
            "Voyage enregistré.",
          );
        })}
      >
        <div className="form-grid">
          <label className="field">
            <span>Nom du voyage</span>
            <input className="input" name="title" required maxLength={200} defaultValue={trip.title} />
          </label>
          <label className="field">
            <span>Destination</span>
            <input className="input" name="destination" maxLength={200} defaultValue={trip.destination ?? ""} />
          </label>
          <label className="field">
            <span>Premier jour</span>
            <input className="input mono" type="date" name="startsOn" defaultValue={trip.startsOn ?? ""} />
          </label>
          <label className="field">
            <span>Dernier jour</span>
            <input className="input mono" type="date" name="endsOn" defaultValue={trip.endsOn ?? ""} />
          </label>
          <label className="field">
            <span>Budget</span>
            <input
              className="input mono"
              name="budget"
              inputMode="decimal"
              defaultValue={trip.budgetCents === null ? "" : String(trip.budgetCents / 100).replace(".", ",")}
            />
          </label>
          <label className="field">
            <span>Monnaie du budget</span>
            <input
              className="input mono"
              name="currency"
              required
              maxLength={3}
              pattern="[A-Za-z]{3}"
              autoCapitalize="characters"
              placeholder="EUR"
              title="Code à trois lettres : EUR, MAD, USD…"
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
              style={{ textTransform: "uppercase" }}
            />
          </label>
          {foreign && (
            <>
              <label className="field">
                <span>Taux : 1 {currency.trim().toUpperCase()} vaut combien d&apos;euros ?</span>
                <input
                  className="input mono"
                  name="rate"
                  inputMode="decimal"
                  pattern="\s*\d+([.,]\d+)?\s*"
                  defaultValue={
                    trip.fxRate === null || trip.currency !== currency.trim().toUpperCase() ? "" : String(trip.fxRate).replace(".", ",")
                  }
                />
              </label>
              <label className="field">
                <span>Jour de ce taux</span>
                <input className="input mono" type="date" name="rateOn" max={today} defaultValue={trip.fxOn ?? ""} />
              </label>
            </>
          )}
        </div>
        {foreign && (
          <p className="tiny soft">
            Les dépenses reliées viennent de ton compte : elles sont en euros. Le taux sert à comparer le budget avec elles ; SYLAS ne va
            chercher aucun taux ailleurs. Sans jour, c&apos;est celui d&apos;aujourd&apos;hui.
          </p>
        )}
        <label className="toggle">
          <input type="checkbox" name="trek" defaultChecked={trip.trek} /> C&apos;est un trek (liste de sac dans la checklist, préparation
          visible dans Sport › Treks)
        </label>
        <p className="tiny soft">Changer les dates relit les photos du voyage dans Immich.</p>
        <Feedback error={error} notice={notice} />
        <div className="cluster">
          <button type="submit" className="btn primary" disabled={busy}>
            Enregistrer
          </button>
          <button
            type="button"
            className="btn danger"
            disabled={busy}
            onClick={async () => {
              if (!window.confirm(`Retirer le voyage « ${trip.title} » ? Ses billets, lieux et dépenses restent.`)) return;
              if (await run(() => api(`/api/voyages/${trip.id}`, { method: "DELETE" }))) router.push("/voyages");
            }}
          >
            Retirer le voyage
          </button>
        </div>
      </form>
    </div>
  );
}

// ── Itinéraire ─────────────────────────────────────────────────────────

export function StopForm({ tripId, places, countries }: { tripId: string; places: PlaceOption[]; countries: CountryOption[] }) {
  const { busy, error, notice, run } = useAction();
  const [mode, setMode] = useState<"known" | "new">(places.length ? "known" : "new");
  const [round, setRound] = useState(0);
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const coords = text(data.get("coords"));
        const [lat, lon] = coords ? coords.split(/[,;\s]+/).map((v) => Number(v)) : [];
        const body = {
          ...(mode === "known"
            ? { placeId: text(data.get("placeId")) }
            : {
                place: {
                  name: text(data.get("name")),
                  kind: text(data.get("kind")) || "city",
                  city: optional(data.get("city")),
                  countryCode: optional(data.get("countryCode")),
                  latitude: coords ? lat : null,
                  longitude: coords ? lon : null,
                },
              }),
          arriveOn: optional(data.get("arriveOn")),
          leaveOn: optional(data.get("leaveOn")),
          notes: optional(data.get("notes")),
        };
        if (await run(() => api(`/api/voyages/${tripId}/etapes`, { body }), "Étape ajoutée.")) {
          form.reset();
          setRound((r) => r + 1);
        }
      })}
    >
      <fieldset className="cluster" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="tiny muted">Lieu de l&apos;étape</legend>
        <label className="toggle">
          <input type="radio" name="mode" checked={mode === "known"} disabled={!places.length} onChange={() => setMode("known")} /> Un lieu
          connu
        </label>
        <label className="toggle">
          <input type="radio" name="mode" checked={mode === "new"} onChange={() => setMode("new")} /> Un nouveau lieu
        </label>
      </fieldset>
      <div key={`${mode}-${round}`} className="form-grid">
        {mode === "known" ? (
          <label className="field">
            <span>Lieu</span>
            <select className="select" name="placeId" required>
              {places.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <label className="field">
              <span>Nom du lieu</span>
              <input className="input" name="name" required maxLength={200} placeholder="Porto" />
            </label>
            <label className="field">
              <span>Sorte</span>
              <select className="select" name="kind" defaultValue="city">
                <option value="city">Ville</option>
                <option value="lodging">Logement</option>
                <option value="venue">Salle, stade, musée</option>
                <option value="transport">Gare, aéroport</option>
                <option value="nature">Nature</option>
                <option value="other">Autre</option>
              </select>
            </label>
            <label className="field">
              <span>Ville</span>
              <input className="input" name="city" maxLength={160} />
            </label>
            <label className="field">
              <span>Pays</span>
              <select className="select" name="countryCode" defaultValue="">
                <option value="">—</option>
                {countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Coordonnées (facultatif : « 41.15, -8.61 »)</span>
              <input className="input mono" name="coords" inputMode="decimal" pattern="\s*-?\d+(\.\d+)?\s*[,;\s]\s*-?\d+(\.\d+)?\s*" />
            </label>
          </>
        )}
        <label className="field">
          <span>Arrivée</span>
          <input className="input mono" type="date" name="arriveOn" />
        </label>
        <label className="field">
          <span>Départ</span>
          <input className="input mono" type="date" name="leaveOn" />
        </label>
        <label className="field">
          <span>Note (facultatif)</span>
          <input className="input" name="notes" maxLength={2000} />
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn" disabled={busy}>
          Ajouter l&apos;étape
        </button>
      </div>
    </form>
  );
}

export function StopActions({
  tripId,
  stopId,
  label,
  first,
  last,
}: {
  tripId: string;
  stopId: string;
  label: string;
  first: boolean;
  last: boolean;
}) {
  const { busy, error, run } = useAction();
  const move = (direction: "up" | "down") =>
    run(() => api(`/api/voyages/${tripId}/etapes/${stopId}`, { method: "PATCH", body: { move: direction } }));
  return (
    <span className="cluster">
      <button type="button" className="btn small" disabled={busy || first} onClick={() => void move("up")}>
        ↑<span className="sr"> Monter « {label} »</span>
      </button>
      <button type="button" className="btn small" disabled={busy || last} onClick={() => void move("down")}>
        ↓<span className="sr"> Descendre « {label} »</span>
      </button>
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() =>
          window.confirm(`Retirer l'étape « ${label} » de l'itinéraire ?`) &&
          void run(() => api(`/api/voyages/${tripId}/etapes/${stopId}`, { method: "DELETE" }))
        }
      >
        Retirer<span className="sr"> « {label} »</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}

// ── Checklist, dépenses, photos ────────────────────────────────────────

export function ChecklistButton({ tripId }: { tripId: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div>
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void run(() => api(`/api/voyages/${tripId}/checklist`, { method: "POST" }), "Checklist ajoutée.")}
        >
          Ajouter la checklist type
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

export function TransactionLinkButton({
  tripId,
  transactionId,
  label,
  linked,
}: {
  tripId: string;
  transactionId: string;
  label: string;
  linked: boolean;
}) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          void run(() =>
            linked
              ? api(`/api/voyages/${tripId}/depenses/${transactionId}`, { method: "DELETE" })
              : api(`/api/voyages/${tripId}/depenses`, { body: { transactionId } }),
          )
        }
      >
        {linked ? "Délier" : "Relier"}
        <span className="sr"> « {label} »</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}

export function RereadPhotosButton({ tripId }: { tripId: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div>
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const result = await api<{ connected: boolean }>(`/api/voyages/${tripId}/photos`, { method: "POST" });
              if (!result.connected) throw new Error("Immich n'est pas branché : Réglages › Photos.");
            }, "Les photos seront relues dans la minute.")
          }
        >
          Relire les photos
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

export function CoverButton({ tripId, assetId, label }: { tripId: string; assetId: string; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/voyages/${tripId}/couverture`, { method: "PUT", body: { assetId } }))}
      >
        Couverture<span className="sr"> : {label}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}

// ── Carnet ─────────────────────────────────────────────────────────────

export function JournalEditor({
  tripId,
  text: initial,
  source,
}: {
  tripId: string;
  text: string | null;
  source: "claude" | "alex" | null;
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        await run(
          () => api(`/api/voyages/${tripId}/carnet`, { method: "PUT", body: { text: text(data.get("journal")) || null } }),
          "Carnet enregistré.",
        );
      })}
    >
      {source === "claude" && <p className="tiny warn">Brouillon écrit par Claude à partir des faits du voyage : réécris-le à ta façon.</p>}
      <label className="field">
        <span>Carnet de voyage</span>
        <textarea className="input" name="journal" rows={12} maxLength={20000} defaultValue={initial ?? ""} />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer le carnet
        </button>
      </div>
    </form>
  );
}

export type EdgeSide = { count: number; day: string; dayLabel: string };

/**
 * Photos prises la veille du départ ou le lendemain du retour, dans une
 * ville du voyage : SYLAS ne les range pas d'office, il propose d'élargir
 * les dates (les photos sont relues dans la foulée).
 */
export function EdgePhotosNotice({
  tripId,
  startsOn,
  endsOn,
  before,
  after,
}: {
  tripId: string;
  startsOn: string;
  endsOn: string;
  before: EdgeSide | null;
  after: EdgeSide | null;
}) {
  const { busy, error, notice, run } = useAction();
  const widen = (dates: { startsOn: string; endsOn: string }) =>
    void run(async () => {
      await api(`/api/voyages/${tripId}`, { method: "PATCH", body: dates });
      await api(`/api/voyages/${tripId}/photos`, { method: "POST" });
    }, "Dates élargies : les photos seront relues dans la minute.");
  const plural = (n: number) => (n > 1 ? `${n} photos` : "1 photo");
  // Plus rien au bord des dates (souvent juste après l'élargissement) : seule la
  // confirmation reste, le composant restant monté pour la garder.
  if (!before && !after) return <Feedback error={error} notice={notice} />;
  return (
    <div className="alert stack" role="note" style={{ gap: 8 }}>
      {before && (
        <p style={{ margin: 0 }}>
          {plural(before.count)} de la veille du départ ({before.dayLabel}) {before.count > 1 ? "ont été prises" : "a été prise"} dans une
          ville du voyage.
        </p>
      )}
      {after && (
        <p style={{ margin: 0 }}>
          {plural(after.count)} du lendemain du retour ({after.dayLabel}) {after.count > 1 ? "ont été prises" : "a été prise"} dans une
          ville du voyage.
        </p>
      )}
      <div className="cluster">
        {before && (
          <button type="button" className="btn small" disabled={busy} onClick={() => widen({ startsOn: before.day, endsOn })}>
            Commencer le voyage le {before.dayLabel}
          </button>
        )}
        {after && (
          <button type="button" className="btn small" disabled={busy} onClick={() => widen({ startsOn, endsOn: after.day })}>
            Finir le voyage le {after.dayLabel}
          </button>
        )}
        {before && after && (
          <button type="button" className="btn small" disabled={busy} onClick={() => widen({ startsOn: before.day, endsOn: after.day })}>
            Les deux
          </button>
        )}
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
