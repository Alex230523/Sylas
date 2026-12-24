import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { setModuleEnabled } from "@/lib/modules/settings";
import { listNotifications } from "@/lib/notifications/notifications";
import { processAutomationEvents, startAutomations, testAutomation, type EngineDeps } from "@/automations/engine";
import { backlogReminder, departureReminders, returnReminders } from "@/automations/travel-reminders";
import { createPerson } from "@/domains/crm/people";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Automatisations de l'atlas (lot 8) contre une vraie base : chaque rappel
 * une seule fois, sans titre ni nom dans la notification, rien à blanc.
 * Voyages, lieux et personnes fictifs.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const mac = { kind: "token", scope: "voyages", tokenId: "00000000-0000-4000-8000-000000000002" } as const;
const TODAY = "2026-12-24";
const deps: EngineDeps = { ai: { keyring: parseKeyring(`test:${generateKey()}`), env: {} } };
const HEADER =
  "Name,ISO Code,Local Country,Alias,State Short Name,State Long Name,Parent,Latitude,Longitude,Is Wishlisted,Distance From Home (in meters),# of Visits,# of Saved Places,# of Wishlisted Places,Description";
const pins = (rows: [string, string, number][]) => ({
  name: "userPins.csv",
  text: [
    HEADER,
    "",
    ...rows.map(([n, iso, lat]) => `"${n}","${iso}","Pays fictif","","","","","${lat}","10.5","false","1000.5","0","0","0",""`),
    "",
  ].join("\n"),
});
const address = (city: string, country: string) => ({
  label: "perso",
  street: "Rue Fictive 1",
  postalCode: null,
  city,
  region: null,
  country,
  countryCode: null,
});
const notes = async () =>
  (await listNotifications(db.pool, { limit: 50 })).map((n) => ({ title: n.title, body: n.body, href: n.href, source: n.source }));
const SECRETS = /Escapade secrète|Retour discret|Portville|Ada|Fictive|Cap Inventé/;

async function trip(title: string, startsOn: string, endsOn: string, countryCode: string) {
  const { id } = await runAction(db.pool, owner, "travel.trip.create", { title, startsOn, endsOn });
  await runAction(db.pool, owner, "travel.stop.add", {
    tripId: id,
    stop: { place: { name: "Portville", kind: "city", city: "Portville", countryCode, latitude: 38.7, longitude: -9.1 } },
  });
  return id;
}

beforeAll(async () => {
  db = await createTestDatabase("atlas_rappels");
  await startAutomations(db.pool);
});
afterAll(async () => {
  await db?.drop();
});

describe("avant un départ", () => {
  let leaving = "";

  it("personne du carnet sur la route : aucun rappel, rien de retenu", async () => {
    leaving = await trip("Escapade secrète", "2026-12-28", "2027-01-03", "PT");
    await trip("Trop loin", "2027-03-01", "2027-03-05", "PT");
    expect((await departureReminders(db.pool, "automation:atlas-avant-depart", TODAY, false)).notified).toEqual([]);
    expect(await notes()).toEqual([]);
  });

  it("une personne y vit : dit une fois, avec un nombre, sans titre ni nom ; à blanc, rien n'est écrit", async () => {
    await createPerson(
      db.pool,
      { givenName: "Ada", familyName: "Fictive", addresses: [address("Portville", "Portugal")], inICloud: false },
      "owner",
    );
    const dry = await departureReminders(db.pool, "automation:atlas-avant-depart", TODAY, true);
    expect(dry).toEqual({ details: ["Escapade secrète (2026-12-28) : 1 personne"], notified: [] });
    expect(await notes()).toEqual([]);

    expect((await departureReminders(db.pool, "automation:atlas-avant-depart", TODAY, false)).notified).toEqual([leaving]);
    expect((await departureReminders(db.pool, "automation:atlas-avant-depart", TODAY, false)).notified).toEqual([]);
    const all = await notes();
    expect(all).toEqual([
      {
        title: "Tu pars bientôt",
        body: "1 personne de ton carnet vit dans un pays de ce voyage. Rien n'est envoyé : à toi de voir.",
        href: "/voyages/reseau?lien=residence&pays=PT",
        source: "automation:atlas-avant-depart",
      },
    ]);
    expect(JSON.stringify(all)).not.toMatch(SECRETS);
    const event = (await listEvents(db.pool, { limit: 50 })).find((e) => e.type === "travel.reminder_sent")!;
    expect(event.payload).toEqual({ kind: "before_departure" });
  });

  it("carnet éteint : rien n'est lu", async () => {
    await trip("Autre départ", "2026-12-27", "2026-12-29", "PT");
    await setModuleEnabled(db.pool, "crm", false, "owner");
    expect((await departureReminders(db.pool, "automation:atlas-avant-depart", TODAY, false)).notified).toEqual([]);
    await setModuleEnabled(db.pool, "crm", true, "owner");
  });
});

