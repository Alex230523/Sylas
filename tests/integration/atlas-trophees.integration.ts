import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { trophySweep } from "@/automations/memory-reminders";
import { listTrophies } from "@/domains/halloffame/trophies";
import { listNotifications } from "@/lib/notifications/notifications";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Atlas et Hall of Fame contre une vraie base : ce qu'un import Pin Traveler
 * donne comme trophées « Nouveau pays ». Un pays visité à une date connue a
 * son trophée, daté de la visite, au passage du matin ; un pays confirmé sans
 * date n'en a pas — un trophée porte un jour, et SYLAS n'en invente pas.
 * Lieux fictifs.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const TODAY = "2026-12-25";
const HEADER =
  "Name,ISO Code,Local Country,Alias,State Short Name,State Long Name,Parent,Latitude,Longitude,Is Wishlisted,Distance From Home (in meters),# of Visits,# of Saved Places,# of Wishlisted Places,Description";
const TRIP_HEADER =
  "Name,Trip Name,Start Date,End Date,Nights,ISO Code,Local Country,State Short Name,State Long Name,Latitude,Longitude,Distance From Home (in meters),Description";
const pin = (name: string, iso: string, lat: number, lng: number) =>
  `"${name}","${iso}","Pays fictif","","","","","${lat}","${lng}","false","1000.5","0","0","0",""`;
const FILES = [
  {
    name: "userPins.csv",
    text: [
      HEADER,
      "",
      pin("Port Fictif", "TR", 38.4, 27.1),
      pin("Valdor", "BE", 50.08, 4.29),
      pin("Cap Inventé", "PT", 37.1, -8.6),
      "",
    ].join("\n"),
  },
  {
    name: "userTrips.csv",
    text: [
      TRIP_HEADER,
      "",
      '"Tour fictif","","15 Sep 2025","18 Sep 2025","","","","","","","","",""',
      '"Port Fictif","","15 Sep 2025","18 Sep 2025","3","TR","Pays fictif","","","38.4","27.1","1000.5",""',
      "",
    ].join("\n"),
  },
];
const countryTrophies = async () =>
  (await listTrophies(db.pool, {}))
    .filter((t) => t.code?.startsWith("pays-"))
    .map((t) => ({ code: t.code, earnedOn: t.earnedOn }))
    .sort((a, b) => a.code!.localeCompare(b.code!));

beforeAll(async () => {
  db = await createTestDatabase("atlas_trophees");
});
afterAll(async () => {
  await db?.drop();
});

describe("trophées « Nouveau pays » après un import", () => {
  it("un pays visité à une date connue : trophée au passage du matin, daté de la visite, une seule fois", async () => {
    // Les deux lieux sans visite datée (Belgique, Portugal) sont confirmés comme visités, sans date.
    const report = await runAction(db.pool, owner, "travel.import.apply", {
      files: FILES,
      options: { confirmUndated: true, exceptions: [] },
    });
    expect(report.counts.created).toBe(3);
    // L'import seul ne décerne rien : c'est le passage du matin qui rattrape.
    expect(await countryTrophies()).toEqual([]);

    const sweep = await trophySweep(db.pool, "automation:trophees-automatiques", TODAY, false);
    expect(sweep.awarded).toHaveLength(1);
    expect(await countryTrophies()).toEqual([{ code: "pays-tr", earnedOn: "2025-09-15" }]);
    expect((await trophySweep(db.pool, "automation:trophees-automatiques", TODAY, false)).awarded).toEqual([]);
  });

  it("un pays confirmé sans date n'a pas de trophée : aucun jour n'est inventé", async () => {
    const codes = (await countryTrophies()).map((t) => t.code);
    expect(codes).not.toContain("pays-be");
    expect(codes).not.toContain("pays-pt");
    expect(
      (
        await db.pool.query(
          `SELECT 1 FROM places WHERE country_code IN ('BE', 'PT') AND presence = 'confirmed' AND first_visited_on IS NULL`,
        )
      ).rowCount,
    ).toBe(2);
  });

  it("un trophée vieux de plus d'une semaine ne notifie pas", async () => {
    expect((await listNotifications(db.pool, { limit: 20 })).filter((n) => /pays/i.test(n.title))).toEqual([]);
  });
});
