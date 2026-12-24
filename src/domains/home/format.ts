import { z } from "zod";

/**
 * Règles pures du module Maison (lot 9, ADR 0035) : quels appareils de Home
 * Assistant SYLAS garde, lesquels il peut piloter, et avec quels gestes.
 *
 * Choix d'Alex : « tous les appareils », sauf ce qui ouvre la maison. Les
 * serrures, l'alarme et les portes motorisées (garage, portail, porte) sont
 * MONTRÉES mais jamais pilotées par SYLAS : une erreur, un clic de trop ou une
 * session volée ne doit pas pouvoir ouvrir la maison. Les positions des
 * personnes (`person`, `device_tracker`) et les caméras ne sont même pas lues.
 */

/** Ce que SYLAS peut faire, domaine par domaine (service → paramètres permis). */
export const CONTROL = {
  light: ["turn_on", "turn_off", "toggle"],
  switch: ["turn_on", "turn_off", "toggle"],
  input_boolean: ["turn_on", "turn_off", "toggle"],
  fan: ["turn_on", "turn_off", "toggle"],
  humidifier: ["turn_on", "turn_off"],
  water_heater: ["turn_on", "turn_off"],
  automation: ["turn_on", "turn_off"],
  climate: ["turn_on", "turn_off", "set_temperature", "set_hvac_mode"],
  cover: ["open_cover", "close_cover", "stop_cover", "set_cover_position"],
  media_player: ["turn_on", "turn_off", "media_play", "media_pause", "media_stop", "volume_set"],
  vacuum: ["start", "pause", "return_to_base"],
  scene: ["turn_on"],
  script: ["turn_on"],
} as const satisfies Record<string, readonly string[]>;

export type ControlDomain = keyof typeof CONTROL;

/** Gardés pour être montrés, jamais pilotés. */
export const READ_ONLY_DOMAINS = ["sensor", "binary_sensor", "lock", "alarm_control_panel", "valve", "weather"] as const;

/** Jamais pilotés, quoi qu'il arrive : ils ouvrent la maison ou coupent sa protection. */
export const FORBIDDEN_DOMAINS = ["lock", "alarm_control_panel"] as const;

/** Portes motorisées : un volet se pilote, un garage ou un portail non. */
export const PROTECTED_COVER_CLASSES = ["garage", "gate", "door"] as const;

/** Capteurs utiles à l'écran (les autres, souvent techniques, ne sont pas gardés). */
export const SENSOR_CLASSES = [
  "temperature",
  "humidity",
  "power",
  "energy",
  "battery",
  "illuminance",
  "carbon_dioxide",
  "pm25",
  // ADR 0059 : ambiance d'une pièce, pour l'historique des capteurs choisis.
  "pm10",
  "pm1",
  "volatile_organic_compounds",
  "volatile_organic_compounds_parts",
  "sound_pressure",
  "atmospheric_pressure",
] as const;
export const BINARY_SENSOR_CLASSES = [
  "door",
  "window",
  "opening",
  "garage_door",
  "motion",
  "occupancy",
  "moisture",
  "smoke",
  "gas",
] as const;

/** Au plus 2 000 appareils gardés : une maison en a rarement plus de quelques centaines. */
export const MAX_ENTITIES = 2000;

const entityIdPattern = /^[a-z0-9_]+\.[a-z0-9_]+$/;

export function isEntityId(value: string): boolean {
  return value.length <= 255 && entityIdPattern.test(value);
}

export function domainOf(entityId: string): string {
  return entityId.split(".", 1)[0] ?? "";
}

export type HomeEntity = {
  entityId: string;
  domain: string;
  name: string;
  area: string | null;
  state: string;
  attributes: EntityAttributes;
  lastChanged: Date | null;
  favorite: boolean;
};

export type EntityAttributes = {
  deviceClass?: string;
  unit?: string;
  brightnessPct?: number;
  currentTemperature?: number;
  targetTemperature?: number;
  minTemp?: number;
  maxTemp?: number;
  hvacModes?: string[];
  hvacAction?: string;
  position?: number;
  volume?: number;
};