describe("après un retour", () => {
  it("sans import Pin Traveler, rien ; avec, un rappel par voyage fini dans la semaine, une fois", async () => {
    const back = await trip("Retour discret", "2026-12-15", "2026-12-21", "ES");
    await trip("Vieux voyage", "2026-11-01", "2026-11-05", "ES");
    await trip("Finit aujourd'hui", "2026-12-20", TODAY, "ES");
    expect(await returnReminders(db.pool, "automation:atlas-apres-retour", TODAY, false)).toEqual({
      details: [],
      notified: [],
      unused: true,
    });

    await runAction(db.pool, owner, "travel.import.apply", { files: [pins([["Cap Inventé", "IT", 40.1]])] });
    const before = (await notes()).length;
    expect((await returnReminders(db.pool, "automation:atlas-apres-retour", TODAY, true)).details).toEqual([
      "Retour discret (fini le 2026-12-21)",
    ]);
    expect((await notes()).length).toBe(before);
    expect((await returnReminders(db.pool, "automation:atlas-apres-retour", TODAY, false)).notified).toEqual([back]);
    expect((await returnReminders(db.pool, "automation:atlas-apres-retour", TODAY, false)).notified).toEqual([]);
    const mine = (await notes()).filter((n) => n.source === "automation:atlas-apres-retour");
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ title: "De retour de voyage", href: "/voyages/imports" });
    expect(JSON.stringify(mine)).not.toMatch(SECRETS);
  });
});

describe("atlas à relire", () => {
  it("compte les lieux à confirmer, une fois par mois", async () => {
    // « Cap Inventé » a été importé sans visite : il attend une confirmation.
    expect(await backlogReminder(db.pool, "automation:atlas-a-relire", TODAY, true)).toEqual({
      parts: ["1 lieu à confirmer"],
      notified: false,
    });
    expect((await backlogReminder(db.pool, "automation:atlas-a-relire", TODAY, false)).notified).toBe(true);
    expect((await backlogReminder(db.pool, "automation:atlas-a-relire", "2026-12-31", false)).notified).toBe(false);
    expect((await backlogReminder(db.pool, "automation:atlas-a-relire", "2027-01-03", false)).notified).toBe(true);
    const mine = (await notes()).filter((n) => n.source === "automation:atlas-a-relire");
    expect(mine[0]).toMatchObject({
      body: "1 lieu à confirmer. Un lieu à confirmer ne compte dans aucun chiffre.",
      href: "/voyages/lieux",
    });
  });

  it("un export du Mac qui attend depuis plus de trois jours s'ajoute ; rien en attente, rien à dire", async () => {
    const receipt = await runAction(db.pool, mac, "travel.import.deposit", { files: [pins([["Rive Oubliée", "GR", 37.9]])] });
    expect((await backlogReminder(db.pool, "automation:atlas-a-relire", TODAY, true)).parts).toEqual(["1 lieu à confirmer"]);
    await db.pool.query(`UPDATE travel_import_deposits SET received_at = now() - interval '4 days' WHERE id = $1`, [receipt.id]);
    expect((await backlogReminder(db.pool, "automation:atlas-a-relire", TODAY, true)).parts).toEqual([
      "1 lieu à confirmer",
      "1 export du Mac qui attend",
    ]);
    await runAction(db.pool, owner, "travel.deposit.dismiss", { id: receipt.id });
    await db.pool.query(`UPDATE places SET presence = 'confirmed' WHERE presence = 'to_confirm'`);
    expect(await backlogReminder(db.pool, "automation:atlas-a-relire", TODAY, false)).toEqual({ parts: [], notified: false });
  });
});

describe("export déposé par le Mac", () => {
  it("le moteur prévient une fois par dépôt en attente, pas pour un dépôt sans nouveauté ; l'essai à blanc n'écrit rien", async () => {
    await processAutomationEvents(db.pool, deps);
    const source = "automation:atlas-depot-recu";
    const mine = async () => (await notes()).filter((n) => n.source === source);
    // Le dépôt du test précédent est passé par le moteur : une notification, déjà là.
    const start = (await mine()).length;
    expect(start).toBe(1);
    await db.pool.query(`UPDATE notifications SET read_at = now()`);

    await runAction(db.pool, mac, "travel.import.deposit", { files: [pins([["Baie Imaginaire", "GR", 38.2]])] });
    // Rien de nouveau dans celui-ci : « Cap Inventé » est déjà importé.
    await runAction(db.pool, mac, "travel.import.deposit", {
      files: [{ name: "userPins 2.csv", text: `${pins([["Cap Inventé", "IT", 40.1]]).text}\n` }],
    });
    await processAutomationEvents(db.pool, deps);
    await processAutomationEvents(db.pool, deps);
    const all = await mine();
    expect(all).toHaveLength(start + 1);
    expect(all[0]).toMatchObject({ title: "Un export Pin Traveler attend ta validation", href: "/voyages/imports#dossier-surveille" });
    expect(JSON.stringify(all)).not.toMatch(/Baie Imaginaire|userPins/);

    const trial = await testAutomation(db.pool, deps, "atlas-depot-recu", "owner");
    expect(trial.status).not.toBe("error");
    expect(await mine()).toHaveLength(start + 1);
  });
});
