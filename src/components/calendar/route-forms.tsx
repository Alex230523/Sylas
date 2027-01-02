"use client";

import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Itinéraires Google (ADR 0086) : brancher sa clé avec un quota, débrancher, et demander l'estimation d'un trajet
 * entre deux lieux qui ont une adresse.
 */
const MODES = [
  ["transit", "Transports en commun"],
  ["bike", "Vélo"],
  ["walk", "À pied"],
  ["car", "Voiture"],
] as const;

export function ConnectRoutesForm({ defaultQuota, maxQuota }: { defaultQuota: number; maxQuota: number }) {
  const { busy, error, errorCode, notice, run } = useAction();
  return (
    <form
      method="post"
      className="form-grid"
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api("/api/agenda/itineraires", {
              body: { apiKey: String(data.get("apiKey") ?? ""), monthlyQuota: Number(data.get("monthlyQuota")) },
            }),
          "Itinéraires Google branchés.",
        );
      })}
    >
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Clé de l&apos;API Routes</span>
        <input className="input" name="apiKey" type="password" required minLength={20} maxLength={200} autoComplete="off" />
      </label>
      <label className="field">
        <span>Appels par mois, au plus</span>
        <input
          className="input"
          name="monthlyQuota"
          type="number"
          required
          min={1}
          max={maxQuota}
          defaultValue={defaultQuota}
          aria-describedby="quota-aide"
        />
      </label>
      <p id="quota-aide" className="tiny soft" style={{ gridColumn: "1 / -1" }}>
        Au-delà, SYLAS n&apos;appelle plus Google jusqu&apos;au mois suivant. Le maximum ({maxQuota}) reste sous le palier gratuit de
        Google. La clé est essayée une fois (un appel, entre deux lieux publics de Bruxelles), puis gardée chiffrée.
      </p>
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn primary" disabled={busy}>
          Brancher
        </button>
        <Feedback error={error} code={errorCode} notice={notice} />
      </div>
    </form>
  );
}

export function DisconnectRoutes() {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() => void run(() => api("/api/agenda/itineraires", { method: "DELETE" }), "Itinéraires Google débranchés.")}
      >
        Débrancher Google
      </button>
      <Feedback error={error} />
    </span>
  );
}

export function EstimateRouteForm({ places }: { places: { id: string; name: string }[] }) {
  const { busy, error, run } = useAction();
  const [answer, setAnswer] = useState("");
  return (
    <form
      method="post"
      className="form-grid"
      onSubmit={submitHandler(async (data) => {
        setAnswer("");
        await run(async () => {
          const result = await api<{ found: boolean; cached: boolean }>("/api/agenda/itineraires/estimer", {
            body: { fromPlaceId: String(data.get("from")), toPlaceId: String(data.get("to")), mode: String(data.get("mode")) },
          });
          setAnswer(
            !result.found
              ? "Google ne trouve aucun itinéraire entre ces deux adresses."
              : result.cached
                ? "Estimation de moins de trente jours : Google n'a pas été rappelé."
                : "Estimation reçue.",
          );
        });
      })}
    >
      <label className="field">
        <span>De</span>
        <select className="select" name="from" required defaultValue={places[0]?.id}>
          {places.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Vers</span>
        <select className="select" name="to" required defaultValue={places[1]?.id}>
          {places.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Moyen</span>
        <select className="select" name="mode" required defaultValue="transit">
          {MODES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn primary" disabled={busy}>
          Demander à Google
        </button>
        <Feedback error={error} />
        {answer && (
          <span role="status" className="tiny soft">
            {answer}
          </span>
        )}
      </div>
    </form>
  );
}
