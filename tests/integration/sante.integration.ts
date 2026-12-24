import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { withTransaction } from "@/lib/db";
import { listLinks } from "@/lib/items/links";
import { getItem } from "@/lib/items/items";
import { listNotifications } from "@/lib/notifications/notifications";
import { setModuleEnabled } from "@/lib/modules/settings";
import { searchItems } from "@/lib/search/search";
import { zonedTimeToInstant } from "@/lib/time";
import { pullCalendars } from "@/domains/calendar/sync";
import { createPerson } from "@/domains/crm/people";
import { GENERIC_TITLES } from "@/domains/health/format";
import { confirmSlot, daySchedule, listIntakeHistory, recordIntake } from "@/domains/health/intakes";
import {
  createAppointment,
  deleteCondition,
  listAppointments,
  listConditions,
  listPractitioners,
  listVaccines,
  removePractitioner,
  saveCondition,
  savePractitioner,
  saveVaccine,
  updateAppointmentNotes,
} from "@/domains/health/records";
import {
  addShoppingItem,
  clearDoneShopping,
  countOpenShopping,
  listFrequentShopping,
  listShopping,
  removeShoppingItem,
  setShoppingDone,
} from "@/domains/health/shopping";
import {
  createTreatment,
  deleteTreatment,
  getTreatment,
  listTreatments,
  restockTreatment,
  updateTreatment,
} from "@/domains/health/treatments";
import { getTask, setTaskStatus } from "@/domains/tasks/tasks";
import { createVaccineTasks, handleLowStock, notifyDueSlots } from "@/automations/health-reminders";
import { morningAppendix } from "@/domains/assistant/briefings";
import { executeTool } from "@/domains/assistant/tools";
import { connectICloud } from "@/connectors/calendar-accounts";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeCalendarServer } from "../support/fake-calendar";

/**
 * Module Santé du lot 3 (ADR 0024) : chiffrement de tout ce qui dit quelque
 * chose, titres génériques, prises et stock, « C'est pris » sans nom, règles
 * (rappels de prise, stock bas, vaccins), rendez-vous dans l'agenda sous un
 * titre neutre, liste de courses.
 *
 * Fil rouge : aucun nom de traitement, de problème de santé ni de motif ne
 * doit apparaître en clair dans la base, le journal, l'audit ou une
 * notification — sauf le nom d'un complément qu'Alex n'a pas marqué discret.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const SECRET_NAMES = ["Somnifère Fictif", "Migraine chronique", "Contrôle tension", "Vaccin Fictif-B", "à jeun le matin"];

/** Tout le contenu de la base qui pourrait trahir quelque chose, en un seul texte. */
async function everythingInClear(): Promise<string> {
  const tables = [
    "items",
    "events",
    "audit_log",
    "notifications",
    "health_treatments",
    "health_conditions",
    "health_vaccines",
    "health_appointments",
    "health_practitioners",
    "health_intakes",
  ];
  const parts = await Promise.all(tables.map(async (t) => JSON.stringify((await db.pool.query(`SELECT * FROM ${t}`)).rows)));
  return parts.join("\n");
}

beforeAll(async () => {
  db = await createTestDatabase("sante");
});

afterAll(async () => {
  await db?.drop();
});

