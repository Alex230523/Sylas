import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { listNotifications } from "@/lib/notifications/notifications";
import { addDays, localDate } from "@/lib/time";
import { homesteadMaintenance } from "@/automations/homestead-maintenance";
import { getTask, setTaskStatus } from "@/domains/tasks/tasks";
import { getSpace, listSpaces } from "@/domains/homestead/spaces";
import { createPlant } from "@/domains/homestead/plants";
import {
  addLevel,
  addStandardSteps,
  archivePart,
  createPart,
  getPart,
  getRelief,
  getTerrain,
  listParts,
  removeLevel,
  restorePart,
  saveRelief,
  savePanes,
  spaceSteps,
  updatePart,
  updateTerrain,
} from "@/domains/homestead/plan";
import { createFlow, createHeatOption, createLine, listLines, removeLine, updateHeatOption } from "@/domains/homestead/plan-networks";
import { createMaintenance, getMaintenance, listMaintenance, markMaintenanceDone } from "@/domains/homestead/maintenance";
import { loadPlanView } from "@/domains/homestead/plan-view";
import { flatRelief, rotateAround } from "@/domains/homestead/plan-geometry";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Lot 10 (ADR 0037) contre une vraie base : terrain et relief, parties et
 * niveaux, espaces et étapes créés au passage, archivage, lignes et flux,
 * fenêtres retenues, règles d'entretien (calendrier, capteur, geste refusé),
 * vue complète. Données fictives.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();

beforeAll(async () => {
  db = await createTestDatabase("homestead_plan");
});

afterAll(async () => {
  await db?.drop();
});

describe("terrain et relief", () => {
  it("part d'un rectangle de 64 × 44 m, puis prend une taille, une position et des contours", async () => {
    expect(await getTerrain(db.pool)).toMatchObject({ width: 64, depth: 44, outline: null, latitude: null, reliefStep: 2 });
    await updateTerrain(db.pool, { width: 40, depth: 30, latitude: 38.72, longitude: -9.14, northDeg: 10 }, "owner");
    expect(await getTerrain(db.pool)).toMatchObject({ width: 40, depth: 30, latitude: 38.72, longitude: -9.14, northDeg: 10 });
    await expect(updateTerrain(db.pool, { latitude: 10 }, "owner")).rejects.toThrow();
  });

  it("refuse un relief de la mauvaise taille et range un relief plat comme « pas de relief »", async () => {
    await expect(saveRelief(db.pool, [[0, 0]], "owner")).rejects.toThrow(/rangées/);
    const relief = flatRelief(40, 30, 2);
    await saveRelief(db.pool, relief, "owner");
    expect(await getRelief(db.pool)).toBeNull();
    relief[3]![4] = 120;
    await saveRelief(db.pool, relief, "owner");
    expect((await getRelief(db.pool))![3]![4]).toBe(120);
    // Agrandir le terrain agrandit le relief, sans perdre ce qui était modelé.
    await updateTerrain(db.pool, { width: 50 }, "owner");
    const resized = (await getRelief(db.pool))!;
    expect(resized[0]!.length).toBe(26);
    expect(resized[3]![4]).toBe(120);
    expect((await listEvents(db.pool, { type: "homestead.plan_changed" })).length).toBeGreaterThanOrEqual(3);
  });
});