/** Un état tel que Home Assistant le donne (`GET /api/states`). */
export type RawState = { entity_id: string; state: string; attributes?: Record<string, unknown>; last_changed?: string };

const num = (value: unknown, min: number, max: number): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
const word = (value: unknown, max = 40): string | undefined =>
  typeof value === "string" && /^[A-Za-z0-9_°%/.² µ³-]+$/.test(value) && value.length <= max ? value : undefined;

/** Les seuls attributs gardés : de quoi afficher et piloter, rien d'autre (pas d'image, pas de position GPS). */
export function pickAttributes(raw: Record<string, unknown> = {}): EntityAttributes {
  const out: EntityAttributes = {};
  const deviceClass = word(raw.device_class);
  if (deviceClass) out.deviceClass = deviceClass;
  const unit = word(raw.unit_of_measurement, 10);
  if (unit) out.unit = unit;
  const brightness = num(raw.brightness, 0, 255);
  if (brightness !== undefined) out.brightnessPct = Math.round((brightness / 255) * 100);
  const current = num(raw.current_temperature, -50, 100);
  if (current !== undefined) out.currentTemperature = current;
  const target = num(raw.temperature, -50, 100);
  if (target !== undefined) out.targetTemperature = target;
  const min = num(raw.min_temp, -50, 100);
  if (min !== undefined) out.minTemp = min;
  const max = num(raw.max_temp, -50, 100);
  if (max !== undefined) out.maxTemp = max;
  if (Array.isArray(raw.hvac_modes)) {
    const modes = raw.hvac_modes.map((m) => word(m)).filter((m): m is string => Boolean(m));
    if (modes.length) out.hvacModes = modes.slice(0, 10);
  }
  const action = word(raw.hvac_action);
  if (action) out.hvacAction = action;
  const position = num(raw.current_position, 0, 100);
  if (position !== undefined) out.position = position;
  const volume = num(raw.volume_level, 0, 1);
  if (volume !== undefined) out.volume = volume;
  return out;
}

/** Faut-il garder cet appareil ? (pilotable, ou utile à montrer) */
export function keepEntity(state: RawState): boolean {
  if (!isEntityId(state.entity_id)) return false;
  const domain = domainOf(state.entity_id);
  if (domain in CONTROL) return true;
  const deviceClass = typeof state.attributes?.device_class === "string" ? state.attributes.device_class : "";
  if (domain === "sensor") return (SENSOR_CLASSES as readonly string[]).includes(deviceClass);
  if (domain === "binary_sensor") return (BINARY_SENSOR_CLASSES as readonly string[]).includes(deviceClass);
  return (READ_ONLY_DOMAINS as readonly string[]).includes(domain);
}

/** Nom lisible : celui de Home Assistant, sinon l'identifiant rendu lisible. */
export function entityName(state: RawState): string {
  const friendly = typeof state.attributes?.friendly_name === "string" ? state.attributes.friendly_name.replace(/\s+/g, " ").trim() : "";
  const fallback = (state.entity_id.split(".")[1] ?? state.entity_id).replace(/_/g, " ");
  return (friendly || fallback).slice(0, 200);
}

/**
 * Pourquoi SYLAS ne peut PAS piloter cet appareil, ou `null` s'il le peut. Le
 * serveur repose la question à chaque action : l'écran ne fait que la montrer.
 */
export function controlRefusal(entity: Pick<HomeEntity, "domain" | "attributes">): string | null {
  if ((FORBIDDEN_DOMAINS as readonly string[]).includes(entity.domain))
    return "Les serrures et l'alarme ne se pilotent pas depuis SYLAS : ouvre Home Assistant.";
  if (entity.domain === "cover" && (PROTECTED_COVER_CLASSES as readonly string[]).includes(entity.attributes.deviceClass ?? ""))
    return "Un garage, un portail ou une porte motorisée ne se pilote pas depuis SYLAS : ouvre Home Assistant.";
  if (!(entity.domain in CONTROL)) return "Cet appareil se lit seulement.";
  return null;
}