describe("traitements", () => {
  it("chiffre nom et consignes, et donne un titre générique à un médicament", async () => {
    const pill = await createTreatment(
      db.pool,
      keyring,
      { kind: "medication", name: "Somnifère Fictif", details: "à jeun le matin", times: ["21:00"], stock: 10, lowStockThreshold: 3 },
      "owner",
      "2026-12-01",
    );
    expect(pill).toMatchObject({ name: "Somnifère Fictif", details: "à jeun le matin", discreet: true, unit: "comprime", dose: 1 });
    expect((await getItem(db.pool, pill.id))!.title).toBe(GENERIC_TITLES.treatment);
    // Recherche ⌘K : rien.
    expect(await searchItems(db.pool, { q: "Somnifère" })).toEqual([]);
    const raw = (await db.pool.query(`SELECT name_enc, details_enc FROM health_treatments WHERE item_id = $1`, [pill.id])).rows[0];
    expect(JSON.stringify(raw)).not.toMatch(/Somnif|jeun/);
  });

  it("garde le nom d'un complément non discret, et un médicament peut l'être aussi sur demande", async () => {
    const vitamin = await createTreatment(
      db.pool,
      keyring,
      { kind: "supplement", name: "Vitamine D", unit: "goutte", dose: 4, times: ["08:00"], stock: 40, lowStockThreshold: 12 },
      "owner",
      "2026-12-01",
    );
    expect(vitamin.discreet).toBe(false);
    expect((await getItem(db.pool, vitamin.id))!.title).toBe("Vitamine D");
    expect(vitamin.daysLeft).toBe(10);
    const magnesium = await createTreatment(
      db.pool,
      keyring,
      { kind: "supplement", name: "Magnésium", discreet: true, times: ["08:00", "21:00"], weekdays: [0, 2, 4], startsOn: "2026-12-01" },
      "owner",
    );
    expect((await getItem(db.pool, magnesium.id))!.title).toBe(GENERIC_TITLES.treatment);
    // Le rendre visible renomme l'élément ; le journal ne dit que quels champs ont changé.
    const updated = await updateTreatment(db.pool, keyring, magnesium.id, { discreet: false }, "owner");
    expect(updated.discreet).toBe(false);
    expect((await getItem(db.pool, magnesium.id))!.title).toBe("Magnésium");
    await expect(updateTreatment(db.pool, keyring, magnesium.id, { endsOn: "2026-11-01" }, "owner")).rejects.toThrow(/après le début/);
  });

  it("refuse une posologie impossible", async () => {
    await expect(createTreatment(db.pool, keyring, { kind: "supplement", name: "X", times: ["25:00"] }, "owner")).rejects.toThrow();
    await expect(createTreatment(db.pool, keyring, { kind: "supplement", name: "X", dose: 0 }, "owner")).rejects.toThrow();
    await expect(
      createTreatment(db.pool, keyring, { kind: "supplement", name: "X", startsOn: "2026-12-10", endsOn: "2026-12-01" }, "owner"),
    ).rejects.toThrow(/après le début/);
  });
});