describe("parties, niveaux et pièces", () => {
  let maison: string;

  it("pose un bâtiment planifié : espace créé, rez-de-chaussée, étapes types", async () => {
    maison = await createPart(
      db.pool,
      { kind: "building", name: "Maison principale", x: 10, y: 8, w: 16, d: 10, h: 3, steps: true },
      "owner",
    );
    const part = (await getPart(db.pool, maison))!;
    expect(part).toMatchObject({ kind: "building", roof: "gable", material: "render", h: 3 });
    expect(part.levels).toEqual([{ level: 0, name: "Rez-de-chaussée", heightM: 3 }]);
    expect(part.space).toMatchObject({ status: "idea", phase: 1, zones: ["maison"] });
    const steps = await spaceSteps(db.pool, part.spaceId!);
    expect(steps.map((t) => t.title)).toEqual(expect.arrayContaining(["Urbanisme et permis — Maison principale"]));
    expect(steps).toHaveLength(6);
    // Pas deux fois les mêmes étapes.
    expect(await addStandardSteps(db.pool, part.spaceId!, "Maison principale", "owner")).toBe(0);
  });

  it("refuse une partie qui dépasse du terrain", async () => {
    await expect(createPart(db.pool, { kind: "kiosk", name: "Kiosque", x: 48, y: 5 }, "owner")).rejects.toThrow(/dépasse/);
  });

  it("ajoute un étage et un sous-sol, et la hauteur suit", async () => {
    expect(await addLevel(db.pool, maison, "up", "owner")).toBe(1);
    expect(await addLevel(db.pool, maison, "down", "owner")).toBe(-1);
    const part = (await getPart(db.pool, maison))!;
    expect(part.levels.map((l) => l.level)).toEqual([1, 0, -1]);
    expect(part.h).toBeCloseTo(5.8);
    await expect(removeLevel(db.pool, maison, 0, "owner")).rejects.toThrow(/rez-de-chaussée/);
  });

  it("une pièce va dans un niveau qui existe ; on n'enlève pas un niveau qui a des pièces", async () => {
    const cuisine = await createPart(
      db.pool,
      { kind: "room", name: "Cuisine", parentId: maison, level: 0, x: 20, y: 8, w: 6, d: 5, h: 3 },
      "owner",
    );
    await createPart(db.pool, { kind: "room", name: "Chambre", parentId: maison, level: 1, x: 10, y: 8, w: 5, d: 4 }, "owner");
    await expect(createPart(db.pool, { kind: "room", name: "Grenier", parentId: maison, level: 3, x: 10, y: 8 }, "owner")).rejects.toThrow(
      /niveau/,
    );
    await expect(removeLevel(db.pool, maison, 1, "owner")).rejects.toThrow(/pièces/);
    // Déplacer le bâtiment emporte ses pièces.
    await updatePart(db.pool, maison, { x: 12 }, "owner");
    expect((await getPart(db.pool, cuisine))!.x).toBe(22);
  });

  it("renommer une partie planifiée renomme son espace", async () => {
    await updatePart(db.pool, maison, { name: "Grande maison" }, "owner");
    const part = (await getPart(db.pool, maison))!;
    expect((await getSpace(db.pool, part.spaceId!))!.name).toBe("Grande maison");
  });

  it("une petite partie ne se planifie pas d'office ; un espace existant peut être relié", async () => {
    const fontaine = await createPart(db.pool, { kind: "fountain", name: "Fontaine", x: 30, y: 20 }, "owner");
    expect((await getPart(db.pool, fontaine))!.spaceId).toBeNull();
    const bac = await createPart(db.pool, { kind: "garden_bed", name: "Bac 1", x: 2, y: 22 }, "owner");
    const bacSpace = (await getPart(db.pool, bac))!.spaceId!;
    await expect(createPart(db.pool, { kind: "pond", name: "Bassin", x: 35, y: 22, spaceId: bacSpace }, "owner")).rejects.toThrow(
      /déjà relié/,
    );
    await createPlant(db.pool, { name: "Tomate (test)", status: "planted", spaceId: bacSpace, harvestMonths: [8] }, "owner");
    const view = await loadPlanView(db.pool);
    expect(view.plants[bacSpace]!.map((p) => p.name)).toEqual(["Tomate (test)"]);
  });

  it("enlever archive la partie et ses pièces, sans toucher à l'espace ; on peut la remettre", async () => {
    const before = (await listSpaces(db.pool)).length;
    await archivePart(db.pool, maison, "owner");
    expect((await listParts(db.pool)).some((p) => p.id === maison || p.parentId === maison)).toBe(false);
    expect((await listSpaces(db.pool)).length).toBe(before);
    expect((await loadPlanView(db.pool)).archived.map((a) => a.name)).toContain("Grande maison");
    await restorePart(db.pool, maison, "owner");
    expect((await listParts(db.pool)).filter((p) => p.parentId === maison)).toHaveLength(2);
    const events = await listEvents(db.pool, { type: "homestead.part_changed" });
    expect(events.map((e) => (e.payload as { action: string }).action)).toEqual(
      expect.arrayContaining(["archived", "restored", "level_added"]),
    );
    expect(JSON.stringify(events.map((e) => e.payload))).not.toContain("maison");
  });

  it("une pièce retirée seule se remet seule ; celles d'un bâtiment retiré reviennent avec lui", async () => {
    const chambre = (await listParts(db.pool)).find((p) => p.name === "Chambre")!;
    await archivePart(db.pool, chambre.id, "owner");
    expect((await loadPlanView(db.pool)).archived.map((a) => a.name)).toEqual(["Chambre"]);
    await restorePart(db.pool, chambre.id, "owner");
    await archivePart(db.pool, maison, "owner");
    expect((await loadPlanView(db.pool)).archived.map((a) => a.name)).toEqual(["Grande maison"]);
    await expect(restorePart(db.pool, chambre.id, "owner")).rejects.toThrow(/bâtiment/);
    await restorePart(db.pool, maison, "owner");
    expect((await loadPlanView(db.pool)).archived).toEqual([]);
  });

  it("tourner un bâtiment fait tourner ses pièces et leurs meubles autour de son centre, et revenir les remet en place", async () => {
    const before = (await getPart(db.pool, maison))!;
    const salon = await createPart(
      db.pool,
      { kind: "room", name: "Salon", parentId: maison, level: 0, x: before.x + 1, y: before.y + 1, w: 4, d: 3 },
      "owner",
    );
    const meuble = await createPart(
      db.pool,
      { kind: "furniture", name: "Bibliothèque", parentId: salon, x: before.x + 1.2, y: before.y + 1.2, w: 1, d: 0.4 },
      "owner",
    );
    const room0 = (await getPart(db.pool, salon))!;
    await updatePart(db.pool, maison, { rotation: 90 }, "owner");
    const pivot: [number, number] = [before.x + before.w / 2, before.y + before.d / 2];
    const room = (await getPart(db.pool, salon))!;
    expect({ x: room.x, y: room.y, rotation: room.rotation }).toEqual(
      (({ x, y, rotation }) => ({ x, y, rotation }))(rotateAround({ ...room0, rotation: 0 }, pivot, 90)),
    );
    expect((await getPart(db.pool, meuble))!.rotation).toBe(90);
    // Tourner la pièce seule fait tourner son meuble, pas le bâtiment.
    await updatePart(db.pool, salon, { rotation: 100 }, "owner");
    expect((await getPart(db.pool, meuble))!.rotation).toBe(100);
    expect((await getPart(db.pool, maison))!.rotation).toBe(90);
    await updatePart(db.pool, salon, { rotation: 90 }, "owner");
    await updatePart(db.pool, maison, { rotation: 0 }, "owner");
    const back = (await getPart(db.pool, salon))!;
    expect({ x: back.x, y: back.y, rotation: back.rotation }).toEqual({ x: room0.x, y: room0.y, rotation: 0 });
    expect((await getPart(db.pool, meuble))!.rotation).toBe(0);
    await archivePart(db.pool, salon, "owner");
  });

  it("retient la place des fenêtres d'une partie", async () => {
    await savePanes(db.pool, maison, [
      { pane: "overview", x: 20, y: 30 },
      { pane: "energy", x: 900, y: 40, hidden: true },
    ]);
    await savePanes(db.pool, maison, [{ pane: "overview", x: 25, y: 35 }]);
    const view = await loadPlanView(db.pool);
    expect(view.panes[maison]).toEqual(
      expect.arrayContaining([
        { pane: "overview", x: 25, y: 35, hidden: false },
        { pane: "energy", x: 900, y: 40, hidden: true },
      ]),
    );
  });
});

