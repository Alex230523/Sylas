import type { Queryable } from "../../lib/db";
import { byArea, memberRefusal, memberVisible, stateLabel, type EntityAttributes, type HomeEntity } from "./format";

/**
 * L'espace « Maison » des proches (lot 16, ADR 0046) : ce qu'un proche voit
 * de la maison. Lumières, prises, ventilateurs, chauffage, volets (jamais un
 * garage, un portail ni une porte) et lecteurs, pièce par pièce ; la
 * température et l'humidité. Rien d'autre : ni serrure, ni alarme, ni porte,
 * ni fenêtre, ni présence, ni scène, ni épingle d'Alex.
 *
 * Toute lecture de l'espace passe par ici, sous le rôle des proches
 * (`withMemberScope`, migration 0041 : la base applique la même liste) ; les
 * gestes, par `runHomeService` avec `source: "member"`, qui repose la
 * question à chaque fois.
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

type Visible = Pick<HomeEntity, "entityId" | "domain" | "name" | "area" | "state" | "attributes">;

function view(e: Visible): SharedDevice {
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
  // Colonnes choisies : ni l'épingle d'Alex ni les dates (ce que la base accorde aux proches).
  const rows = await db.query<{
    entity_id: string;
    domain: string;
    name: string;
    area: string | null;
    state: string;
    attributes: EntityAttributes | null;
  }>(`SELECT entity_id, domain, name, area, state, attributes FROM home_entities ORDER BY area NULLS LAST, name`);
  const visible = rows.rows
    .map((r) => ({ entityId: r.entity_id, domain: r.domain, name: r.name, area: r.area, state: r.state, attributes: r.attributes ?? {} }))
    .filter(memberVisible);
  const devices = visible.filter((e) => e.domain !== "sensor");
  return {
    rooms: byArea(devices).map((g) => ({ area: g.area, devices: g.entities.map(view) })),
    sensors: visible.filter((e) => e.domain === "sensor").map((e) => ({ name: e.name, area: e.area, stateLabel: stateLabel(e) })),
  };
}
