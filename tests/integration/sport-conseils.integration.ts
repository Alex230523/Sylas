import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTransaction } from "@/lib/db";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listAudit } from "@/lib/audit/audit";
import { addDays, localDate, startOfWeek, zonedTimeToInstant } from "@/lib/time";
import { runAction } from "@/actions/run";
import { connectICloud } from "@/connectors/calendar-accounts";
import { saveConnector } from "@/connectors/store";
import { createLocalEvent } from "@/domains/calendar/events";
import { pullCalendars } from "@/domains/calendar/sync";
import { weekProposal, type CoachView } from "@/domains/sport/coach-store";
import { createGoal } from "@/domains/sport/goals";
import { createRoutine } from "@/domains/sport/plan";
import { listPlannedSessions } from "@/domains/sport/planning";
import { createRunTemplateFromPreset } from "@/domains/sport/run-templates";
import { createManualWorkout } from "@/domains/sport/workouts";
import { FakeCalendarServer } from "../support/fake-calendar";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Plan unique 44 : semaine proposée par des règles locales, option coupée par
 * défaut, budget de l'IA épuisé sans effet, Strava jamais lu, historique vide,
 * objectif proche, chevauchement, inscription tout ou rien. Données FICTIVES.
 */
let db: TestDatabase;
let server: FakeCalendarServer;
const keyring = parseKeyring(`test:${generateKey()}`);
const owner = { kind: "owner" } as const;
// La semaine prochaine : tous ses jours sont dans le futur, quel que soit le jour du test.
const weekStart = startOfWeek(addDays(localDate(), 7));
const monday = weekStart;
const friday = addDays(weekStart, 4);