describe("prises du jour", () => {
  it("liste les créneaux sans nom tant que le trousseau n'est pas donné", async () => {
    // Jeudi 3 décembre : Magnésium (lun., mer., ven.) n'est pas prévu.
    const anonymous = await daySchedule(db.pool, "2026-12-03");
    expect(anonymous.map((s) => [s.time, s.entries.length, s.pending])).toEqual([
      ["08:00", 1, 1],
      ["21:00", 1, 1],
    ]);
    expect(anonymous.flatMap((s) => s.entries.map((e) => e.name))).toEqual([null, null]);
    expect(anonymous[0]!.at).toEqual(zonedTimeToInstant("2026-12-03", "08:00"));
    const named = await daySchedule(db.pool, "2026-12-04", keyring);
    expect(named.map((s) => [s.time, s.entries.map((e) => `${e.name} · ${e.dose}`)])).toEqual([
      ["08:00", ["Magnésium · 1 comprimé", "Vitamine D · 4 gouttes"]],
      ["21:00", ["Magnésium · 1 comprimé", "Somnifère Fictif · 1 comprimé"]],
    ]);
  });

  it("« C'est pris » confirme tout un créneau, une seule fois, et fait baisser le stock", async () => {
    const vitamin = (await listTreatments(db.pool, keyring)).find((t) => t.name === "Vitamine D")!;
    // Deux appuis simultanés : le stock ne baisse qu'une fois.
    const counts = await Promise.all([
      confirmSlot(db.pool, { date: "2026-12-03", time: "08:00" }, "owner"),
      confirmSlot(db.pool, { date: "2026-12-03", time: "08:00" }, "owner"),
    ]);
    expect(counts.sort()).toEqual([0, 1]);
    expect((await getTreatment(db.pool, keyring, vitamin.id))!.stock).toBe(36);
    expect((await daySchedule(db.pool, "2026-12-03")).find((s) => s.time === "08:00")!.pending).toBe(0);
    // Un seul événement pour le créneau, sans élément ni nom.
    const events = (await db.pool.query(`SELECT item_id, payload FROM events WHERE type = 'health.intake_recorded'`)).rows;
    expect(events).toEqual([{ item_id: null, payload: { status: "taken", count: 1 } }]);
    await expect(confirmSlot(db.pool, { date: "2026-12-03", time: "12:00" }, "owner")).rejects.toThrow(/aucune prise/);
  });

  it("note une prise sautée, rend le stock si on se ravise, et accepte une prise « au besoin »", async () => {
    const pill = (await listTreatments(db.pool, keyring)).find((t) => t.name === "Somnifère Fictif")!;
    const slotAt = zonedTimeToInstant("2026-12-03", "21:00");
    await recordIntake(db.pool, { treatmentId: pill.id, slotAt, status: "taken" }, "owner");
    expect((await getTreatment(db.pool, keyring, pill.id))!.stock).toBe(9);
    await recordIntake(db.pool, { treatmentId: pill.id, slotAt, status: "skipped" }, "owner");
    expect((await getTreatment(db.pool, keyring, pill.id))!.stock).toBe(10);
    // Rejouer la même chose ne change rien.
    await recordIntake(db.pool, { treatmentId: pill.id, slotAt, status: "skipped" }, "owner");
    expect((await getTreatment(db.pool, keyring, pill.id))!.stock).toBe(10);
    await recordIntake(db.pool, { treatmentId: pill.id, status: "taken" }, "owner", new Date("2026-12-03T14:00:00Z"));
    expect((await getTreatment(db.pool, keyring, pill.id))!.stock).toBe(9);
    const history = await listIntakeHistory(db.pool, keyring, 14, new Date("2026-12-04T00:00:00Z"));
    expect(history.filter((h) => h.treatmentId === pill.id).map((h) => [h.status, h.name])).toEqual([
      ["skipped", "Somnifère Fictif"],
      ["taken", "Somnifère Fictif"],
    ]);
    await expect(
      recordIntake(db.pool, { treatmentId: "00000000-0000-4000-8000-000000000000", status: "taken" }, "owner"),
    ).rejects.toThrow();
  });
});

