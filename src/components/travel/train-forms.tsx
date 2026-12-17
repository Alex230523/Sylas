"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Trajets en train habituels (lot 20) : en ajouter un en choisissant deux
 * gares dans la liste d'iRail, en retirer un. Le nom tapé est retrouvé dans
 * la liste (sans tenir compte des accents ni des majuscules) : c'est
 * l'identifiant de la gare qui part au serveur.
 */
export type StationOption = { id: string; name: string };

const fold = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function AddTrainRoute({ stations }: { stations: StationOption[] }) {
  const { busy, error, notice, run, setError } = useAction();
  const find = (typed: string) => stations.find((s) => fold(s.name) === fold(typed));
  return (
    <form
      method="post"
      className="form-grid"
      onSubmit={submitHandler(async (data, form) => {
        const from = find(String(data.get("from") ?? ""));
        const to = find(String(data.get("to") ?? ""));
        if (!from || !to) {
          setError(`gare inconnue : ${!from ? "départ" : "arrivée"} à choisir dans la liste`);
          return;
        }
        const ok = await run(
          () =>
            api("/api/voyages/trains", {
              body: {
                label: String(data.get("label") ?? "").trim() || null,
                fromStationId: from.id,
                fromName: from.name,
                toStationId: to.id,
                toName: to.name,
              },
            }),
          "Trajet ajouté.",
        );
        if (ok) form.reset();
      })}
    >
      <datalist id="gares-sncb">
        {stations.map((s) => (
          <option key={s.id} value={s.name} />
        ))}
      </datalist>
      <label className="field">
        <span>Départ</span>
        <input className="input" name="from" list="gares-sncb" required maxLength={100} autoComplete="off" placeholder="Namur" />
      </label>
      <label className="field">
        <span>Arrivée</span>
        <input className="input" name="to" list="gares-sncb" required maxLength={100} autoComplete="off" placeholder="Bruxelles-Central" />
      </label>
      <label className="field">
        <span>Nom (facultatif)</span>
        <input className="input" name="label" maxLength={60} placeholder="Boulot" />
      </label>
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn primary" disabled={busy}>
          Ajouter le trajet
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}

export function RemoveTrainRoute({ id, name }: { id: string; name: string }) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        aria-label={`Retirer le trajet ${name}`}
        onClick={() => void run(() => api(`/api/voyages/trains/${id}`, { method: "DELETE" }))}
      >
        Retirer
      </button>
      <Feedback error={error} />
    </span>
  );
}

/** Gare de départ habituelle (lot 20) : d'où partent les trains proposés vers les rendez-vous de l'agenda. */
export function HomeStationForm({ stations, current }: { stations: StationOption[]; current: StationOption | null }) {
  const { busy, error, notice, run, setError } = useAction();
  return (
    <form
      method="post"
      className="cluster"
      onSubmit={submitHandler(async (data) => {
        const typed = String(data.get("home") ?? "");
        const station = stations.find((s) => fold(s.name) === fold(typed));
        if (!station) {
          setError("gare inconnue : à choisir dans la liste");
          return;
        }
        await run(
          () => api("/api/voyages/trains/gare", { method: "PUT", body: { stationId: station.id, name: station.name } }),
          "Gare de départ enregistrée.",
        );
      })}
    >
      <label className="field" style={{ flex: 1 }}>
        <span>Gare de départ habituelle</span>
        <input
          className="input"
          name="home"
          list="gares-sncb-depart"
          required
          maxLength={100}
          autoComplete="off"
          defaultValue={current?.name ?? ""}
          aria-describedby="gare-depart-aide"
        />
      </label>
      <datalist id="gares-sncb-depart">
        {stations.map((s) => (
          <option key={s.id} value={s.name} />
        ))}
      </datalist>
      <button type="submit" className="btn" disabled={busy}>
        Enregistrer
      </button>
      <p id="gare-depart-aide" className="tiny soft" style={{ flexBasis: "100%" }}>
        Quand un rendez-vous de l&apos;agenda a pour lieu une autre gare (« Gare de Namur », une adresse à Namur…), Aujourd&apos;hui propose
        les trains qui y arrivent à temps.
      </p>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
