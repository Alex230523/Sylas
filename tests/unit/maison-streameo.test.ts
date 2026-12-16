import { describe, expect, it } from "vitest";
import {
  awayMessage,
  byArea,
  checkServiceCall,
  controlRefusal,
  entityName,
  isEvening,
  keepEntity,
  pickAttributes,
  stateLabel,
  memberRefusal,
  memberVisible,
} from "@/domains/home/format";
import { planSteps, awayPlanSchema, type AwayPlan } from "@/domains/home/away";
import { durationLabel, isLive, isResumable, mediaLabel, progressPct, reachedMilestones, safeMediaUrl } from "@/domains/streameo/format";
import { createHomeAssistantApi, HomeAssistantAuthError } from "@/connectors/home-assistant/api";
import { hasGrantedScope, microsoftRefreshScope } from "@/connectors/oauth";
import { playbackBatchSchema } from "../../packages/contrat-sylas/streameo";
import { fakeHouse } from "../support/fake-home-assistant";

describe("maison : ce que SYLAS garde et pilote", () => {
  const house = fakeHouse();
  const state = (id: string) => house.states.find((s) => s.entity_id === id)!;

  it("garde les appareils utiles, jamais les personnes, les traqueurs ni les caméras", () => {
    const kept = house.states.filter(keepEntity).map((s) => s.entity_id);
    expect(kept).toContain("light.salon");
    expect(kept).toContain("lock.porte_entree");
    expect(kept).toContain("sensor.temperature_bureau");
    expect(kept).toContain("binary_sensor.fenetre_chambre");
    expect(kept).not.toContain("sensor.uptime");
    expect(kept).not.toContain("person.alex");
    expect(kept).not.toContain("device_tracker.iphone");
    expect(kept).not.toContain("camera.entree");
    expect(keepEntity({ entity_id: "light.Salon-1", state: "on" })).toBe(false);
  });

  it("ne garde que des attributs bornés (pas de position GPS, pas d'image)", () => {
    expect(pickAttributes(state("light.cuisine").attributes)).toEqual({ brightnessPct: 100 });
    expect(pickAttributes(state("climate.salon").attributes)).toEqual({
      currentTemperature: 20.5,
      targetTemperature: 21,
      minTemp: 7,
      maxTemp: 30,
      hvacModes: ["off", "heat"],
    });
    expect(pickAttributes({ latitude: 50.8, entity_picture: "/x", device_class: "<script>" })).toEqual({});
    expect(entityName(state("light.salon"))).toBe("Lampe du salon");
    expect(entityName({ entity_id: "switch.prise_bureau", state: "on" })).toBe("prise bureau");
  });

  it("refuse toujours serrures, alarme et portes motorisées ; laisse piloter le reste", () => {
    expect(controlRefusal({ domain: "lock", attributes: {} })).toMatch(/serrures/);
    expect(controlRefusal({ domain: "alarm_control_panel", attributes: {} })).toMatch(/alarme/);
    expect(controlRefusal({ domain: "cover", attributes: { deviceClass: "garage" } })).toMatch(/garage/);
    expect(controlRefusal({ domain: "cover", attributes: { deviceClass: "shutter" } })).toBeNull();
    expect(controlRefusal({ domain: "sensor", attributes: {} })).toMatch(/lit seulement/);
    expect(controlRefusal({ domain: "light", attributes: {} })).toBeNull();
  });

  it("vérifie chaque geste : service permis, paramètres bornés, mode connu du thermostat", () => {
    const light = { domain: "light", attributes: {} };
    expect(checkServiceCall(light, "turn_on", { brightness_pct: 40 })).toEqual({
      domain: "light",
      service: "turn_on",
      data: { brightness_pct: 40 },
    });
    expect(() => checkServiceCall(light, "turn_on", { brightness_pct: 400 })).toThrow(/paramètres/);
    expect(() => checkServiceCall(light, "turn_on", { color_name: "red" })).toThrow(/paramètres/);
    expect(() => checkServiceCall(light, "unlock")).toThrow(/non permis/);
    expect(() => checkServiceCall({ domain: "lock", attributes: {} }, "unlock")).toThrow(/serrures/);
    const climate = { domain: "climate", attributes: { hvacModes: ["off", "heat"] } };
    expect(checkServiceCall(climate, "set_temperature", { temperature: 21.5 }).data).toEqual({ temperature: 21.5 });
    expect(() => checkServiceCall(climate, "set_temperature", { temperature: 60 })).toThrow();
    expect(() => checkServiceCall(climate, "set_hvac_mode", { hvac_mode: "cool" })).toThrow(/mode inconnu/);
    expect(() => checkServiceCall({ domain: "scene", attributes: {} }, "turn_on", { transition: 3 })).toThrow(/paramètres/);
  });

  it("écrit les états en français et range par pièce (« Sans pièce » en dernier)", () => {
    expect(stateLabel({ domain: "light", state: "on", attributes: { brightnessPct: 40 } })).toBe("Allumé · 40 %");
    expect(stateLabel({ domain: "climate", state: "heat", attributes: { currentTemperature: 20.5 } })).toBe("En marche · 20,5 °C");
    expect(stateLabel({ domain: "lock", state: "locked", attributes: {} })).toBe("Verrouillée");
    expect(stateLabel({ domain: "sensor", state: "19.4", attributes: { unit: "°C" } })).toBe("19,4 °C");
    expect(stateLabel({ domain: "switch", state: "unavailable", attributes: {} })).toBe("Indisponible");
    const groups = byArea([
      { name: "B", area: null },
      { name: "Z", area: "Salon" },
      { name: "A", area: "Cuisine" },
      { name: "C", area: "Salon" },
    ]);
    expect(groups.map((g) => [g.area, g.entities.map((e) => e.name)])).toEqual([
      ["Cuisine", ["A"]],
      ["Salon", ["C", "Z"]],
      ["Sans pièce", ["B"]],
    ]);
  });

  it("tamise seulement le soir, et écrit la date du retour dans la réponse automatique", () => {
    expect(isEvening("20:30")).toBe(true);
    expect(isEvening("01:10")).toBe(true);
    expect(isEvening("14:00")).toBe(false);
    expect(awayMessage(null, "2027-03-14")).toContain("dimanche 14 mars");
    expect(awayMessage("Retour le {retour}.", "2027-03-14")).toBe("Retour le dimanche 14 mars.");
  });
});

