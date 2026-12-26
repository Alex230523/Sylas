import { createWish } from "@/domains/travel/wishes";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { executeTool } from "@/domains/assistant/tools";
import { setModuleEnabled } from "@/lib/modules/settings";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * L'outil « voyages » de l'assistant (atlas, lot 7) contre une vraie base :
 * il lit ce que l'import a écrit, ne marque la conversation que s'il rend des
 * noms libres, et se tait quand le module est éteint. Lieux fictifs.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const HEADER =
  "Name,ISO Code,Local Country,Alias,State Short Name,State Long Name,Parent,Latitude,Longitude,Is Wishlisted,Distance From Home (in meters),# of Visits,# of Saved Places,# of Wishlisted Places,Description";
const TRIP_HEADER =
  "Name,Trip Name,Start Date,End Date,Nights,ISO Code,Local Country,State Short Name,State Long Name,Latitude,Longitude,Distance From Home (in meters),Description";
const pin = (name: string, iso: string, lat: number, lng: number, visits = 1) =>
  `"${name}","${iso}","Pays fictif","","","","","${lat}","${lng}","false","1000.5","${visits}","0","0",""`;
const FILES = [
  {
    name: "userPins.csv",
    text: [
      HEADER,
      "",
      pin("Port Fictif", "TR", 38.4, 27.1),
      pin("Cap Inventé", "TR", 36.9, 30.7),
      pin("Valdor", "BE", 50.08, 4.29, 0),
      "",
    ].join("\n"),
  },
  {
    name: "userTrips.csv",
    text: [
      TRIP_HEADER,
      "",
      '"Grand tour fictif","","15 Sep 2025","26 Sep 2025","","","","","","","","",""',
      '"Port Fictif","","15 Sep 2025","18 Sep 2025","3","TR","Pays fictif","","","38.4","27.1","1000.5",""',
      '"Cap Inventé","","18 Sep 2025","26 Sep 2025","8","TR","Pays fictif","","","36.9","30.7","1000.5",""',
      "",
    ].join("\n"),
  },
];
const ctx = () => ({
  pool: db.pool,
  conversationId: "00000000-0000-4000-8000-000000000000",
  channel: "web" as const,
  tainted: false,
  now: new Date("2026-12-24T12:00:00Z"),
});
const ask = (input: Record<string, unknown>) => executeTool("voyages", input, ctx());

beforeAll(async () => {
  db = await createTestDatabase("atlas_assistant");
  await runAction(db.pool, owner, "travel.import.apply", { files: FILES });
});
afterAll(async () => {
  await db?.drop();
});

describe("outil « voyages » de l'assistant", () => {
  it("« Combien de jours en Turquie ? » : des chiffres, sans nom libre, sans marquer la conversation", async () => {
    const out = await ask({ sujet: "pays", pays: "Turquie" });
    expect(out.isError).toBeFalsy();
    expect(out.external).toBeFalsy();
    expect(out.content).toContain("Jours documentés : 12 (11 nuits), sur 1 voyage daté et 2 lieux datés.");
    expect(out.content).not.toContain("donnees_externes");
    expect(out.content).not.toMatch(/Port Fictif|Grand tour/);
  });

  it("un pays dont le lieu attend une confirmation : durée inconnue, pas zéro", async () => {
    const out = await ask({ sujet: "pays", pays: "BE" });
    expect(out.content).toContain("INCONNU");
    expect(out.content).toContain("« à confirmer »");
  });

  it("le détail, un lieu et les souhaits rendent des noms : donnée externe, conversation marquée", async () => {
    const detail = await ask({ sujet: "pays", pays: "Turkey", detail: true });
    expect(detail.external).toBe(true);
    expect(detail.content).toMatch(/^<donnees_externes>[\s\S]*Grand tour fictif[\s\S]*<\/donnees_externes>$/);
    const place = await ask({ sujet: "lieu", lieu: "cap invente" });
    expect(place.external).toBe(true);
    expect(place.content).toContain("9 jours documentés, 8 nuits");
  });

  it("le résumé et une année lisent les statistiques", async () => {
    const summary = await ask({ sujet: "resume" });
    expect(summary.external).toBeFalsy();
    expect(summary.content).toMatch(/Pays et territoires visités : 1 \/ \d+/);
    expect(summary.content).toContain("1 lieu « à confirmer »");
    expect((await ask({ sujet: "annee", annee: 2025 })).content).toContain("Nouveaux pays : Turquie.");
    expect((await ask({ sujet: "annee", annee: "2019" })).content).toContain("rien de daté");
  });

  it("un paramètre manquant ou invalide revient comme une erreur lisible", async () => {
    expect(await ask({ sujet: "pays" })).toMatchObject({ isError: true });
    expect(await ask({ sujet: "lieu" })).toMatchObject({ isError: true });
    expect(await ask({ sujet: "inconnu" })).toMatchObject({ isError: true });
  });

  it("l'outil n'écrit rien", async () => {
    const before = (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM events`)).rows[0]!.n;
    await ask({ sujet: "resume" });
    await ask({ sujet: "pays", pays: "TR", detail: true });
    expect((await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM events`)).rows[0]!.n).toBe(before);
  });

  it("les souhaits viennent avec le détail noté (priorité, moment, budget), jamais avec les envies écrites", async () => {
    await createWish(
      db.pool,
      {
        name: "Phare Fictif",
        countryCode: "PT",
        priority: 1,
        season: "autumn",
        year: 2028,
        days: 4,
        budget: 800,
        activities: "Dormir au pied du phare",
      },
      "owner",
    );
    const wishes = await ask({ sujet: "souhaits" });
    // Des noms de lieux : une donnée externe, la conversation est marquée.
    expect(wishes.external).toBe(true);
    const text = wishes.content.replace(/\s/g, " ");
    expect(text).toContain("- Phare Fictif : priorité haute, automne 2028, 4 jours, budget 800 €");
    expect(text).not.toContain("Dormir");
  });

  it("module Voyages éteint : rien n'est lu", async () => {
    await setModuleEnabled(db.pool, "voyages", false, "owner");
    const out = await ask({ sujet: "resume" });
    expect(out).toMatchObject({ isError: true, content: "Le module Voyages est éteint." });
    await setModuleEnabled(db.pool, "voyages", true, "owner");
    expect((await ask({ sujet: "resume" })).isError).toBeFalsy();
  });
});