describe("règle « Rappels de prise et stock »", () => {
  it("prévient d'un créneau passé, sans nom, une seule fois, et plus après 3 heures", async () => {
    const at = (time: string) => new Date(zonedTimeToInstant("2026-12-03", time).getTime() + 5 * 60_000);
    // 21 h 05 : le créneau de 21 h a déjà été noté (sauté) ; celui de 8 h est confirmé.
    expect(await notifyDueSlots(db.pool, at("21:00"), "automation:rappels-de-prise", false)).toEqual([]);
    // Le lendemain, 8 h 05 : rappel du créneau de 8 h (Magnésium et Vitamine D).
    const morning = new Date(zonedTimeToInstant("2026-12-04", "08:00").getTime() + 5 * 60_000);
    expect(await notifyDueSlots(db.pool, morning, "automation:rappels-de-prise", true)).toEqual(["08:00"]);
    expect(await notifyDueSlots(db.pool, morning, "automation:rappels-de-prise", false)).toEqual(["08:00"]);
    expect(await notifyDueSlots(db.pool, morning, "automation:rappels-de-prise", false)).toEqual([]);
    const [notice] = await listNotifications(db.pool);
    expect(notice).toMatchObject({ title: "Prises de 8 h : 2 à prendre", href: "/sante/prises", push: true });
    // 11 h 30 : trop tard pour rappeler 8 h.
    const late = new Date(zonedTimeToInstant("2026-12-04", "11:30").getTime());
    expect(await notifyDueSlots(db.pool, late, "automation:rappels-de-prise", false)).toEqual([]);
  });

  it("crée une tâche « Racheter » et une ligne de courses une seule fois par épisode de stock bas", async () => {
    const vitamin = (await listTreatments(db.pool, keyring)).find((t) => t.name === "Vitamine D")!;
    const pill = (await listTreatments(db.pool, keyring)).find((t) => t.name === "Somnifère Fictif")!;
    await updateTreatment(db.pool, keyring, vitamin.id, { stock: 8 }, "owner");
    await updateTreatment(db.pool, keyring, pill.id, { stock: 2 }, "owner");
    expect((await handleLowStock(db.pool, keyring, "automation:rappels-de-prise", true)).sort()).toEqual([vitamin.id, pill.id].sort());
    expect(await countOpenShopping(db.pool)).toBe(0);
    await handleLowStock(db.pool, keyring, "automation:rappels-de-prise", false);

    const tasksFor = async (id: string) =>
      Promise.all(
        (await listLinks(db.pool, id))
          .filter((l) => l.relation === "created_from" && l.item.kind === "task")
          .map(async (l) => (await getTask(db.pool, l.item.id))!),
      );
    const [vitaminTask] = await tasksFor(vitamin.id);
    expect(vitaminTask).toMatchObject({ title: "Racheter : Vitamine D", contextId: "sante" });
    const [pillTask] = await tasksFor(pill.id);
    // Le médicament discret : tâche générique, rien sur la liste de courses.
    expect(pillTask!.title).toBe("Racheter un traitement (voir Santé)");
    expect((await listShopping(db.pool)).map((s) => [s.label, s.addedBy])).toEqual([["Vitamine D", "automation"]]);

    // Alex coche la ligne et la tâche sans mettre le stock à jour : rien ne revient.
    const [line] = await listShopping(db.pool);
    await setShoppingDone(db.pool, line!.id, true, "owner");
    await setTaskStatus(db.pool, vitaminTask!.id, "done", "owner");
    expect(await handleLowStock(db.pool, keyring, "automation:rappels-de-prise", false)).toEqual([]);
    expect(await countOpenShopping(db.pool)).toBe(0);

    // Rachat noté : fin de l'épisode. La prochaine baisse prévient à nouveau.
    await restockTreatment(db.pool, vitamin.id, { quantity: 30 }, "owner");
    expect((await getTreatment(db.pool, keyring, vitamin.id))!.lowStock).toBe(false);
    await updateTreatment(db.pool, keyring, vitamin.id, { stock: 5 }, "owner");
    expect(await handleLowStock(db.pool, keyring, "automation:rappels-de-prise", false)).toEqual([vitamin.id]);
    expect(await tasksFor(vitamin.id)).toHaveLength(2);
    // Décocher l'ancienne ligne ferait un doublon : refusé.
    await expect(setShoppingDone(db.pool, line!.id, false, "owner")).rejects.toThrow(/déjà sur la liste/);
  });

  it("sans le module Tâches, garde seulement la ligne de courses", async () => {
    const zinc = await createTreatment(
      db.pool,
      keyring,
      { kind: "supplement", name: "Zinc", times: ["08:00"], stock: 1, lowStockThreshold: 2 },
      "owner",
    );
    await setModuleEnabled(db.pool, "taches", false, "owner");
    try {
      expect(await handleLowStock(db.pool, keyring, "automation:rappels-de-prise", false)).toEqual([zinc.id]);
      expect((await listLinks(db.pool, zinc.id)).filter((l) => l.item.kind === "task")).toEqual([]);
      expect((await listShopping(db.pool)).some((s) => s.label === "Zinc")).toBe(true);
    } finally {
      await setModuleEnabled(db.pool, "taches", true, "owner");
    }
  });
});