describe("maison : la part confiée aux proches (lot 16)", () => {
  const entity = (domain: string, deviceClass?: string) => ({ domain, attributes: deviceClass ? { deviceClass } : {} });

  it("lumières, prises, ventilateurs, chauffage, volets et lecteurs se pilotent", () => {
    for (const domain of ["light", "switch", "fan", "climate", "media_player"]) expect(memberRefusal(entity(domain))).toBeNull();
    expect(memberRefusal(entity("cover", "shutter"))).toBeNull();
  });

  it("température et humidité se lisent ; le reste des capteurs n'est pas partagé", () => {
    expect(memberVisible(entity("sensor", "temperature"))).toBe(true);
    expect(memberRefusal(entity("sensor", "humidity"))).toBe("Cet appareil se lit seulement.");
    expect(memberVisible(entity("sensor", "energy"))).toBe(false);
  });

  it("jamais une serrure, l'alarme, une porte, une fenêtre, une présence, une scène ni un script", () => {
    for (const [domain, deviceClass] of [
      ["lock"],
      ["alarm_control_panel"],
      ["cover", "garage"],
      ["cover", "gate"],
      ["binary_sensor", "window"],
      ["binary_sensor", "motion"],
      ["scene"],
      ["script"],
      ["automation"],
      ["vacuum"],
    ] as const) {
      expect(memberVisible(entity(domain, deviceClass))).toBe(false);
      expect(memberRefusal(entity(domain, deviceClass))).toBe("Cet appareil n'est pas partagé.");
    }
  });
});