describe("réseaux", () => {
  it("trace des lignes : le réseau suit la sorte de ligne", async () => {
    const id = await createLine(
      db.pool,
      {
        kind: "rigole",
        points: [
          [5, 5],
          [10, 5],
          [10, 12],
        ],
      },
      "owner",
    );
    expect((await listLines(db.pool)).find((l) => l.id === id)).toMatchObject({ network: "water", kind: "rigole" });
    await removeLine(db.pool, id, "owner");
    expect((await listLines(db.pool)).some((l) => l.id === id)).toBe(false);
  });

  it("additionne les flux estimés dans la vue et compare les chauffages", async () => {
    const parts = await listParts(db.pool);
    const maison = parts.find((p) => p.kind === "building")!;
    const panneaux = await createPart(db.pool, { kind: "solar", name: "Panneaux", x: 30, y: 25, w: 8, d: 3 }, "owner");
    await createFlow(db.pool, { partId: maison.id, network: "power", direction: "consume", name: "Maison", perDay: 12 }, "owner");
    await createFlow(db.pool, { partId: panneaux, network: "power", direction: "produce", name: "Toit", perDay: 20 }, "owner");
    await expect(
      createFlow(db.pool, { partId: panneaux, network: "power", direction: "produce", name: "x", capacity: 5 }, "owner"),
    ).rejects.toThrow();
    const bois = await createHeatOption(db.pool, { kind: "wood_stove", name: "Poêle", install: 4000 }, "owner");
    await createHeatOption(db.pool, { kind: "heat_pump", name: "PAC", install: 12000 }, "owner");
    await updateHeatOption(db.pool, bois, { chosen: true }, "owner");
    const view = await loadPlanView(db.pool);
    expect(view.flows).toHaveLength(2);
    expect(view.heat.estimated).toBe(true);
    expect(view.heat.heatedM2).toBe(16 * 10 * 2);
    expect(view.heat.needKwh).toBe(16 * 10 * 2 * 60);
    expect(view.heat.options.find((o) => o.chosen)!.name).toBe("Poêle");
    expect(view.heat.comparison).toHaveLength(2);
  });
});