describe("dossier", () => {
  it("chiffre problèmes de santé et vaccins, et prévoit le rappel sans nommer le vaccin", async () => {
    const conditionId = await saveCondition(
      db.pool,
      keyring,
      null,
      { title: "Migraine chronique", notes: "Déclenchée par le manque de sommeil", startedOn: "2025-03-01" },
      "owner",
    );
    expect((await listConditions(db.pool, keyring)).map((c) => [c.title, c.status])).toEqual([["Migraine chronique", "active"]]);
    await saveCondition(db.pool, keyring, conditionId, { title: "Migraine chronique", status: "resolved", endedOn: "2026-06-01" }, "owner");
    expect((await listConditions(db.pool, keyring))[0]).toMatchObject({ status: "resolved", endedOn: "2026-06-01", notes: null });
    expect((await getItem(db.pool, conditionId))!.title).toBe(GENERIC_TITLES.condition);

    const vaccineId = await saveVaccine(
      db.pool,
      keyring,
      null,
      { name: "Vaccin Fictif-B", givenOn: "2016-12-20", nextDueOn: "2026-12-20" },
      "owner",
    );
    await expect(
      saveVaccine(db.pool, keyring, null, { name: "X", givenOn: "2026-01-01", nextDueOn: "2025-01-01" }, "owner"),
    ).rejects.toThrow(/rappel/);
    expect((await listVaccines(db.pool, keyring)).map((v) => v.name)).toEqual(["Vaccin Fictif-B"]);
    expect(await createVaccineTasks(db.pool, "2026-11-01", "automation:rappels-vaccins", false)).toEqual([]);
    expect(await createVaccineTasks(db.pool, "2026-12-03", "automation:rappels-vaccins", false)).toEqual([vaccineId]);
    expect(await createVaccineTasks(db.pool, "2026-12-04", "automation:rappels-vaccins", false)).toEqual([]);
    const task = (await listLinks(db.pool, vaccineId)).find((l) => l.item.kind === "task")!;
    expect(await getTask(db.pool, task.item.id)).toMatchObject({ title: "Rappel de vaccin à prévoir (voir Santé)", dueOn: "2026-12-20" });
  });

  it("relie un soignant du CRM, et met un rendez-vous dans l'agenda sous un titre neutre", async () => {
    const doctor = await createPerson(db.pool, { givenName: "Claire", familyName: "Exemple", inICloud: false }, "owner");
    await savePractitioner(db.pool, keyring, { personId: doctor.id, specialty: "Neurologie" }, "owner");
    expect(await listPractitioners(db.pool, keyring)).toEqual([{ personId: doctor.id, name: "Claire Exemple", specialty: "Neurologie" }]);
    await expect(savePractitioner(db.pool, keyring, { personId: "00000000-0000-4000-8000-000000000000" }, "owner")).rejects.toThrow(
      /introuvable/,
    );

    // Sans agenda branché, un rendez-vous « dans l'agenda » est refusé proprement…
    await expect(
      createAppointment(db.pool, keyring, { date: "2026-12-15", time: "10:30", calendarTitle: "Rendez-vous" }, "owner"),
    ).rejects.toThrow(/Apple Calendar/);
    // …puis accepté une fois l'agenda branché.
    const calendar = new FakeCalendarServer();
    calendar.addCalendar("home", "Calendrier");
    await connectICloud(
      db.pool,
      keyring,
      { username: "alex@example.test", password: "abcd-efgh-ijkl-mnop" },
      "owner",
      {},
      async () => calendar,
    );
    await withTransaction(db.pool, (client) => pullCalendars(client, "icloud", calendar, { actor: "connector:icloud" }));
    const id = await createAppointment(
      db.pool,
      keyring,
      { date: "2026-12-15", time: "10:30", practitionerId: doctor.id, reason: "Contrôle tension", calendarTitle: "Rendez-vous" },
      "owner",
    );
    const [appointment] = await listAppointments(db.pool, keyring);
    expect(appointment).toMatchObject({ id, reason: "Contrôle tension", practitioner: { id: doctor.id, name: "Claire Exemple" } });
    expect((await getItem(db.pool, appointment!.eventId!))!.title).toBe("Rendez-vous");
    const outbox = (await db.pool.query(`SELECT ics FROM calendar_outbox`)).rows.map((r) => r.ics as string).join("\n");
    expect(outbox).toContain("SUMMARY:Rendez-vous");
    expect(outbox).not.toMatch(/tension|Neurolog/);
    await updateAppointmentNotes(db.pool, keyring, id, { reason: "Contrôle tension", notes: "Tout va bien" }, "owner");
    expect((await listAppointments(db.pool, keyring))[0]!.notes).toBe("Tout va bien");

    await removePractitioner(db.pool, doctor.id, "owner");
    expect(await listPractitioners(db.pool, keyring)).toEqual([]);
  });

  it("supprime en le notant au journal d'audit, sans nom", async () => {
    const [condition] = await listConditions(db.pool, keyring);
    await deleteCondition(db.pool, condition!.id, "owner", { ipAddress: "127.0.0.1" });
    expect(await listConditions(db.pool, keyring)).toEqual([]);
    const pill = (await listTreatments(db.pool, keyring)).find((t) => t.name === "Somnifère Fictif")!;
    await deleteTreatment(db.pool, pill.id, "owner");
    expect((await listTreatments(db.pool, keyring, { includeInactive: true })).some((t) => t.id === pill.id)).toBe(false);
    // Plus de créneau pour un traitement supprimé.
    expect((await daySchedule(db.pool, "2026-12-05", keyring)).flatMap((s) => s.entries.map((e) => e.name))).not.toContain(
      "Somnifère Fictif",
    );
    const audits = (await db.pool.query(`SELECT action, details FROM audit_log WHERE action = 'health.record_deleted' ORDER BY id`)).rows;
    expect(audits).toEqual([
      { action: "health.record_deleted", details: { kind: "condition" } },
      { action: "health.record_deleted", details: { kind: "treatment" } },
    ]);
  });

  it("ne laisse rien en clair : base, journal, audit, notifications", async () => {
    const dump = await everythingInClear();
    for (const name of SECRET_NAMES) expect(dump).not.toContain(name);
    expect(dump).not.toContain("Neurologie");
    expect(dump).not.toContain("Tout va bien");
  });
});

