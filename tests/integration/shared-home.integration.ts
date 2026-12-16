import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectHomeAssistant, runHomeService } from "@/connectors/home-accounts";
import { getEntity } from "@/domains/home/entities";
import { sharedHome } from "@/domains/home/shared-home";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FAKE_HA_TOKEN, FakeHomeAssistant } from "../support/fake-home-assistant";

/**
 * L'espace « Maison » des proches (lot 16) contre une vraie base et un faux
 * Home Assistant : ce qu'un proche voit, ce qu'il pilote, et tout ce qui
 * reste à Alex (serrure, alarme, garage, fenêtres, scènes).
 */
let db: TestDatabase;
let ha: FakeHomeAssistant;
const keyring = parseKeyring(`test:${generateKey()}`);
const member = "member:camille" as const;

beforeAll(async () => {
  db = await createTestDatabase("shared_home");
  ha = await new FakeHomeAssistant().start();
  await connectHomeAssistant(db.pool, keyring, { baseUrl: ha.url, token: FAKE_HA_TOKEN }, "owner");
});
afterAll(async () => {
  await ha?.stop();
  await db?.drop();
});

describe("ce qu'un proche voit", () => {
  it("lumières, prises, chauffage, volets et températures ; jamais serrure, alarme, garage, fenêtre, scène ni compteur", async () => {
    const home = await sharedHome(db.pool);
    const ids = home.rooms.flatMap((r) => r.devices.map((d) => d.entityId)).sort();
    expect(ids).toEqual(["climate.salon", "cover.volet_salon", "light.cuisine", "light.salon", "switch.cafetiere"]);
    expect(home.rooms.flatMap((r) => r.devices).every((d) => d.refusal === null)).toBe(true);
    expect(home.sensors.map((s) => s.name)).toEqual(["Température bureau"]);
    const text = JSON.stringify(home);
    for (const hidden of ["lock.", "alarm", "garage", "Fenêtre", "scene.", "Compteur"]) expect(text).not.toContain(hidden);
  });
});

describe("ce qu'un proche pilote", () => {
  it("allume une lumière, au nom du proche", async () => {
    await runHomeService(db.pool, keyring, { entityId: "light.salon", service: "turn_on", data: { brightness_pct: 30 } }, member, "member");
    expect(await getEntity(db.pool, "light.salon")).toMatchObject({ state: "on" });
    const events = await listEvents(db.pool, { type: "home.action" });
    expect(events.map((e) => [e.actor, e.payload])).toContainEqual([member, { domain: "light", service: "turn_on", source: "member" }]);
  });

  it("refuse une scène, une serrure, l'alarme, le garage et un capteur, sans rien demander à Home Assistant", async () => {
    const before = ha.calls.length;
    for (const [entityId, service] of [
      ["scene.soiree_film", "turn_on"],
      ["lock.porte_entree", "unlock"],
      ["alarm_control_panel.maison", "turn_off"],
      ["cover.garage", "open_cover"],
      ["sensor.temperature_bureau", "turn_on"],
    ] as const) {
      await expect(runHomeService(db.pool, keyring, { entityId, service }, member, "member")).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(ha.calls.length).toBe(before);
    // Alex garde ses scènes.
    await runHomeService(db.pool, keyring, { entityId: "scene.soiree_film", service: "turn_on" }, "owner", "alex");
    expect(ha.calls.length).toBe(before + 1);
  });
});