describe("mode absence : le plan et ses étapes", () => {
  const plan = (patch: Partial<AwayPlan> = {}): AwayPlan => ({
    tripId: "00000000-0000-4000-8000-000000000001",
    tripTitle: "Voyage fictif",
    startsOn: "2027-03-10",
    endsOn: "2027-03-14",
    awayScene: "scene.absence",
    backScene: "scene.retour",
    mailboxes: ["gmail-perso"],
    message: "Absent.",
    awayAppliedAt: null,
    backAppliedAt: null,
    repliesSet: [],
    acceptedAt: new Date(),
    cancelledAt: null,
    ...patch,
  });

  it("pose la réponse dès la validation, l'absence au départ, le retour le dernier jour, une seule fois", () => {
    expect(planSteps(plan(), "2027-03-08")).toEqual({ replies: ["gmail-perso"], away: false, back: false });
    expect(planSteps(plan({ repliesSet: ["gmail-perso"] }), "2027-03-10")).toEqual({ replies: [], away: true, back: false });
    expect(planSteps(plan({ awayAppliedAt: new Date() }), "2027-03-12").away).toBe(false);
    expect(planSteps(plan(), "2027-03-14")).toMatchObject({ away: false, back: true });
    expect(planSteps(plan({ backAppliedAt: new Date() }), "2027-03-14").back).toBe(false);
    expect(planSteps(plan(), "2027-03-20")).toEqual({ replies: [], away: false, back: false });
    expect(planSteps(plan({ cancelledAt: new Date() }), "2027-03-10")).toEqual({ replies: [], away: false, back: false });
  });

  it("refuse un plan vide, à l'envers, ou une réponse sans texte", () => {
    const base = { tripId: "00000000-0000-4000-8000-000000000001", startsOn: "2027-03-10", endsOn: "2027-03-14" };
    expect(awayPlanSchema.safeParse({ ...base, awayScene: "scene.absence" }).success).toBe(true);
    expect(awayPlanSchema.safeParse(base).success).toBe(false);
    expect(awayPlanSchema.safeParse({ ...base, endsOn: "2027-03-01", awayScene: "scene.absence" }).success).toBe(false);
    expect(awayPlanSchema.safeParse({ ...base, mailboxes: ["gmail-perso"] }).success).toBe(false);
    expect(awayPlanSchema.safeParse({ ...base, awayScene: "lock.porte" }).success).toBe(false);
  });
});

describe("Streameo : reprise, libellés, paliers, liens", () => {
  const now = new Date("2027-01-10T21:00:00Z");
  it("dit ce qui se reprend", () => {
    const w = { status: "watching" as const, positionSeconds: 1200, durationSeconds: 6000, lastEventAt: new Date("2027-01-09T21:00:00Z") };
    expect(isResumable(w, now)).toBe(true);
    expect(isResumable({ ...w, positionSeconds: 30 }, now)).toBe(false);
    expect(isResumable({ ...w, positionSeconds: 5800 }, now)).toBe(false);
    expect(isResumable({ ...w, status: "finished" }, now)).toBe(false);
    expect(isResumable({ ...w, lastEventAt: new Date("2026-09-01T00:00:00Z") }, now)).toBe(false);
    expect(progressPct(1500, 6000)).toBe(25);
    expect(progressPct(1500, null)).toBeNull();
  });

  it("écrit les titres, les durées et les paliers", () => {
    expect(mediaLabel({ kind: "episode", title: "Le départ", seriesTitle: "Série fictive", season: 1, episode: 3 })).toBe(
      "Série fictive — S1 · É3 : Le départ",
    );
    expect(mediaLabel({ kind: "movie", title: "Film fictif", seriesTitle: null, season: null, episode: null })).toBe("Film fictif");
    expect(durationLabel(6120)).toBe("1 h 42");
    expect(durationLabel(720)).toBe("12 min");
    expect(reachedMilestones(9)).toEqual([]);
    expect(reachedMilestones(26)).toEqual([10, 25]);
  });

  it("ne garde un lien « Reprendre » que vers Streameo", () => {
    expect(safeMediaUrl("https://streameo.example.test/v/1", null)).toBe("https://streameo.example.test/v/1");
    expect(safeMediaUrl("javascript:alert(1)", null)).toBeNull();
    expect(safeMediaUrl("https://ailleurs.example.test/v/1", "https://streameo.example.test")).toBeNull();
    expect(safeMediaUrl("https://streameo.example.test/v/1", "https://streameo.example.test/")).toBe("https://streameo.example.test/v/1");
    expect(safeMediaUrl("https://user:pass@streameo.example.test/v/1", null)).toBeNull();
  });

  it("ne tamise pas pour un film lancé il y a longtemps (lot renvoyé)", () => {
    expect(isLive(new Date(now.getTime() - 60_000), now)).toBe(true);
    expect(isLive(new Date(now.getTime() - 3 * 3_600_000), now)).toBe(false);
  });

  it("valide le contrat Streameo v1", () => {
    const event = {
      id: "e1",
      type: "started",
      at: "2027-01-10T20:00:00+01:00",
      profile: { id: "p1", name: "Alex" },
      media: { id: "m1", kind: "movie", title: "Film fictif", durationSeconds: 6000, url: "https://streameo.example.test/v/m1" },
      positionSeconds: 0,
    };
    expect(playbackBatchSchema.safeParse({ events: [event] }).success).toBe(true);
    expect(playbackBatchSchema.safeParse({ events: [] }).success).toBe(false);
    expect(playbackBatchSchema.safeParse({ events: [{ ...event, type: "rewind" }] }).success).toBe(false);
    expect(playbackBatchSchema.safeParse({ events: [{ ...event, media: { ...event.media, url: "ftp://x" } }] }).success).toBe(false);
    expect(playbackBatchSchema.safeParse({ events: Array.from({ length: 101 }, () => event) }).success).toBe(false);
  });
});