describe("hors de la zone santé", () => {
  it("le briefing du matin donne les heures de prise, jamais les noms, sans passer par Claude", async () => {
    const lines = await morningAppendix(db.pool, "2026-12-04");
    expect(lines[0]).toMatch(/^Prises du jour : 8 h, 21 h \(\d+ prises\)\.$/);
    expect(lines.join("\n")).not.toMatch(/Vitamine|Magnésium|Somnifère/);
  });

  it("la recherche de l'assistant ne rend jamais un élément de la zone santé", async () => {
    const ctx = {
      pool: db.pool,
      conversationId: "00000000-0000-4000-8000-000000000000",
      channel: "web" as const,
      tainted: false,
      now: new Date(),
    };
    // Un complément non discret : seules ses tâches « Racheter » (hors zone santé, par choix d'Alex) sortent.
    const vitamin = (await executeTool("chercher", { texte: "Vitamine" }, ctx)).content;
    expect(vitamin).toContain("task : Racheter : Vitamine D");
    expect(vitamin).not.toContain("health_record");
    // Un médicament discret : rien, nulle part.
    expect((await executeTool("chercher", { texte: "Somnifère" }, ctx)).content).toBe("Aucun résultat.");
    expect((await executeTool("chercher", { texte: "Traitement" }, ctx)).content).not.toContain("health_record");
  });
});

