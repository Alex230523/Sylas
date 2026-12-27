"use client";

import Link from "@/components/link";
import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Commandes de la page Maison (lot 9) : un geste = un appel à
 * /api/maison/action, que le serveur vérifie (appareil connu, geste permis,
 * paramètres bornés ; jamais une serrure, l'alarme ni une porte motorisée).
 * Chaque bouton porte le nom de l'appareil pour les lecteurs d'écran.
 */
export type EntityView = {
  entityId: string;
  domain: string;
  name: string;
  state: string;
  stateLabel: string;
  favorite: boolean;
  refusal: string | null;
  brightnessPct?: number;
  targetTemperature?: number;
  minTemp?: number;
  maxTemp?: number;
  hvacModes?: string[];
  position?: number;
};

type Gesture = { service: string; data?: Record<string, number | string>; label: string };

function gestures(e: EntityView): Gesture[] {
  const on = e.state === "on";
  switch (e.domain) {
    case "light":
    case "switch":
    case "input_boolean":
    case "fan":
    case "humidifier":
    case "water_heater":
      return [{ service: on ? "turn_off" : "turn_on", label: on ? "Éteindre" : "Allumer" }];
    case "automation":
      return [{ service: on ? "turn_off" : "turn_on", label: on ? "Couper" : "Activer" }];
    case "cover":
      return [
        { service: "open_cover", label: "Ouvrir" },
        { service: "stop_cover", label: "Stop" },
        { service: "close_cover", label: "Fermer" },
      ];
    case "media_player":
      return e.state === "playing"
        ? [
            { service: "media_pause", label: "Pause" },
            { service: "turn_off", label: "Éteindre" },
          ]
        : [
            { service: "media_play", label: "Lecture" },
            { service: e.state === "off" ? "turn_on" : "turn_off", label: e.state === "off" ? "Allumer" : "Éteindre" },
          ];
    case "vacuum":
      return [
        { service: "start", label: "Démarrer" },
        { service: "pause", label: "Pause" },
        { service: "return_to_base", label: "À la base" },
      ];
    case "scene":
    case "script":
      return [{ service: "turn_on", label: "Lancer" }];
    case "climate":
      return [{ service: e.state === "off" ? "turn_on" : "turn_off", label: e.state === "off" ? "Allumer" : "Arrêter" }];
    default:
      return [];
  }
}

/** `endpoint` : la route des gestes d'Alex par défaut ; celle de l'espace « Maison » pour un proche (lot 16). */
export function EntityControls({ entity, endpoint = "/api/maison/action" }: { entity: EntityView; endpoint?: string }) {
  const { busy, error, run } = useAction();
  const send = (service: string, data?: Record<string, number | string>) =>
    run(() => api(endpoint, { body: { entityId: entity.entityId, service, ...(data ? { data } : {}) } }));

  if (entity.refusal && entity.domain !== "sensor" && entity.domain !== "binary_sensor" && entity.domain !== "weather") {
    return <p className="tiny soft">{entity.refusal}</p>;
  }
  const list = gestures(entity);
  return (
    <div className="stack" style={{ gap: 6 }}>
      {list.length > 0 && (
        <div className="cluster">
          {list.map((g) => (
            <button key={g.service} type="button" className="btn small" disabled={busy} onClick={() => void send(g.service, g.data)}>
              {g.label}
              <span className="sr"> : {entity.name}</span>
            </button>
          ))}
        </div>
      )}
      {entity.domain === "light" && (
        <Brightness entity={entity} disabled={busy} onSet={(pct) => send("turn_on", { brightness_pct: pct })} />
      )}
      {entity.domain === "climate" && entity.targetTemperature !== undefined && (
        <Thermostat entity={entity} disabled={busy} onSet={(t) => send("set_temperature", { temperature: t })} />
      )}
      {entity.domain === "climate" && entity.hvacModes && entity.hvacModes.length > 1 && (
        <HvacMode entity={entity} disabled={busy} onSet={(mode) => send("set_hvac_mode", { hvac_mode: mode })} />
      )}
      {entity.domain === "cover" && entity.position !== undefined && (
        <Position entity={entity} disabled={busy} onSet={(p) => send("set_cover_position", { position: p })} />
      )}
      <Feedback error={error} />
    </div>
  );
}

function Brightness({ entity, disabled, onSet }: { entity: EntityView; disabled: boolean; onSet: (pct: number) => void }) {
  const [value, setValue] = useState(entity.brightnessPct ?? 100);
  return (
    <form className="cluster" onSubmit={submitHandler(async () => onSet(value))}>
      <label className="field" style={{ flex: 1, minWidth: 160 }}>
        <span>
          Luminosité ({value} %)<span className="sr"> : {entity.name}</span>
        </span>
        <input type="range" min={1} max={100} step={1} value={value} onChange={(e) => setValue(Number(e.target.value))} />
      </label>
      <button type="submit" className="btn small" disabled={disabled}>
        Régler<span className="sr"> la luminosité : {entity.name}</span>
      </button>
    </form>
  );
}

function Thermostat({ entity, disabled, onSet }: { entity: EntityView; disabled: boolean; onSet: (t: number) => void }) {
  const target = entity.targetTemperature ?? 20;
  const min = Math.max(5, entity.minTemp ?? 5);
  const max = Math.min(35, entity.maxTemp ?? 35);
  const step = (delta: number) => Math.min(max, Math.max(min, Math.round((target + delta) * 2) / 2));
  return (
    <div className="cluster">
      <button type="button" className="btn small" disabled={disabled || target <= min} onClick={() => onSet(step(-0.5))}>
        −0,5 °C<span className="sr"> : {entity.name}</span>
      </button>
      <span className="mono">Consigne {String(target).replace(".", ",")} °C</span>
      <button type="button" className="btn small" disabled={disabled || target >= max} onClick={() => onSet(step(0.5))}>
        +0,5 °C<span className="sr"> : {entity.name}</span>
      </button>
    </div>
  );
}

const HVAC_LABELS: Record<string, string> = {
  off: "Arrêt",
  heat: "Chauffage",
  cool: "Clim",
  heat_cool: "Auto (chaud/froid)",
  auto: "Auto",
  dry: "Déshumidifier",
  fan_only: "Ventilation",
};

function HvacMode({ entity, disabled, onSet }: { entity: EntityView; disabled: boolean; onSet: (mode: string) => void }) {
  return (
    <label className="field">
      <span>
        Mode<span className="sr"> : {entity.name}</span>
      </span>
      <select className="select" defaultValue={entity.state} disabled={disabled} onChange={(e) => onSet(e.target.value)}>
        {(entity.hvacModes ?? []).map((m) => (
          <option key={m} value={m}>
            {HVAC_LABELS[m] ?? m}
          </option>
        ))}
      </select>
    </label>
  );
}

function Position({ entity, disabled, onSet }: { entity: EntityView; disabled: boolean; onSet: (p: number) => void }) {
  const [value, setValue] = useState(entity.position ?? 0);
  return (
    <form className="cluster" onSubmit={submitHandler(async () => onSet(value))}>
      <label className="field" style={{ flex: 1, minWidth: 160 }}>
        <span>
          Ouverture ({value} %)<span className="sr"> : {entity.name}</span>
        </span>
        <input type="range" min={0} max={100} step={5} value={value} onChange={(e) => setValue(Number(e.target.value))} />
      </label>
      <button type="submit" className="btn small" disabled={disabled}>
        Régler<span className="sr"> l&apos;ouverture : {entity.name}</span>
      </button>
    </form>
  );
}

export function FavoriteToggle({ entityId, name, favorite }: { entityId: string; name: string; favorite: boolean }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        aria-pressed={favorite}
        disabled={busy}
        onClick={() => void run(() => api("/api/maison/favori", { body: { entityId, favorite: !favorite } }))}
      >
        {favorite ? "Désépingler" : "Épingler"}
        <span className="sr"> : {name}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}

export function RefreshHome() {
  const { busy, error, notice, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          void run(() => api("/api/maison/relire", { body: {} }), "Relecture demandée : la page se met à jour dans la minute.")
        }
      >
        Relire la maison
      </button>
      <Feedback error={error} notice={notice} />
    </>
  );
}

