import type { Queryable } from "../../lib/db";
import { listEntities } from "./entities";
import { byArea, memberRefusal, memberVisible, stateLabel, type HomeEntity } from "./format";

/**
 * L'espace « Maison » des proches (lot 16, ADR 0046) : ce qu'un proche voit
 * de la maison. Lumières, prises, ventilateurs, chauffage, volets (jamais un
 * garage, un portail ni une porte) et lecteurs, pièce par pièce ; la
 * température et l'humidité. Rien d'autre : ni serrure, ni alarme, ni porte,
 * ni fenêtre, ni présence, ni scène, ni épingle d'Alex.
 *
 * Toute lecture de l'espace passe par ici ; les gestes, par `runHomeService`
 * avec `source: "member"`, qui repose la question à chaque fois.
 */
export type SharedDevice = {
  entityId: string;
  domain: string;
  name: string;
  state: string;
  stateLabel: string;
  /** null : le proche peut le piloter. */
  refusal: string | null;
  brightnessPct?: number;
  targetTemperature?: number;
  minTemp?: number;
  maxTemp?: number;
  hvacModes?: string[];
  position?: number;
};

export type SharedHome = {
  rooms: { area: string; devices: SharedDevice[] }[];
  sensors: { name: string; area: string | null; stateLabel: string }[];
};

function view(e: HomeEntity): SharedDevice {
  return {
    entityId: e.entityId,
    domain: e.domain,
    name: e.name,
    state: e.state,
    stateLabel: stateLabel(e),
    refusal: memberRefusal(e),
    brightnessPct: e.attributes.brightnessPct,
    targetTemperature: e.attributes.targetTemperature,
    minTemp: e.attributes.minTemp,
    maxTemp: e.attributes.maxTemp,
    hvacModes: e.attributes.hvacModes,
    position: e.attributes.position,
  };
}

export async function sharedHome(db: Queryable): Promise<SharedHome> {
  const visible = (await listEntities(db)).filter(memberVisible);
  const devices = visible.filter((e) => e.domain !== "sensor");
  return {
    rooms: byArea(devices).map((g) => ({ area: g.area, devices: g.entities.map(view) })),
    sensors: visible.filter((e) => e.domain === "sensor").map((e) => ({ name: e.name, area: e.area, stateLabel: stateLabel(e) })),
  };
}