describe("liste de courses", () => {
  it("ajoute, coche, retire et vide ce qui est coché", async () => {
    await clearDoneShopping(db.pool, "owner");
    const bread = await addShoppingItem(db.pool, { label: "Pain", quantity: "2" }, "owner");
    const milk = await addShoppingItem(db.pool, { label: "Lait", quantity: "" }, "owner");
    expect(milk.quantity).toBeNull();
    await setShoppingDone(db.pool, bread.id, true, "owner");
    expect((await listShopping(db.pool)).find((s) => s.id === bread.id)!.done).toBe(true);
    await setShoppingDone(db.pool, bread.id, false, "owner");
    await setShoppingDone(db.pool, bread.id, true, "owner");
    expect(await clearDoneShopping(db.pool, "owner")).toBe(1);
    await removeShoppingItem(db.pool, milk.id, "owner");
    expect((await listShopping(db.pool)).map((s) => s.label)).not.toContain("Lait");
    await expect(removeShoppingItem(db.pool, milk.id, "owner")).rejects.toThrow();
    await expect(addShoppingItem(db.pool, { label: "  " }, "owner")).rejects.toThrow();
  });

  it("range par rayon : deviné d'après le nom, ou choisi à l'ajout", async () => {
    const guessed = await addShoppingItem(db.pool, { label: "Bananes (rayons)" }, "owner");
    const chosen = await addShoppingItem(db.pool, { label: "Bananes séchées (rayons)", aisle: "epicerie" }, "owner");
    expect(guessed.aisle).toBe("fruits-legumes");
    expect(chosen.aisle).toBe("epicerie");
    expect(guessed.inBasket).toBe(false);
    await setShoppingDone(db.pool, guessed.id, true, "owner");
    expect((await listShopping(db.pool)).find((s) => s.id === guessed.id)!.inBasket).toBe(true);
    await expect(addShoppingItem(db.pool, { label: "Clous", aisle: "bricolage" as never }, "owner")).rejects.toThrow();
    await removeShoppingItem(db.pool, guessed.id, "owner");
    await removeShoppingItem(db.pool, chosen.id, "owner");
  });

  it("« souvent achetés » : compte les achats cochés, pas les rachats de la règle de stock, et oublie ce qui est déjà sur la liste", async () => {
    const buy = async (label: string, aisle?: "frais") => {
      const item = await addShoppingItem(db.pool, { label, aisle }, "owner");
      await setShoppingDone(db.pool, item.id, true, "owner");
      return item;
    };
    await buy("Œufs (souvent)", "frais");
    const second = await buy("oeufs (SOUVENT)");
    await buy("Riz (souvent)");
    // Une seule fois : pas encore « souvent ».
    let frequent = await listFrequentShopping(db.pool, 50);
    expect(frequent.find((f) => f.label === "oeufs (SOUVENT)")).toMatchObject({ times: 2, aisle: "frais" });
    expect(frequent.some((f) => f.label === "Riz (souvent)")).toBe(false);
    // Cocher une ligne déjà cochée ne compte pas un achat de plus ; la décocher en retire un.
    await setShoppingDone(db.pool, second.id, true, "owner");
    expect((await listFrequentShopping(db.pool, 50)).find((f) => f.label === "oeufs (SOUVENT)")!.times).toBe(2);
    await setShoppingDone(db.pool, second.id, false, "owner");
    // Décochée, elle est de nouveau à acheter : elle n'est plus proposée, et son compte est retombé à 1.
    frequent = await listFrequentShopping(db.pool, 50);
    expect(frequent.some((f) => f.label.toLowerCase().startsWith("oeufs"))).toBe(false);
    expect(
      (await db.pool.query<{ times: number }>("SELECT times FROM shopping_history WHERE label_key = 'oeufs souvent'")).rows[0]!.times,
    ).toBe(1);
    await setShoppingDone(db.pool, second.id, true, "owner");
    // Vider les cochés garde la mémoire.
    await clearDoneShopping(db.pool, "owner");
    expect((await listFrequentShopping(db.pool, 50)).some((f) => f.label === "oeufs (SOUVENT)")).toBe(true);
    // Rien de ce que la règle de stock a posé (nom venu de la santé) n'entre dans la mémoire.
    const names = (await db.pool.query<{ label: string }>("SELECT label FROM shopping_history")).rows.map((r) => r.label);
    expect(names).not.toContain("Vitamine D");
    expect(names).not.toContain("Zinc");
  });
});