describe("entretien", () => {
  let piscine: string;

  beforeAll(async () => {
    piscine = await createPart(db.pool, { kind: "pool", name: "Piscine naturelle", x: 2, y: 2, w: 8, d: 5 }, "owner");
    await db.pool.query(
      `INSERT INTO home_entities (entity_id, domain, name, area, state, attributes) VALUES
        ('sensor.piscine_ph', 'sensor', 'pH piscine', 'Jardin', '7.3', '{}'),
        ('lock.porte', 'lock', 'Porte', 'Entrée', 'locked', '{}'),
        ('switch.appoint', 'switch', 'Appoint piscine', 'Jardin', 'off', '{}')`,
    );
  });

  it("liste les compteurs de Home Assistant à relier, ceux qui mesurent un réseau d'abord", async () => {
    await db.pool.query(
      `INSERT INTO home_entities (entity_id, domain, name, area, state, attributes) VALUES
        ('sensor.compteur_eau', 'sensor', 'Compteur d''eau', NULL, '12.5', '{"unit": "m³"}'),
        ('sensor.temperature_serre', 'sensor', 'Température serre', 'Jardin', '18', '{"unit": "°C"}')`,
    );
    const meters = (await loadPlanView(db.pool)).meters;
    expect(meters.map((m) => [m.entityId, m.network])).toEqual([
      ["sensor.compteur_eau", "water"],
      ["sensor.temperature_serre", null],
    ]);
    await db.pool.query(`DELETE FROM home_entities WHERE entity_id IN ('sensor.compteur_eau', 'sensor.temperature_serre')`);
  });

  it("refuse un geste sur une serrure, accepte un interrupteur", async () => {
    await expect(
      createMaintenance(
        db.pool,
        {
          partId: piscine,
          title: "Ouvrir",
          trigger: "sensor",
          entityId: "sensor.piscine_ph",
          minValue: 7,
          action: "service",
          service: "lock.unlock",
          targetEntity: "lock.porte",
        },
        "owner",
      ),
    ).rejects.toThrow(/serrures/);
    await createMaintenance(
      db.pool,
      {
        partId: piscine,
        title: "Appoint",
        trigger: "sensor",
        entityId: "sensor.piscine_ph",
        maxValue: 9,
        action: "service",
        service: "switch.turn_on",
        targetEntity: "switch.appoint",
      },
      "owner",
    );
  });

  it("au calendrier : une tâche quand c'est dû, puis plus rien tant qu'elle est ouverte ; la fermer note la date", async () => {
    const id = await createMaintenance(db.pool, { partId: piscine, title: "Vider le skimmer", trigger: "calendar", everyDays: 7 }, "owner");
    const first = await homesteadMaintenance(db.pool, keyring, "automation:entretien-homestead", today, false);
    expect(first.tasks).toContain("Vider le skimmer");
    const rule = (await getMaintenance(db.pool, id))!;
    expect((await getTask(db.pool, rule.taskId!))!.title).toBe("Vider le skimmer — Piscine naturelle");
    const second = await homesteadMaintenance(db.pool, keyring, "automation:entretien-homestead", today, false);
    expect(second.tasks).not.toContain("Vider le skimmer");
    await setTaskStatus(db.pool, rule.taskId!, "done", "owner");
    await homesteadMaintenance(db.pool, keyring, "automation:entretien-homestead", today, false);
    const after = (await getMaintenance(db.pool, id))!;
    expect(after.lastDoneOn).toBe(today);
    expect(after.taskId).toBeNull();
    // Une semaine plus tard, c'est à nouveau dû.
    const later = await homesteadMaintenance(db.pool, keyring, "automation:entretien-homestead", addDays(today, 7), true);
    expect(later.planned).toContain("Vider le skimmer — Piscine naturelle");
  });

  it("sur capteur : agit au passage hors limites, une seule fois, puis se réarme", async () => {
    const id = await createMaintenance(
      db.pool,
      {
        partId: piscine,
        title: "Corriger le pH",
        trigger: "sensor",
        entityId: "sensor.piscine_ph",
        minValue: 7,
        maxValue: 7.6,
        action: "notify",
      },
      "owner",
    );
    let run = await homesteadMaintenance(db.pool, keyring, "automation:entretien-homestead", today, false);
    expect(run.notified).toBe(0);
    await db.pool.query(`UPDATE home_entities SET state = '6.8' WHERE entity_id = 'sensor.piscine_ph'`);
    run = await homesteadMaintenance(db.pool, keyring, "automation:entretien-homestead", today, false);
    expect(run.notified).toBe(1);
    expect((await getMaintenance(db.pool, id))!.inAlarm).toBe(true);
    const notes = await listNotifications(db.pool, { unreadOnly: true });
    const note = notes.find((n) => n.title === "Entretien : Corriger le pH")!;
    expect(note.body).not.toContain("6.8");
    run = await homesteadMaintenance(db.pool, keyring, "automation:entretien-homestead", today, false);
    expect(run.notified).toBe(0);
    await db.pool.query(`UPDATE home_entities SET state = 'unavailable' WHERE entity_id = 'sensor.piscine_ph'`);
    await homesteadMaintenance(db.pool, keyring, "automation:entretien-homestead", today, false);
    expect((await getMaintenance(db.pool, id))!.inAlarm).toBe(true);
    await db.pool.query(`UPDATE home_entities SET state = '7.2' WHERE entity_id = 'sensor.piscine_ph'`);
    await homesteadMaintenance(db.pool, keyring, "automation:entretien-homestead", today, false);
    expect((await getMaintenance(db.pool, id))!.inAlarm).toBe(false);
    const view = await loadPlanView(db.pool);
    expect(view.rules.find((r) => r.id === id)).toMatchObject({ value: "7.2" });
  });

  it("« c'est fait » note la date du jour", async () => {
    const [rule] = (await listMaintenance(db.pool)).filter((r) => r.trigger === "calendar");
    await markMaintenanceDone(db.pool, rule!.id, "owner", today);
    expect((await getMaintenance(db.pool, rule!.id))!.lastDoneOn).toBe(today);
    const due = (await listEvents(db.pool, { type: "homestead.maintenance_due" })).map((e) => e.payload);
    expect(due).toEqual(
      expect.arrayContaining([
        { trigger: "calendar", action: "task" },
        { trigger: "sensor", action: "notify" },
      ]),
    );
  });
});