describe("Home Assistant : le client REST", () => {
  type Call = { url: string; init: RequestInit };
  const fakeFetch = (respond: (call: Call) => Response) => {
    const calls: Call[] = [];
    const fn = (async (url: string | URL, init?: RequestInit) => {
      const call = { url: String(url), init: init ?? {} };
      calls.push(call);
      return respond(call);
    }) as typeof fetch;
    return { fn, calls };
  };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

  it("n'envoie le jeton qu'à l'adresse configurée et ne suit aucune redirection", async () => {
    const f = fakeFetch(() => new Response(null, { status: 302, headers: { location: "https://ailleurs.example.test/" } }));
    const api = createHomeAssistantApi({ baseUrl: "http://homeassistant:8123/", token: "t".repeat(30), fetch: f.fn });
    await expect(api.ping()).rejects.toThrow(/redirige/);
    expect(f.calls.map((c) => c.url)).toEqual(["http://homeassistant:8123/api/"]);
    expect(f.calls[0]!.init.redirect).toBe("manual");
  });

  it("jeton refusé : erreur d'accès ; pièces illisibles : carte vide ; action jamais rejouée", async () => {
    const refused = createHomeAssistantApi({ baseUrl: "http://ha", token: "t".repeat(30), fetch: fakeFetch(() => json(401, {})).fn });
    await expect(refused.states()).rejects.toBeInstanceOf(HomeAssistantAuthError);

    const areas = createHomeAssistantApi({ baseUrl: "http://ha", token: "t".repeat(30), fetch: fakeFetch(() => json(400, {})).fn });
    expect((await areas.areas()).size).toBe(0);

    const flaky = fakeFetch(() => json(502, {}));
    const api = createHomeAssistantApi({ baseUrl: "http://ha", token: "t".repeat(30), fetch: flaky.fn });
    await expect(api.callService("light", "turn_on", "light.salon")).rejects.toThrow(/502/);
    expect(flaky.calls).toHaveLength(1);
    expect(JSON.parse(String(flaky.calls[0]!.init.body))).toEqual({ entity_id: "light.salon" });
    await expect(api.states()).rejects.toThrow(/502/);
    expect(flaky.calls).toHaveLength(3);
  });
});

describe("boîtes mail : portées de la réponse automatique", () => {
  it("renouvelle une boîte Outlook avec ses portées accordées (celles du lot 2 si inconnues)", () => {
    expect(microsoftRefreshScope(null)).toBe(
      "offline_access https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.ReadWrite https://graph.microsoft.com/Mail.Send",
    );
    expect(microsoftRefreshScope("https://graph.microsoft.com/Mail.ReadWrite https://graph.microsoft.com/MailboxSettings.ReadWrite")).toBe(
      "offline_access https://graph.microsoft.com/Mail.ReadWrite https://graph.microsoft.com/MailboxSettings.ReadWrite",
    );
  });

  it("sait si la portée est accordée, ou ne sait pas", () => {
    expect(hasGrantedScope(null, "https://graph.microsoft.com/MailboxSettings.ReadWrite")).toBeNull();
    expect(hasGrantedScope("Mail.ReadWrite MailboxSettings.ReadWrite", "https://graph.microsoft.com/MailboxSettings.ReadWrite")).toBe(true);
    expect(hasGrantedScope("https://www.googleapis.com/auth/gmail.modify", "https://www.googleapis.com/auth/gmail.settings.basic")).toBe(
      false,
    );
  });
});
