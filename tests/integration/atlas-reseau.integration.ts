import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listEvents } from "@/lib/events/events";
import { setModuleEnabled } from "@/lib/modules/settings";
import { recordEncounter } from "@/domains/crm/encounters";
import { createPerson } from "@/domains/crm/people";
import { loadAtlasFacts } from "@/domains/travel/atlas";
import { tripCompanions } from "@/domains/travel/companions";
import { groupNetwork, networkStats, travelNetwork } from "@/domains/travel/network";
import { buildYearReview } from "@/domains/travel/year-review";
import {
  getReviewCustomization,
  saveReviewCustomization,
  tripPhotoCounts,
  yearCoverCandidates,
  yearTripMoney,
} from "@/domains/travel/year-review-store";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Atlas, fonctions D et E contre une vraie base : réseau international
 * (résidence, rencontre, voyage commun : trois liens distincts, une personne
 * comptée une fois), accompagnants notés par Alex, disparition du réseau
 * quand le module Contacts est éteint, choix du bilan annuel gardés.
 * Personnes et lieux fictifs.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const TODAY = "2026-12-24";
const address = (city: string | null, country: string) => ({
  label: "perso",
  street: "Rue Fictive 1",
  postalCode: null,
  city,
  region: null,
  country,
  countryCode: null,
});
let ada = "";
let bob = "";
let tripId = "";
const stopIds: string[] = [];

beforeAll(async () => {
  db = await createTestDatabase("reseau");
  ada = (
    await createPerson(
      db.pool,
      { givenName: "Ada", familyName: "Fictive", addresses: [address("Bruxelleville", "Belgique")], inICloud: false },
      "owner",
    )
  ).id;
  bob = (
    await createPerson(db.pool, { givenName: "Bob", familyName: "Fictif", addresses: [address(null, "Tunisie")], inICloud: false }, "owner")
  ).id;
  tripId = (await runAction(db.pool, owner, "travel.trip.create", { title: "Cap au sud", startsOn: "2025-09-15", endsOn: "2025-09-26" }))
    .id;
  for (const [name, arriveOn, leaveOn, latitude] of [
    ["Tunisville", "2025-09-15", "2025-09-18", 36.8],
    ["Sudville", "2025-09-18", "2025-09-26", 33.9],
  ] as const) {
    const { id } = await runAction(db.pool, owner, "travel.stop.add", {
      tripId,
      stop: { place: { name, kind: "city", city: name, countryCode: "TN", latitude, longitude: 10.1 }, arriveOn, leaveOn },
    });
    stopIds.push(id);
  }
  await recordEncounter(
    db.pool,
    { personIds: [ada], occurredAt: "2025-09-16T10:00:00+02:00", place: "Café du port, Tunisville", reason: "retrouvailles" },
    "owner",
  );
  await recordEncounter(db.pool, { personIds: [ada], occurredAt: "2025-03-01T10:00:00+01:00", place: "chez un ami" }, "owner");
});

afterAll(async () => {
  await db?.drop();
});

