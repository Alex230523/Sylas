import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Faux Home Assistant (lot 9), pour les tests d'intégration et de bout en
 * bout : l'API REST qu'utilise SYLAS, sur une maison FICTIVE.
 *
 * - `GET /api/`, `GET /api/config`, `GET /api/states` ;
 * - `POST /api/template` : seulement le modèle des pièces de SYLAS (rend le
 *   JSON entité → pièce), 400 pour tout autre modèle ;
 * - `POST /api/services/<domaine>/<service>` : change l'état comme Home
 *   Assistant (allumer, éteindre, luminosité, consigne, scène…) et rend les
 *   états changés ; chaque appel est noté dans `calls`.
 *
 * Jeton attendu : `FAKE_HA_TOKEN` (sinon 401). `down = true` : erreurs 500.
 */
export const FAKE_HA_TOKEN = "jeton-home-assistant-de-test-0123456789";

type State = { entity_id: string; state: string; attributes: Record<string, unknown>; last_changed: string };

export function fakeHouse(): { states: State[]; areas: Record<string, string> } {
  const at = new Date().toISOString();
  const s = (entity_id: string, state: string, attributes: Record<string, unknown> = {}): State => ({
    entity_id,
    state,
    attributes,
    last_changed: at,
  });
  return {
    states: [
      s("light.salon", "off", { friendly_name: "Lampe du salon", supported_color_modes: ["brightness"] }),
      s("light.cuisine", "on", { friendly_name: "Plafonnier cuisine", brightness: 255 }),
      s("switch.cafetiere", "off", { friendly_name: "Cafetière" }),
      s("climate.salon", "heat", {
        friendly_name: "Thermostat salon",
        current_temperature: 20.5,
        temperature: 21,
        min_temp: 7,
        max_temp: 30,
        hvac_modes: ["off", "heat"],
      }),
      s("cover.volet_salon", "closed", { friendly_name: "Volet salon", current_position: 0, device_class: "shutter" }),
      s("cover.garage", "closed", { friendly_name: "Porte du garage", device_class: "garage" }),
      s("lock.porte_entree", "locked", { friendly_name: "Porte d'entrée" }),
      s("alarm_control_panel.maison", "armed_away", { friendly_name: "Alarme" }),
      s("sensor.temperature_bureau", "19.4", {
        friendly_name: "Température bureau",
        device_class: "temperature",
        unit_of_measurement: "°C",
      }),
      s("sensor.uptime", "12", { friendly_name: "Uptime", device_class: "duration" }),
      s("sensor.compteur_electricite", "1234.5", {
        friendly_name: "Compteur électrique",
        device_class: "energy",
        unit_of_measurement: "kWh",
      }),
      s("binary_sensor.fenetre_chambre", "on", { friendly_name: "Fenêtre chambre", device_class: "window" }),
      s("scene.soiree_film", "2026-12-01T20:00:00+00:00", { friendly_name: "Soirée film" }),
      s("scene.absence", "unknown", { friendly_name: "Absence" }),
      s("scene.retour", "unknown", { friendly_name: "Retour" }),
      s("automation.reveil", "on", { friendly_name: "Réveil en douceur" }),
      s("person.alex", "home", { friendly_name: "Alex", latitude: 50.8, longitude: 4.3 }),
      s("device_tracker.iphone", "home", { friendly_name: "iPhone" }),
      s("camera.entree", "idle", { friendly_name: "Caméra entrée", entity_picture: "/api/camera_proxy/camera.entree?token=x" }),
    ],
    areas: {
      "light.salon": "Salon",
      "climate.salon": "Salon",
      "cover.volet_salon": "Salon",
      "light.cuisine": "Cuisine",
      "switch.cafetiere": "Cuisine",
      "sensor.temperature_bureau": "Bureau",
      "binary_sensor.fenetre_chambre": "Chambre",
      "cover.garage": "Garage",
      "sensor.compteur_electricite": "Garage",
    },
  };
}

