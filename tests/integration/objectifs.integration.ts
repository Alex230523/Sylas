import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLifeGoal } from "@/domains/halloffame/goals";
import { createBook, updateBook } from "@/domains/inventory/books";
import { summarize } from "@/domains/objectives/format";
import { loadObjectives } from "@/domains/objectives/overview";
import { createGoal, setGoalStatus } from "@/domains/sport/goals";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Objectifs réunis (ADR 0074) contre une vraie base : les objectifs de sport,
 * ceux de l'année et la lecture se lisent là où ils vivent. Titres fictifs.
 */
let db: TestDatabase;
const today = "2027-07-02";

beforeAll(async () => {
  db = await createTestDatabase("objectifs");
});

afterAll(async () => {
  await db?.drop();
});

describe("aperçu des objectifs", () => {
  it("rien du tout : des listes vides, pas d'erreur", async () => {
    const view = await loadObjectives(db.pool, today);
    expect(view.cards).toEqual([]);
    expect(view.reading).toEqual({ years: [], undated: [], reading: [], toRead: 0 });
  });

  it("un livre noté « lu » compte à sa date de fin, et l'objectif de lecture de l'année suit", async () => {
    const goal = await createLifeGoal(db.pool, { title: "Lire douze livres", year: 2027, metric: "books", target: 12 }, "owner");
    const first = await createBook(db.pool, { title: "Roman fictif", status: "read", finishedOn: "2027-02-14" }, "owner", { today });
    await createBook(db.pool, { title: "Essai fictif", status: "read", finishedOn: "2026-11-03" }, "owner", { today });
    const current = await createBook(db.pool, { title: "Récit en cours", status: "reading" }, "owner", { today });
    await createBook(db.pool, { title: "Pile à lire", status: "to_read" }, "owner", { today });

    let view = await loadObjectives(db.pool, today);
    expect(view.reading.years.map((y) => [y.year, y.books.map((b) => b.title)])).toEqual([
      [2027, ["Roman fictif"]],
      [2026, ["Essai fictif"]],
    ]);
    expect(view.reading.reading.map((b) => b.id)).toEqual([current.id]);
    expect(view.reading.toRead).toBe(1);
    let card = view.cards.find((c) => c.id === goal)!;
    expect(card).toMatchObject({
      area: "perso",
      origin: "Année 2027",
      detail: "1 sur 12 livres",
      percent: 8,
      status: "active",
      pace: "behind",
    });
    expect(card.href).toBe("/hall-of-fame/objectifs?annee=2027");

    // Marquer le livre en cours comme lu : la date du jour devient sa date de lecture, et il compte.
    await updateBook(db.pool, current.id, { status: "read" }, "owner", today);
    view = await loadObjectives(db.pool, today);
    expect(view.reading.years[0]!.books.map((b) => [b.title, b.finishedOn])).toEqual([
      ["Récit en cours", today],
      ["Roman fictif", "2027-02-14"],
    ]);
    card = view.cards.find((c) => c.id === goal)!;
    expect(card.detail).toBe("2 sur 12 livres");
    expect(first.created).toBe(true);
  });

  it("objectifs de sport : un volume mesuré sur sa période, une course à venir, un abandonné", async () => {
    const volume = await createGoal(
      db.pool,
      {
        kind: "volume",
        title: "Courir 300 km",
        sport: "running",
        metric: "distance",
        target: 300,
        startsOn: "2027-01-01",
        endsOn: "2027-12-31",
      },
      "owner",
    );
    const race = await createGoal(
      db.pool,
      { kind: "race", title: "Semi fictif", sport: "running", raceOn: "2027-10-10", distanceKm: 21.1, eventName: "Semi d'Exemple" },
      "owner",
    );
    const dropped = await createGoal(
      db.pool,
      {
        kind: "volume",
        title: "Nager 50 séances",
        sport: "swimming",
        metric: "sessions",
        target: 50,
        startsOn: "2027-01-01",
        endsOn: "2027-06-30",
      },
      "owner",
    );
    await setGoalStatus(db.pool, dropped, "abandoned", "owner");

    const view = await loadObjectives(db.pool, today);
    const sport = view.cards.filter((c) => c.area === "sport");
    expect(sport.map((c) => c.id).sort()).toEqual([volume, race, dropped].sort());
    // Aucune séance : zéro sur trois cents, à mi-année, donc en retard.
    expect(sport.find((c) => c.id === volume)).toMatchObject({
      percent: 0,
      pace: "behind",
      href: `/sport/objectifs/${volume}`,
      status: "active",
    });
    // Une course ne se mesure pas avant le jour J.
    const raceCard = sport.find((c) => c.id === race)!;
    expect(raceCard).toMatchObject({ percent: null, pace: null, endsOn: "2027-10-10", status: "active" });
    expect(raceCard.detail).toContain("Semi d'Exemple");
    expect(sport.find((c) => c.id === dropped)!.status).toBe("abandoned");

    const summary = summarize(view.cards);
    expect(summary).toMatchObject({ active: 3, behind: 2, achieved: 0 });
    // Ce qui prend du retard est en tête.
    expect(view.cards[0]!.pace).toBe("behind");
  });

  it("une course dont le jour est passé sans résultat : échéance passée", async () => {
    const view = await loadObjectives(db.pool, "2027-10-20");
    expect(view.cards.find((c) => c.title === "Semi fictif")).toMatchObject({ pace: "late", percent: null });
  });
});
