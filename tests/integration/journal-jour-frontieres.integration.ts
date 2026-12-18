import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gatherDay } from "@/domains/journal/entries";
import { recordArrival } from "@/domains/sport/workouts";
import { addDays, localDate, startOfLocalDay, zonedTimeToInstant } from "@/lib/time";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Plan unique, étape 04 : la CI 298 (job 154747995036) a échoué dans
 * `journal-habitudes.integration.ts` à 23 h 08 UTC le 17/12 — 00 h 08 le 18 à
 * Bruxelles. La fixture enregistrait l'arrivée à la salle « une heure plus
 * tôt » : 23 h 08 le 17, donc hors de la journée du 18, et `places` était vide.
 *
 * Ce fichier prouve que la RÈGLE est juste (une journée se découpe à minuit,
 * heure de Bruxelles, changements d'heure compris) et que seule la fixture
 * était en cause. Chaque cas vit sur un jour à lui, et les cas se suivent dans
 * l'ordre du temps : une arrivée dédoublonne contre toute arrivée des trois
 * heures qui précèdent son heure, sans borne vers l'avenir (recordArrival) ;
 * dans la vraie vie, les arrivées arrivent dans l'ordre.
 */
let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("journal_frontieres");
});
afterAll(async () => {
  await db?.drop();
});

const placesOn = async (day: string) => (await gatherDay(db.pool, day)).places;

describe("une journée du journal se découpe à minuit, heure de Bruxelles", () => {
  it("changement d'heure : une journée de 23 heures au printemps, de 25 heures à l'automne", async () => {
    // Passage à l'heure d'été, dimanche 29 mars 2026 : la journée dure 23 heures.
    expect(startOfLocalDay("2026-03-30").getTime() - startOfLocalDay("2026-03-29").getTime()).toBe(23 * 3_600_000);
    await recordArrival(db.pool, { lieu: "Salle de printemps fictive" }, "owner", { now: zonedTimeToInstant("2026-03-29", "23:30") });
    expect(await placesOn("2026-03-29")).toEqual(["Salle de printemps fictive"]);
    expect(await placesOn("2026-03-30")).toEqual([]);

    // Passage à l'heure d'hiver, dimanche 25 octobre 2026 : la journée dure 25 heures.
    expect(startOfLocalDay("2026-10-26").getTime() - startOfLocalDay("2026-10-25").getTime()).toBe(25 * 3_600_000);
    await recordArrival(db.pool, { lieu: "Salle d'automne fictive" }, "owner", { now: zonedTimeToInstant("2026-10-25", "23:30") });
    expect(await placesOn("2026-10-25")).toEqual(["Salle d'automne fictive"]);
    expect(await placesOn("2026-10-26")).toEqual([]);
    // Et la première minute du lendemain appartient bien au lendemain.
    await recordArrival(db.pool, { lieu: "Salle du lundi fictive" }, "owner", {
      now: zonedTimeToInstant(addDays("2026-10-25", 8), "00:01"),
    });
    expect(await placesOn("2026-11-02")).toEqual(["Salle du lundi fictive"]);
  });

  it("reproduit la CI : à 00 h 08, « une heure plus tôt » tombe la veille ; à midi, non", async () => {
    // 00 h 08 à Bruxelles en hiver = 23 h 08 UTC la veille, comme sur la CI.
    const day = "2026-11-18";
    const ciNow = zonedTimeToInstant(day, "00:08");
    expect(ciNow.toISOString()).toBe("2026-11-17T23:08:00.000Z");
    const oldFixture = new Date(ciNow.getTime() - 3_600_000);
    expect(localDate(oldFixture)).toBe("2026-11-17");
    await recordArrival(db.pool, { lieu: "Salle de nuit fictive" }, "owner", { now: oldFixture });
    expect(await placesOn(day)).toEqual([]);
    expect(await placesOn("2026-11-17")).toEqual(["Salle de nuit fictive"]);

    // La même fixture lancée à midi reste dans la journée.
    const noonDay = "2026-11-24";
    await recordArrival(db.pool, { lieu: "Salle de midi fictive" }, "owner", {
      now: new Date(zonedTimeToInstant(noonDay, "12:00").getTime() - 3_600_000),
    });
    expect(await placesOn(noonDay)).toEqual(["Salle de midi fictive"]);

    // La nouvelle fixture (heure fixe du jour testé) est dans la journée, quelle que soit l'heure de la CI.
    const fixedDay = "2026-11-30";
    await recordArrival(db.pool, { lieu: "Salle fixe fictive" }, "owner", { now: zonedTimeToInstant(fixedDay, "09:00") });
    expect(await placesOn(fixedDay)).toEqual(["Salle fixe fictive"]);
  });

  it("la veille est exclue jusqu'à 23 h 59, minuit pile appartient au jour", async () => {
    await recordArrival(db.pool, { lieu: "Salle tardive fictive" }, "owner", { now: zonedTimeToInstant("2026-12-03", "23:59") });
    expect(await placesOn("2026-12-04")).toEqual([]);
    expect(await placesOn("2026-12-03")).toEqual(["Salle tardive fictive"]);

    await recordArrival(db.pool, { lieu: "Salle de minuit fictive" }, "owner", { now: zonedTimeToInstant("2026-12-08", "00:00") });
    expect(await placesOn("2026-12-08")).toEqual(["Salle de minuit fictive"]);
    expect(await placesOn("2026-12-07")).toEqual([]);
  });
});