/**
 * Espace « Maison » des proches (lot 16, ADR 0046) : un sous-ensemble plus
 * étroit que celui d'Alex. Ni scène ni script (une scène de Home Assistant
 * peut toucher une serrure), ni automatisation, ni aspirateur ; et rien de ce
 * qui dit si la maison est ouverte ou occupée (serrures, alarme, portes,
 * fenêtres, présence), même en lecture.
 */
export const MEMBER_CONTROL_DOMAINS = ["light", "switch", "fan", "climate", "cover", "media_player"] as const;
export const MEMBER_SENSOR_CLASSES = ["temperature", "humidity"] as const;

/** Un proche voit-il cet appareil ? */
export function memberVisible(entity: Pick<HomeEntity, "domain" | "attributes">): boolean {
  if (entity.domain === "sensor") return (MEMBER_SENSOR_CLASSES as readonly string[]).includes(entity.attributes.deviceClass ?? "");
  return (MEMBER_CONTROL_DOMAINS as readonly string[]).includes(entity.domain) && controlRefusal(entity) === null;
}

/** Pourquoi un proche ne peut PAS piloter cet appareil, ou `null` s'il le peut. */
export function memberRefusal(entity: Pick<HomeEntity, "domain" | "attributes">): string | null {
  if (!memberVisible(entity)) return "Cet appareil n'est pas partagé.";
  if (entity.domain === "sensor") return "Cet appareil se lit seulement.";
  return null;
}

/** Paramètres permis pour chaque geste : tout le reste est refusé. */
export const SERVICE_DATA = {
  "light.turn_on": z.object({ brightness_pct: z.number().int().min(1).max(100).optional() }).strict(),
  "climate.set_temperature": z.object({ temperature: z.number().min(5).max(35) }).strict(),
  "climate.set_hvac_mode": z
    .object({
      hvac_mode: z
        .string()
        .regex(/^[a-z_]+$/)
        .max(30),
    })
    .strict(),
  "cover.set_cover_position": z.object({ position: z.number().int().min(0).max(100) }).strict(),
  "media_player.volume_set": z.object({ volume_level: z.number().min(0).max(1) }).strict(),
} as const;

const NO_DATA = z.object({}).strict();

export type ServiceCall = { domain: ControlDomain; service: string; data: Record<string, unknown> };

/**
 * Vérifie un geste demandé sur un appareil connu : domaine pilotable, service
 * permis pour ce domaine, paramètres bornés. Lève une erreur lisible sinon.
 */
export function checkServiceCall(entity: Pick<HomeEntity, "domain" | "attributes">, service: string, data: unknown = {}): ServiceCall {
  const refusal = controlRefusal(entity);
  if (refusal) throw new Error(refusal);
  const domain = entity.domain as ControlDomain;
  if (!(CONTROL[domain] as readonly string[]).includes(service)) throw new Error("geste non permis pour cet appareil");
  const schema = SERVICE_DATA[`${domain}.${service}` as keyof typeof SERVICE_DATA] ?? NO_DATA;
  const parsed = schema.safeParse(data ?? {});
  if (!parsed.success) throw new Error("paramètres refusés pour ce geste");
  const checked = parsed.data as Record<string, unknown>;
  if (domain === "climate" && service === "set_hvac_mode" && !(entity.attributes.hvacModes ?? []).includes(String(checked.hvac_mode)))
    throw new Error("mode inconnu de ce thermostat");
  return { domain, service, data: checked };
}