const enabled = (view: CoachView) => {
  if (!view.enabled) throw new Error("conseils coupés");
  return view;
};
const aiCalls = async () => (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ai_calls`)).rows[0]!.n;
const plannedCount = async () => (await listPlannedSessions(db.pool, { from: weekStart, to: addDays(weekStart, 6) })).length;

beforeAll(async () => {
  db = await createTestDatabase("sport_conseils");
  server = new FakeCalendarServer();
  server.addCalendar("home", "Calendrier");
  await connectICloud(
    db.pool,
    keyring,
    { username: "alex@example.test", password: "abcd-efgh-ijkl-mnop" },
    "owner",
    {},
    async () => server,
  );
  await withTransaction(db.pool, (client) => pullCalendars(client, "icloud", server, { actor: "connector:icloud" }));
  await createRoutine(db.pool, { name: "A — Poussée (essai)" }, "owner");
  await createRoutine(db.pool, { name: "B — Tirage (essai)" }, "owner");
  for (const kind of ["easy", "intervals", "long"] as const) await createRunTemplateFromPreset(db.pool, kind, "owner");
});

afterAll(async () => {
  await db?.drop();
});

describe("option coupée", () => {
  it("par défaut, rien n'est proposé ni inscrit", async () => {
    expect(await weekProposal(db.pool, { weekStart })).toEqual({ enabled: false, weekStart });
    await expect(
      runAction(db.pool, owner, "sport.coach.apply", {
        weekStart,
        lines: [
          { section: "course", runTemplateId: "00000000-0000-4000-8000-000000000000", date: monday, time: "18:00", durationMinutes: 45 },
        ],
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("mode local seulement", () => {
  it("historique vide : deux séances courtes et les manques dits ; budget épuisé et Strava sans effet, aucun appel d'IA", async () => {
    await runAction(db.pool, owner, "sport.settings.update", { trainingWeekdays: [1, 3, 5], coachEnabled: true });
    const first = enabled(await weekProposal(db.pool, { weekStart }));
    expect(first.ai).toMatchObject({ mode: "local" });
    expect(first.proposal.baseline).toBeNull();
    expect(first.proposal.suggestions).toHaveLength(2);
    expect(first.proposal.suggestions.every((s) => s.minutes <= 45)).toBe(true);
    expect(first.proposal.missing).toContain("Aucune séance ces quatre dernières semaines : reprise prudente, deux séances courtes.");

    // Budget de l'IA épuisé, et une sortie de 30 km dans le cache de Strava : la proposition ne bouge pas.
    await db.pool.query(`UPDATE budget_settings SET ai_cap_eur = 0`);
    await saveConnector(db.pool, keyring, { id: "strava", kind: "strava", label: "Strava (essai)" });
    await db.pool.query(
      `INSERT INTO strava_activities (id, connector_id, name, sport_type, started_at, distance_m, moving_seconds)
       VALUES ('9000000001', 'strava', 'Sortie fictive', 'Run', $1, 30000, 9000)`,
      [zonedTimeToInstant(addDays(weekStart, -3), "08:00")],
    );
    const second = enabled(await weekProposal(db.pool, { weekStart }));
    expect(second.ai.budget).toBe("exhausted");
    expect(second.proposal).toEqual(first.proposal);
    expect(await aiCalls()).toBe(0);
  });
});

describe("avec un historique", () => {
  it("objectif proche : footings seulement, repos la veille de la course", async () => {
    // Des jours strictement passés : « lundi à 7 h » de cette semaine serait dans le futur si le test tourne lundi après minuit.
    for (let w = 1; w <= 4; w++) {
      const base = addDays(localDate(), -7 * w);
      await createManualWorkout(db.pool, { sport: "running", day: base, time: "07:00", durationMinutes: 50, distanceKm: 9 }, "owner");
      await createManualWorkout(
        db.pool,
        { sport: "running", day: addDays(base, -2), time: "07:00", durationMinutes: 70, distanceKm: 13 },
        "owner",
      );
    }
    const race = await createGoal(
      db.pool,
      { kind: "race", title: "10 km fictifs", eventName: "Boucle de Fictiville", raceOn: addDays(weekStart, 5), distanceKm: 10 },
      "owner",
    );
    const view = enabled(await weekProposal(db.pool, { weekStart }));
    expect(view.proposal.race).toMatchObject({ title: "Boucle de Fictiville", phase: "race-week" });
    expect(view.proposal.suggestions.length).toBeLessThanOrEqual(2);
    expect(view.proposal.suggestions.every((s) => s.runKind === "easy")).toBe(true);
    expect(view.proposal.suggestions.map((s) => s.date)).not.toContain(friday);
    // L'heure habituelle de course (7 h) vient de l'historique.
    expect(view.proposal.suggestions[0]!.time).toBe("07:00");
    await runAction(db.pool, owner, "sport.goal.update", { id: race, status: "abandoned" });
  });

  it("chevauchement : décalée autour d'un rendez-vous ; inscrite tout ou rien ; jamais doublée ensuite", async () => {
    // Le rendez-vous se pose sur la première suggestion, à son heure habituelle (7 h) : le nombre de séances
    // proposées dépend de l'historique, donc du jour de la semaine où le test tourne.
    const before = enabled(await weekProposal(db.pool, { weekStart })).proposal.suggestions[0]!;
    expect(before.time).toBe("07:00");
    const target = before.date;
    await createLocalEvent(db.pool, { title: "Rendez-vous fictif", startDate: target, startTime: "06:45", durationMinutes: 60 }, "owner");
    const view = enabled(await weekProposal(db.pool, { weekStart }));
    const moved = view.proposal.suggestions.find((s) => s.date === target)!;
    expect(moved.time).toBe("08:00");
    expect(moved.reasons).toContain("07:00 est pris dans l'agenda : à 08:00.");

    const lines = view.proposal.suggestions.map((s) => ({
      section: s.section,
      routineId: s.routineId,
      runTemplateId: s.runTemplateId,
      date: s.date,
      time: s.time,
      durationMinutes: s.minutes,
    }));
    // Une ligne modifiée par-dessus le rendez-vous : tout est refusé, rien n'est écrit.
    const clash = lines.map((l) => (l.date === target ? { ...l, time: "07:00" } : l));
    await expect(runAction(db.pool, owner, "sport.coach.apply", { weekStart, lines: clash })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await plannedCount()).toBe(0);
    // Deux lignes l'une sur l'autre : refusé aussi.
    await expect(runAction(db.pool, owner, "sport.coach.apply", { weekStart, lines: [lines[0]!, lines[0]!] })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    // Hors de la semaine : refusé.
    await expect(
      runAction(db.pool, owner, "sport.coach.apply", { weekStart, lines: [{ ...lines[0]!, date: addDays(weekStart, 7) }] }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });

    expect(await runAction(db.pool, owner, "sport.coach.apply", { weekStart, lines })).toEqual({ sessions: lines.length });
    expect(await plannedCount()).toBe(lines.length);
    expect((await listAudit(db.pool, { limit: 20 })).some((a) => a.action === "sport.week_planned")).toBe(true);

    // Relue : les jours inscrits sont pris, rien n'est proposé deux fois.
    const again = enabled(await weekProposal(db.pool, { weekStart }));
    const taken = new Set(lines.map((l) => l.date));
    expect(again.proposal.suggestions.filter((s) => taken.has(s.date))).toEqual([]);
    expect(again.proposal.notes.join(" ")).toContain(`${lines.length} prévue`);
  });

  it("séances autorisées : sans la course, la salle suit la rotation", async () => {
    const view = enabled(await weekProposal(db.pool, { weekStart: addDays(weekStart, 7), allowed: { course: false } }));
    expect(view.proposal.suggestions.length).toBeGreaterThan(0);
    expect(view.proposal.suggestions.every((s) => s.section === "salle")).toBe(true);
    expect(view.proposal.suggestions[0]!.reasons.join(" ")).toContain("la suivante de la rotation");
    expect(monday < addDays(weekStart, 7)).toBe(true);
  });
});