export function CancelAway({ tripId, title }: { tripId: string; title: string }) {
  const { busy, error, notice, run, setNotice } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={async () => {
          if (!window.confirm(`Annuler le mode absence de « ${title} » ?`)) return;
          let message = "";
          await run(async () => {
            const r = await api<{ cleared: number; failed: string[] }>(`/api/maison/absence/${tripId}`, { method: "DELETE" });
            message = r.failed.length
              ? `Annulé. À couper à la main : ${r.failed.join(" ; ")}`
              : r.cleared
                ? "Annulé, et la réponse automatique est coupée."
                : "Annulé.";
          });
          if (message) setNotice(message);
        }}
      >
        Annuler<span className="sr"> le mode absence : {title}</span>
      </button>
      <Feedback error={error} notice={notice} />
    </>
  );
}

/**
 * « Relier au plan » : un compteur de Home Assistant (kWh, litres…) devient
 * un flux d'une partie du plan du Homestead, sur le réseau que son unité
 * suggère. Rien à taper : la partie et le sens se choisissent.
 */
export function LinkMeterForm({
  entityId,
  name,
  networkLabel,
  network,
  parts,
}: {
  entityId: string;
  name: string;
  networkLabel: string;
  network: string;
  parts: { id: string; label: string }[];
}) {
  const { busy, error, notice, run } = useAction();
  if (!parts.length) {
    return (
      <p className="tiny muted">
        Pose d&apos;abord une partie sur le <Link href="/homestead/plan">plan du Homestead</Link>.
      </p>
    );
  }
  return (
    <form
      className="cluster"
      style={{ gap: 6, alignItems: "flex-end" }}
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api("/api/homestead/plan/flux", {
              body: { partId: data.get("partId"), network, direction: data.get("direction"), name, perDay: 0, haEntityId: entityId },
            }),
          `Relié : ${networkLabel.toLowerCase()} de la partie choisie.`,
        );
      })}
    >
      <label className="field">
        <span>Partie du plan</span>
        <select className="select" name="partId" required aria-label={`Partie du plan pour ${name}`}>
          {parts.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Sens</span>
        <select className="select" name="direction" defaultValue="consume" aria-label={`Sens pour ${name}`}>
          <option value="consume">Consomme</option>
          <option value="produce">Produit</option>
        </select>
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Relier à : {networkLabel}
        <span className="sr"> ({name})</span>
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

/** Historique d'un capteur d'ambiance (ADR 0059) : le garder, l'arrêter, ou l'effacer. */
export function TrackSensor({ entityId, name }: { entityId: string; name: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api("/api/maison/historique", { body: { entityId } }))}
      >
        Garder l&apos;historique<span className="sr"> : {name}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}

export function StopSensorHistory({ entityId, name, stopped }: { entityId: string; name: string; stopped: boolean }) {
  const { busy, error, run } = useAction();
  const stop = (erase: boolean) => api("/api/maison/historique/arreter", { body: { entityId, erase } });
  return (
    <span className="cluster">
      {!stopped && (
        <button type="button" className="btn small" disabled={busy} onClick={() => void run(() => stop(false))}>
          Arrêter<span className="sr"> le relevé : {name}</span>
        </button>
      )}
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() => window.confirm(`Effacer tout l'historique de « ${name} » ? C'est définitif.`) && void run(() => stop(true))}
      >
        Effacer<span className="sr"> l&apos;historique : {name}</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}

export function HistoryDaysForm({ days }: { days: number }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="cluster"
      onSubmit={submitHandler(async (data) => {
        await run(
          () => api("/api/maison/historique", { method: "PATCH", body: { days: Number(data.get("days")) } }),
          "Durée de garde enregistrée.",
        );
      })}
    >
      <label className="field" style={{ maxWidth: 220 }}>
        <span>Garder l&apos;historique (jours)</span>
        <input className="input mono" type="number" name="days" min={7} max={730} step={1} required defaultValue={days} />
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Enregistrer
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