/** Libellés français des domaines (titres de groupes, filtres). */
export const DOMAIN_LABELS: Record<string, string> = {
  light: "Lumières",
  switch: "Prises et interrupteurs",
  input_boolean: "Interrupteurs virtuels",
  fan: "Ventilateurs",
  humidifier: "Humidificateurs",
  water_heater: "Chauffe-eau",
  automation: "Automatisations",
  climate: "Chauffage",
  cover: "Volets et stores",
  media_player: "Lecteurs",
  vacuum: "Aspirateurs",
  scene: "Scènes",
  script: "Scripts",
  sensor: "Capteurs",
  binary_sensor: "Détecteurs",
  lock: "Serrures",
  alarm_control_panel: "Alarme",
  valve: "Vannes",
  weather: "Météo",
};

/** État lisible en français (« Allumé », « 21,5 °C », « Ouvert »…). */
export function stateLabel(entity: Pick<HomeEntity, "domain" | "state" | "attributes">): string {
  const s = entity.state;
  if (s === "unavailable") return "Indisponible";
  if (s === "unknown") return "Inconnu";
  switch (entity.domain) {
    case "light":
    case "switch":
    case "input_boolean":
    case "fan":
    case "humidifier":
    case "water_heater":
      return s === "on" ? (entity.attributes.brightnessPct ? `Allumé · ${entity.attributes.brightnessPct} %` : "Allumé") : "Éteint";
    case "automation":
      return s === "on" ? "Active" : "Coupée";
    case "cover":
      return (
        { open: "Ouvert", closed: "Fermé", opening: "S'ouvre", closing: "Se ferme" }[s] ??
        (entity.attributes.position !== undefined ? `${entity.attributes.position} %` : s)
      );
    case "lock":
      return (
        { locked: "Verrouillée", unlocked: "Déverrouillée", jammed: "Bloquée", locking: "Se verrouille", unlocking: "Se déverrouille" }[
          s
        ] ?? s
      );
    case "alarm_control_panel":
      return s === "disarmed" ? "Désarmée" : s === "triggered" ? "Déclenchée" : s.startsWith("armed") ? "Armée" : s;
    case "binary_sensor":
      return s === "on" ? "Détecté" : "Rien";
    case "climate": {
      const temp = entity.attributes.currentTemperature;
      return `${s === "off" ? "Arrêté" : "En marche"}${temp !== undefined ? ` · ${String(temp).replace(".", ",")} °C` : ""}`;
    }
    case "media_player":
      return { playing: "En lecture", paused: "En pause", idle: "Inactif", off: "Éteint", on: "Allumé" }[s] ?? s;
    case "sensor":
      return `${s.replace(".", ",")}${entity.attributes.unit ? ` ${entity.attributes.unit}` : ""}`;
    case "scene":
    case "script":
      return "";
    default:
      return s;
  }
}

/** Appareils par pièce (« Sans pièce » en dernier), puis par nom. */
export function byArea<T extends Pick<HomeEntity, "area" | "name">>(entities: T[]): { area: string; entities: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const e of entities) {
    const key = e.area ?? "";
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b, "fr")))
    .map(([area, list]) => ({ area: area || "Sans pièce", entities: list.sort((x, y) => x.name.localeCompare(y.name, "fr")) }));
}

/** Texte par défaut de la réponse automatique d'un voyage (modifiable dans Réglages › Maison). */
export const DEFAULT_AWAY_MESSAGE =
  "Bonjour,\n\nJe suis en voyage et je lirai votre message à mon retour, le {retour}.\n\nMerci et à bientôt,\nAlex";

/** « {retour} » remplacé par la date de retour en toutes lettres. */
export function awayMessage(template: string | null, returnDay: string): string {
  const label = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${returnDay}T12:00:00Z`),
  );
  return (template ?? DEFAULT_AWAY_MESSAGE).replaceAll("{retour}", label).slice(0, 2000);
}

/** La règle « Soirée Streameo » ne tamise que le soir et la nuit (heure de Bruxelles). */
export function isEvening(localTime: string): boolean {
  const hour = Number(localTime.slice(0, 2));
  return hour >= 17 || hour < 5;
}
