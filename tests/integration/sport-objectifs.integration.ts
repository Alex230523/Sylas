import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { addDays, localDate } from "@/lib/time";
import { runAction } from "@/actions/run";
import { trophySweep } from "@/automations/memory-reminders";
import { awardTrophy, listTrophies, removeTrophy, trophyForEvent } from "@/domains/halloffame/trophies";
import { ingestHealthExport } from "@/domains/sport/apple-health";
import { createGoal, evaluateGoals, getGoal, listMedals } from "@/domains/sport/goals";
import { createManualWorkout } from "@/domains/sport/workouts";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Plan unique 43 : objectifs datés (épreuve, étapes, compte à rebours),
 * résultat confirmé et inscription au Hall of Fame sur option, une seule
 * fois. Données FICTIVES, dates relatives au jour du test.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const yesterday = addDays(today, -1);
const owner = { kind: "owner" } as const;
const agent = { kind: "agent", agentId: "assistant" } as const;

const hae = (date: Date) => `${date.toISOString().slice(0, 19).replace("T", " ")} +0000`;
const body = (workouts: unknown[]) => ({ data: { workouts, metrics: [] } });
const sportTrophies = async (goalId: string) =>
  (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM trophies WHERE code = $1`, [`objectif-sport-${goalId}`])).rows[0]!.n;
const occurredAt = new Date();

beforeAll(async () => {
  db = await createTestDatabase("sport_objectifs");
});

afterAll(async () => {
  await db?.drop();
});

describe("objectif daté : épreuve, étapes, compte à rebours", () => {
  it("se crée avec son épreuve et ses étapes ; l'option Hall of Fame est désactivée par défaut", async () => {
    const id = await createGoal(
      db.pool,
      {
        kind: "race",
        title: "Courir un semi fictif",
        eventName: "Semi de Fictiville",
        sport: "running",
        raceOn: addDays(today, 40),
        distanceKm: 21.1,
        targetMinutes: 120,
        steps: [
          { label: "Sortie de 10 km", distanceKm: 10, dueOn: addDays(today, 10) },
          { label: "Dossard retiré", dueOn: addDays(today, 35) },
        ],
      },
      "owner",
    );
    const goal = (await getGoal(db.pool, id, today))!;
    expect(goal).toMatchObject({
      eventName: "Semi de Fictiville",
      hallOfFame: false,
      state: "upcoming",
      countdown: { days: 40, label: "dans 5 semaines et 5 jours" },
      resultConfirmedAt: null,
      trophyId: null,
    });
    expect(goal.steps.map((s) => [s.label, s.state])).toEqual([
      ["Sortie de 10 km", "pending"],
      ["Dossard retiré", "pending"],
    ]);

    // Une sortie de 10 km atteint la première étape ; la seconde se coche à la main. La sortie est d'hier, et la
    // préparation commencée avant-hier : « aujourd'hui à 7 h » serait dans le futur si le test tourne après minuit.
    await db.pool.query(`UPDATE items SET created_at = now() - interval '2 days' WHERE id = $1`, [id]);
    const run = await createManualWorkout(
      db.pool,
      { sport: "running", day: yesterday, time: "07:00", durationMinutes: 55, distanceKm: 10 },
      "owner",
    );
    const dossard = goal.steps[1]!;
    await runAction(db.pool, owner, "sport.goal.step", { id, stepId: dossard.id, done: true });
    const after = (await getGoal(db.pool, id, today))!;
    expect(after.steps.map((s) => [s.state, s.itemId])).toEqual([
      ["reached", run],
      ["reached", null],
    ]);
    expect(after.longest?.itemId).toBe(run);
    await runAction(db.pool, owner, "sport.goal.step", { id, stepId: dossard.id, done: false });
    expect((await getGoal(db.pool, id, today))!.steps[1]!.state).toBe("pending");
  });

  it("se modifie champ par champ, sans toucher au reste ; les coches manuelles survivent à la liste d'étapes", async () => {
    const id = await createGoal(
      db.pool,
      { kind: "race", title: "10 km fictifs", raceOn: addDays(today, 20), distanceKm: 10, steps: [{ label: "Repérage du parcours" }] },
      "owner",
    );
    const step = (await getGoal(db.pool, id, today))!.steps[0]!;
    await runAction(db.pool, owner, "sport.goal.step", { id, stepId: step.id, done: true });
    await runAction(db.pool, owner, "sport.goal.update", {
      id,
      title: "10 km fictifs, version 2",
      eventName: "Boucle de Fictiville",
      targetMinutes: 50,
      steps: [{ label: "Repérage du parcours" }, { label: "Sortie de 8 km", distanceKm: 8 }],
    });
    const goal = (await getGoal(db.pool, id, today))!;
    expect(goal).toMatchObject({
      title: "10 km fictifs, version 2",
      eventName: "Boucle de Fictiville",
      raceTargetSeconds: 3000,
      raceDistanceM: 10_000,
    });
    expect(goal.steps.map((s) => [s.label, s.doneOn])).toEqual([
      ["Repérage du parcours", today],
      ["Sortie de 8 km", null],
    ]);
    // Rien à modifier : refusé ; un objectif de volume n'a pas d'épreuve.
    await expect(runAction(db.pool, owner, "sport.goal.update", { id })).rejects.toThrow(/rien à modifier/);
    const volume = await createGoal(
      db.pool,
      {
        kind: "volume",
        title: "100 km fictifs",
        sport: "running",
        metric: "distance",
        target: 100,
        startsOn: today,
        endsOn: addDays(today, 60),
      },
      "owner",
    );
    await expect(runAction(db.pool, owner, "sport.goal.update", { id: volume, eventName: "Non" })).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
  });
});

describe("abandon et date passée", () => {
  it("un objectif abandonné ne se confirme pas ; repris, sa date passée attend un temps", async () => {
    const id = await createGoal(db.pool, { kind: "race", title: "Corrida fictive", raceOn: addDays(today, -3), distanceKm: 8 }, "owner");
    expect((await getGoal(db.pool, id, today))!).toMatchObject({ state: "past", countdown: { label: "passée depuis 3 jours" } });
    await runAction(db.pool, owner, "sport.goal.update", { id, status: "abandoned" });
    expect((await getGoal(db.pool, id, today))!.state).toBe("abandoned");
    await expect(runAction(db.pool, owner, "sport.goal.confirm", { id, seconds: 2400 })).rejects.toMatchObject({ code: "CONFLICT" });
    await runAction(db.pool, owner, "sport.goal.update", { id, status: "active" });
    // Sans séance ni temps : il faut écrire le temps.
    await expect(runAction(db.pool, owner, "sport.goal.confirm", { id })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    // Couru sans montre : le temps officiel suffit.
    expect(await runAction(db.pool, owner, "sport.goal.confirm", { id, seconds: 2400 })).toEqual({ changed: true, inscribed: false });
    const goal = (await getGoal(db.pool, id, today))!;
    expect(goal).toMatchObject({ status: "achieved", state: "confirmed", resultSeconds: 2400, trophyId: null });
    // Option désactivée : aucun trophée, ni par la règle ni par le rattrapage.
    expect(await trophyForEvent(db.pool, { type: "sport.goal_confirmed", itemId: id, payload: {}, occurredAt })).toBeNull();
    await trophySweep(db.pool, "automation:trophees-automatiques", today, false);
    expect(await sportTrophies(id)).toBe(0);
    // Confirmé : le jour et la distance ne bougent plus.
    await expect(runAction(db.pool, owner, "sport.goal.update", { id, raceOn: addDays(today, -2) })).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("une course à venir ne se confirme pas", async () => {
    const id = await createGoal(
      db.pool,
      { kind: "race", title: "Course à venir fictive", raceOn: addDays(today, 5), distanceKm: 5 },
      "owner",
    );
    await expect(runAction(db.pool, owner, "sport.goal.confirm", { id, seconds: 1500 })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("changer le jour d'une course trouvée mais pas confirmée la remet en cours", async () => {
    // Hier plutôt qu'aujourd'hui à midi : jamais dans le futur, quelle que soit l'heure du test.
    const id = await createGoal(db.pool, { kind: "race", title: "5 km d'hier fictif", raceOn: yesterday, distanceKm: 5 }, "owner");
    await createManualWorkout(db.pool, { sport: "running", day: yesterday, time: "12:00", durationMinutes: 26, distanceKm: 5.05 }, "owner");
    await evaluateGoals(db.pool, "owner", today);
    expect((await getGoal(db.pool, id, today))!.status).toBe("achieved");
    await runAction(db.pool, owner, "sport.goal.update", { id, raceOn: addDays(today, 7) });
    expect((await getGoal(db.pool, id, today))!).toMatchObject({ status: "active", resultItemId: null, state: "upcoming" });
  });
});

describe("double import et une seule inscription", () => {
  it("la même course reçue de Garmin et de l'iPhone, deux fois, donne un seul résultat et un seul trophée", async () => {
    const id = await createGoal(
      db.pool,
      { kind: "race", title: "Semi d'hier fictif", eventName: "Semi fictif", raceOn: yesterday, distanceKm: 21.1, hallOfFame: true },
      "owner",
    );
    const start = new Date(`${yesterday}T08:00:00Z`);
    const end = (minutes: number) => hae(new Date(start.getTime() + minutes * 60_000));
    const garmin = {
      id: "GARMIN-SEMI",
      name: "Running",
      start: hae(start),
      end: end(110),
      duration: 6600,
      distance: { qty: 21.2, units: "km" },
    };
    const iphone = {
      id: "IPHONE-SEMI",
      name: "Outdoor Run",
      start: hae(new Date(start.getTime() + 60_000)),
      end: end(110),
      duration: 6540,
    };
    await ingestHealthExport(db.pool, keyring, body([garmin, iphone]));
    await ingestHealthExport(db.pool, keyring, body([garmin, iphone]));
    const achieved = await evaluateGoals(db.pool, "owner", today);
    expect(achieved.filter((g) => g.id === id)).toHaveLength(1);
    expect(await evaluateGoals(db.pool, "owner", today)).toEqual([]);
    const goal = (await getGoal(db.pool, id, today))!;
    expect(goal).toMatchObject({ status: "achieved", state: "achieved", result: { durationSeconds: 6600 } });

    // Course trouvée mais pas confirmée : pas encore de trophée, même avec l'option.
    expect(await trophyForEvent(db.pool, { type: "sport.goal_achieved", itemId: id, payload: { kind: "race" }, occurredAt })).toBeNull();
    expect(await sportTrophies(id)).toBe(0);

    // Confirmé avec le temps de la séance : inscrit une fois.
    expect(await runAction(db.pool, owner, "sport.goal.confirm", { id })).toEqual({ changed: true, inscribed: true });
    // Deux fois, puis par la règle et le rattrapage : rien de plus.
    expect(await runAction(db.pool, owner, "sport.goal.confirm", { id })).toEqual({ changed: false, inscribed: false });
    const award = await trophyForEvent(db.pool, { type: "sport.goal_confirmed", itemId: id, payload: {}, occurredAt });
    expect(award).toMatchObject({ code: `objectif-sport-${id}`, title: "Semi fictif en 1 h 50 min 00 s", earnedOn: yesterday });
    expect(await awardTrophy(db.pool, award!, "automation:trophees-automatiques")).toMatchObject({ created: false });
    await trophySweep(db.pool, "automation:trophees-automatiques", today, false);
    await runAction(db.pool, owner, "sport.goal.update", { id, hallOfFame: true });
    expect(await sportTrophies(id)).toBe(1);
    const trophy = (await listTrophies(db.pool, {})).find((t) => t.code === `objectif-sport-${id}`)!;
    expect(trophy).toMatchObject({ category: "sport", sourceItemId: id, earnedOn: yesterday });
    expect((await getGoal(db.pool, id, today))!.trophyId).toBe(trophy.id);

    // Corriger le temps après l'inscription : refusé (le trophée garde son texte).
    await expect(runAction(db.pool, owner, "sport.goal.confirm", { id, seconds: 6500 })).rejects.toMatchObject({ code: "CONFLICT" });
    // Désactiver l'option ne retire pas le trophée ; un trophée retiré ne revient pas.
    await runAction(db.pool, owner, "sport.goal.update", { id, hallOfFame: false });
    expect(await sportTrophies(id)).toBe(1);
    await removeTrophy(db.pool, trophy.id, "owner");
    await runAction(db.pool, owner, "sport.goal.update", { id, hallOfFame: true });
    expect((await listTrophies(db.pool, {})).some((t) => t.code === `objectif-sport-${id}`)).toBe(false);
    expect((await listEvents(db.pool, { type: "sport.goal_confirmed", limit: 10 })).every((e) => Object.keys(e.payload).length === 0)).toBe(
      true,
    );
  });

  it("cocher l'option sur un résultat déjà confirmé l'inscrit, une fois ; un objectif de volume atteint aussi", async () => {
    const race = await createGoal(db.pool, { kind: "race", title: "Trail fictif", raceOn: addDays(today, -10), distanceKm: 12 }, "owner");
    await runAction(db.pool, owner, "sport.goal.confirm", { id: race, seconds: 4000 });
    expect(await runAction(db.pool, owner, "sport.goal.update", { id: race, hallOfFame: true })).toEqual({ inscribed: true });
    expect(await runAction(db.pool, owner, "sport.goal.update", { id: race, hallOfFame: true })).toEqual({ inscribed: false });
    expect(await sportTrophies(race)).toBe(1);

    const volume = await createGoal(
      db.pool,
      {
        kind: "volume",
        title: "Deux sorties fictives",
        sport: "running",
        metric: "sessions",
        target: 2,
        startsOn: yesterday,
        endsOn: addDays(today, 30),
        hallOfFame: true,
      },
      "owner",
    );
    await evaluateGoals(db.pool, "owner", today);
    expect((await getGoal(db.pool, volume, today))!.status).toBe("achieved");
    await trophySweep(db.pool, "automation:trophees-automatiques", today, false);
    await trophySweep(db.pool, "automation:trophees-automatiques", today, false);
    expect(await sportTrophies(volume)).toBe(1);
  });
});

describe("droits et médailles", () => {
  it("un agent ne confirme pas un résultat ; les médailles restent celles des séances", async () => {
    const id = await createGoal(db.pool, { kind: "race", title: "Course pour l'agent fictive", raceOn: yesterday, distanceKm: 3 }, "owner");
    await expect(runAction(db.pool, agent, "sport.goal.confirm", { id, seconds: 900 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await getGoal(db.pool, id, today))!.resultConfirmedAt).toBeNull();
    // Les médailles ne dépendent pas des objectifs : aucune n'est retirée ni ajoutée par une confirmation.
    const before = (await listMedals(db.pool)).map((m) => m.code);
    await runAction(db.pool, owner, "sport.goal.confirm", { id, seconds: 900 });
    expect((await listMedals(db.pool)).map((m) => m.code)).toEqual(before);
  });
});