export class FakeHomeAssistant {
  url = "";
  down = false;
  version = "2026.11.3";
  states: State[];
  areas: Record<string, string>;
  calls: { domain: string; service: string; body: Record<string, unknown> }[] = [];
  private server: Server | null = null;

  constructor() {
    const house = fakeHouse();
    this.states = house.states;
    this.areas = house.areas;
  }

  /** Remet la maison fictive dans son état de départ. */
  reset(): void {
    const house = fakeHouse();
    this.states = house.states;
    this.areas = house.areas;
    this.calls = [];
    this.down = false;
  }

  private find(id: string): State | undefined {
    return this.states.find((s) => s.entity_id === id);
  }

  private apply(domain: string, service: string, body: Record<string, unknown>): State[] {
    const target = this.find(String(body.entity_id ?? ""));
    if (!target) return [];
    const now = new Date().toISOString();
    const set = (state: string, attrs: Record<string, unknown> = {}) => {
      target.state = state;
      target.attributes = { ...target.attributes, ...attrs };
      target.last_changed = now;
    };
    switch (`${domain}.${service}`) {
      case "light.turn_on":
        set("on", { brightness: Math.round(((Number(body.brightness_pct ?? 100) || 100) / 100) * 255) });
        break;
      case "light.turn_off":
      case "switch.turn_off":
      case "automation.turn_off":
        set("off");
        break;
      case "switch.turn_on":
      case "automation.turn_on":
        set("on");
        break;
      case "climate.set_temperature":
        set(target.state, { temperature: body.temperature });
        break;
      case "climate.set_hvac_mode":
        set(String(body.hvac_mode));
        break;
      case "cover.open_cover":
        set("open", { current_position: 100 });
        break;
      case "cover.close_cover":
        set("closed", { current_position: 0 });
        break;
      case "cover.set_cover_position":
        set(Number(body.position) > 0 ? "open" : "closed", { current_position: body.position });
        break;
      case "scene.turn_on":
        set(now);
        // Une scène change d'autres appareils : la soirée tamise le salon.
        if (target.entity_id === "scene.soiree_film") {
          const salon = this.find("light.salon")!;
          salon.state = "on";
          salon.attributes = { ...salon.attributes, brightness: 51 };
          return [target, salon];
        }
        break;
      default:
        return [];
    }
    return [target];
  }

  async start(port = 0): Promise<this> {
    this.server = createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const reply = (status: number, body: unknown, type = "application/json") => {
        res.writeHead(status, { "content-type": type });
        res.end(type === "application/json" ? JSON.stringify(body) : String(body));
      };
      if (this.down) return reply(500, { message: "panne" });
      if (req.headers.authorization !== `Bearer ${FAKE_HA_TOKEN}`) return reply(401, { message: "401: Unauthorized" });
      if (req.method === "GET" && url.pathname === "/api/") return reply(200, { message: "API running." });
      if (req.method === "GET" && url.pathname === "/api/config")
        return reply(200, { version: this.version, location_name: "Maison fictive", time_zone: "Europe/Brussels" });
      if (req.method === "GET" && url.pathname === "/api/states") return reply(200, this.states);
      if (req.method === "POST" && url.pathname === "/api/template") {
        const body = await readBody(req);
        if (!String(body.template ?? "").includes("area_name")) return reply(400, { message: "modèle inconnu du faux" });
        return reply(200, JSON.stringify(this.areas), "text/plain");
      }
      const service = /^\/api\/services\/([a-z_]+)\/([a-z_]+)$/.exec(url.pathname);
      if (req.method === "POST" && service) {
        const body = await readBody(req);
        this.calls.push({ domain: service[1]!, service: service[2]!, body });
        return reply(200, this.apply(service[1]!, service[2]!, body));
      }
      reply(404, { message: "introuvable" });
    });
    await new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown>;
  } catch {
    return {};
  }
}