describe("réseau international", () => {
  it("note un accompagnant sur confirmation d'Alex, pour le voyage ou une étape, sans doublon", async () => {
    const { id } = await runAction(db.pool, owner, "travel.companion.add", { tripId, companion: { personId: ada } });
    await expect(runAction(db.pool, owner, "travel.companion.add", { tripId, companion: { personId: ada } })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await runAction(db.pool, owner, "travel.companion.add", { tripId, companion: { personId: bob, stopId: stopIds[1] } });
    await expect(
      runAction(db.pool, owner, "travel.companion.add", {
        tripId,
        companion: { personId: bob, stopId: "00000000-0000-4000-8000-000000000000" },
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      runAction(db.pool, { kind: "member", userId: "proche-fictif", spaces: [] }, "travel.companion.add", {
        tripId,
        companion: { personId: ada },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await tripCompanions(db.pool, tripId)).map((c) => [c.name, c.stopName])).toEqual([
      ["Ada Fictive", null],
      ["Bob Fictif", "Sudville"],
    ]);
    expect(id).toBeTruthy();
    const event = (await listEvents(db.pool, { limit: 50 })).find((e) => e.type === "travel.companion_changed")!;
    expect(event.payload).toEqual({ action: "added" });
  });

  it("garde résidence, rencontre et voyage commun distincts, et compte chaque personne une fois", async () => {
    const network = await travelNetwork(db.pool, TODAY);
    expect(network.enabled).toBe(true);
    expect(network.unplacedEncounters).toBe(1);
    const mine = network.links.filter((l) => l.personId === ada).map((l) => [l.kind, l.countryCode, l.city, l.date]);
    expect(mine).toEqual([
      ["residence", "BE", "Bruxelleville", null],
      ["encounter", "TN", "Tunisville", "2025-09-16"],
      ["trip", "TN", "Tunisville", "2025-09-15"],
      ["trip", "TN", "Sudville", "2025-09-18"],
    ]);
    const view = groupNetwork(network);
    expect(view.people).toBe(2);
    expect(view.countries.map((c) => [c.code, c.people])).toEqual([
      ["TN", 2],
      ["BE", 1],
    ]);
    // Bob : une adresse sans ville (au niveau du pays) et une étape précise.
    const tunisia = view.countries[0]!;
    expect(tunisia.cities.find((c) => c.name === null)!.people.map((p) => p.id)).toEqual([bob]);
    expect(tunisia.cities.find((c) => c.name === "Sudville")!.people.map((p) => p.name)).toEqual(["Ada Fictive", "Bob Fictif"]);
    expect(groupNetwork(network, { kinds: ["encounter"] }).people).toBe(1);
    expect(networkStats(network)).toMatchObject({
      countriesWithContacts: 2,
      sharedTrips: 1,
      sharedCountries: ["TN"],
      encountersByCountry: [{ code: "TN", count: 1 }],
    });
  });

  it("ne place personne pour un voyage à venir, et retire le lien avec l'accompagnant", async () => {
    const future = (
      await runAction(db.pool, owner, "travel.trip.create", { title: "Plus tard", startsOn: "2027-05-01", endsOn: "2027-05-04" })
    ).id;
    await runAction(db.pool, owner, "travel.stop.add", {
      tripId: future,
      stop: { place: { name: "Demainville", kind: "city", countryCode: "IT" } },
    });
    await runAction(db.pool, owner, "travel.companion.add", { tripId: future, companion: { personId: ada } });
    let network = await travelNetwork(db.pool, TODAY);
    expect(network.links.some((l) => l.countryCode === "IT")).toBe(false);
    expect(network.trips.map((t) => t.title).sort()).toEqual(["Cap au sud", "Plus tard"]);

    const bobLink = (await tripCompanions(db.pool, tripId)).find((c) => c.personId === bob)!;
    await runAction(db.pool, owner, "travel.companion.remove", { tripId, companionId: bobLink.id });
    network = await travelNetwork(db.pool, TODAY);
    expect(network.links.filter((l) => l.personId === bob).map((l) => l.kind)).toEqual(["residence"]);
    await expect(runAction(db.pool, owner, "travel.companion.remove", { tripId, companionId: bobLink.id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("ne lit plus rien du carnet quand le module Contacts est éteint", async () => {
    await setModuleEnabled(db.pool, "crm", false, "owner");
    const network = await travelNetwork(db.pool, TODAY);
    expect(network).toMatchObject({ enabled: false, links: [], trips: [], unplacedEncounters: 0 });
    const review = buildYearReview({
      year: 2025,
      today: TODAY,
      facts: await loadAtlasFacts(db.pool),
      network,
      photos: {},
      money: null,
      custom: null,
    });
    expect(review.sequences.map((s) => s.id)).not.toContain("rencontres");
    expect(JSON.stringify(review)).not.toContain("Ada");
    await setModuleEnabled(db.pool, "crm", true, "owner");
    expect((await travelNetwork(db.pool, TODAY)).enabled).toBe(true);
  });
});

describe("mon année en voyages", () => {
  it("se recalcule depuis la base et garde les choix d'Alex", async () => {
    const build = async (shared = false) =>
      buildYearReview(
        {
          year: 2025,
          today: TODAY,
          facts: await loadAtlasFacts(db.pool),
          network: await travelNetwork(db.pool, TODAY),
          photos: await tripPhotoCounts(db.pool),
          money: await yearTripMoney(db.pool, 2025, TODAY),
          custom: await getReviewCustomization(db.pool, 2025),
        },
        { shared },
      );
    const first = await build();
    expect(first.sequences.map((s) => s.id)).toEqual([
      "ouverture",
      "decouvertes",
      "parcours",
      "moments",
      "rencontres",
      "budget",
      "conclusion",
    ]);
    expect(first.sequences[0]!.lines[1]).toBe("1 voyage, 1 pays, 2 lieux, 11 nuits.");
    expect(first.sequences.find((s) => s.id === "rencontres")!.items.map((i) => i.label)).toEqual(["Ada Fictive"]);

    await runAction(db.pool, owner, "travel.year_review.save", {
      year: 2025,
      review: { order: ["conclusion", "ouverture"], hidden: ["budget"], title: "  Le sud  ", conclusion: "À refaire." },
    });
    const second = await build();
    expect(second.title).toBe("Le sud");
    expect(second.sequences.map((s) => s.id)).toEqual(["conclusion", "ouverture", "decouvertes", "parcours", "moments", "rencontres"]);
    expect(second.hidden).toEqual(["budget"]);
    const shared = await build(true);
    expect(JSON.stringify(shared)).not.toContain("Ada");
    expect(shared.sequences.map((s) => s.id)).not.toContain("budget");
    await expect(runAction(db.pool, owner, "travel.year_review.save", { year: 2025, review: { order: ["inconnue"] } })).rejects.toThrow();
    expect((await listEvents(db.pool, { limit: 20 })).find((e) => e.type === "travel.year_review_saved")!.payload).toEqual({ year: 2025 });
  });
});

describe("couverture du bilan", () => {
  const asset = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
  const base = { order: [], hidden: [], title: null, conclusion: null };
  let small = "";
  let big = "";

  beforeAll(async () => {
    const make = async (title: string, startsOn: string, endsOn: string, cover: number | null, photos: number, favorites: number) => {
      const id = (await runAction(db.pool, { kind: "owner" }, "travel.trip.create", { title, startsOn, endsOn })).id;
      for (let i = 0; i < photos; i++)
        await db.pool.query(`INSERT INTO trip_photos (trip_id, asset_id, taken_at, local_day, favorite) VALUES ($1, $2, now(), $3, $4)`, [
          id,
          asset(Number(cover ?? 90) + i),
          startsOn,
          i < favorites,
        ]);
      if (cover !== null) await db.pool.query(`UPDATE trips SET cover_asset_id = $2 WHERE item_id = $1`, [id, asset(cover)]);
      return id;
    };
    small = await make("Petit tour fictif", "2023-03-01", "2023-03-03", 10, 2, 0);
    big = await make("Grand tour fictif", "2023-08-01", "2023-08-12", 20, 5, 3);
    await make("Sans couverture fictif", "2023-10-01", "2023-10-02", null, 1, 1);
    await make("Autre année fictive", "2022-05-01", "2022-05-02", 40, 1, 1);
    await make("À venir fictif", "2099-01-01", "2099-01-03", 50, 0, 0);
  });

  const cover = async (year = 2023) => {
    const candidates = await yearCoverCandidates(db.pool, year, TODAY);
    const custom = await getReviewCustomization(db.pool, year);
    return buildYearReview(
      {
        year,
        today: TODAY,
        facts: await loadAtlasFacts(db.pool),
        network: await travelNetwork(db.pool, TODAY),
        photos: {},
        money: null,
        covers: candidates,
        custom,
      },
      {},
    ).cover;
  };

  it("les candidats : les voyages de l'année qui ont une couverture, avec leurs nombres", async () => {
    const candidates = await yearCoverCandidates(db.pool, 2023, TODAY);
    expect(candidates.map((c) => [c.title, c.days, c.photos, c.favorites])).toEqual([
      ["Petit tour fictif", 3, 2, 0],
      ["Grand tour fictif", 12, 5, 3],
    ]);
    expect(candidates[1]!.assetId).toBe(asset(20));
    // Un voyage à venir n'est pas candidat, même dans son année.
    expect(await yearCoverCandidates(db.pool, 2099, TODAY)).toEqual([]);
  });

  it("automatique d'abord, puis le choix d'Alex, puis « aucune »", async () => {
    expect(await cover()).toMatchObject({ tripId: big, chosen: false });
    await saveReviewCustomization(db.pool, 2023, { ...base, coverTripId: small }, "owner");
    expect(await cover()).toMatchObject({ tripId: small, chosen: true, assetId: asset(10) });
    await saveReviewCustomization(db.pool, 2023, { ...base, coverTripId: null, coverHidden: true }, "owner");
    expect(await cover()).toBeNull();
  });

  it("un enregistrement qui ne dit rien de la couverture garde le choix (Immich débranché ce jour-là)", async () => {
    await saveReviewCustomization(db.pool, 2023, { ...base, coverTripId: small, coverHidden: false }, "owner");
    await saveReviewCustomization(db.pool, 2023, { ...base, title: "Mon 2023 fictif" }, "owner");
    expect(await getReviewCustomization(db.pool, 2023)).toMatchObject({ title: "Mon 2023 fictif", coverTripId: small, coverHidden: false });
  });

  it("un voyage inconnu ou retiré rend le choix automatique", async () => {
    await saveReviewCustomization(
      db.pool,
      2023,
      { ...base, coverTripId: "00000000-0000-4000-8000-000000000999", coverHidden: false },
      "owner",
    );
    expect(await getReviewCustomization(db.pool, 2023)).toMatchObject({ coverTripId: null });
    await saveReviewCustomization(db.pool, 2023, { ...base, coverTripId: small, coverHidden: false }, "owner");
    await runAction(db.pool, { kind: "owner" }, "travel.trip.remove", { id: small });
    expect(await cover()).toMatchObject({ tripId: big, chosen: false });
  });

  it("l'événement ne dit que l'année", async () => {
    const last = (
      await db.pool.query<{ payload: unknown }>(
        `SELECT payload FROM events WHERE type = 'travel.year_review_saved' ORDER BY id DESC LIMIT 1`,
      )
    ).rows[0]!;
    expect(last.payload).toEqual({ year: 2023 });
  });
});
