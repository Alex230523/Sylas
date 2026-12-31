import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTransaction } from "@/lib/db";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { addDays, localDate } from "@/lib/time";
import { runAction } from "@/actions/run";
import { connectICloud } from "@/connectors/calendar-accounts";
import { pullCalendars } from "@/domains/calendar/sync";
import { listAdviceLog, recordAdvice } from "@/domains/sport/advice-log";
import { decideWeekAdvice, forgetAdviceHistory, weekAdvisor } from "@/domains/sport/advisor";
import { createRoutine } from "@/domains/sport/plan";
import { listPlannedSessions, planSession } from "@/domains/sport/planning";
import { FakeCalendarServer } from "../support/fake-calendar";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Le conseiller unique (31/12/2026), contre une vraie base : une proposition de règle se décide (acceptée,
 * la séance bouge ; refusée, elle ne revient pas), tout va à l'historique chiffré, et l'historique s'efface.
 * Séances fictives.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const day = (n: number) => addDays(today, n);
let routine = "";
const sessions: string[] = [];
const plan = async (n: number) =>
  (await planSession(db.pool, { section: "salle", routineId: routine, date: day(n), time: "18:00", durationMinutes: 60 }, "owner"))
    .sessions[0]!.workoutId;
const dayOf = async (id: string) => localDate((await listPlannedSessions(db.pool)).find((p) => p.workoutId === id)!.start);

beforeAll(async () => {
  db = await createTestDatabase("sport_conseiller_unique");
  const server = new FakeCalendarServer();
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
  routine = (await createRoutine(db.pool, { name: "A — Essai", content: null }, "owner")).id;
  // Quatre jours de suite avec une séance, sans repos : la règle propose de décaler la dernière.
  for (const n of [1, 2, 3, 4]) sessions.push(await plan(n));
});

afterAll(async () => {
  await db?.drop();
});

describe("conseil de la semaine", () => {
  it("propose de déplacer la dernière séance d'une série de quatre jours", async () => {
    const advisor = await weekAdvisor(db.pool, keyring);
    expect(advisor.overview).toBeNull();
    expect(advisor.lines).toHaveLength(1);
    expect(advisor.lines[0]).toMatchObject({ source: "rule", kind: "move", key: `rule:streak:${sessions[3]}:${day(4)}` });
    expect(advisor.lines[0]!.title).toContain("A — Essai");
  });

  it("une proposition inconnue refuse tout, sans rien écrire", async () => {
    const key = (await weekAdvisor(db.pool, keyring)).lines[0]!.key;
    await expect(
      decideWeekAdvice(db.pool, keyring, { keys: [key, "rule:streak:inconnue"], decision: "accepted" }, "owner"),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(await dayOf(sessions[3]!)).toBe(day(4));
    expect(await listAdviceLog(db.pool, keyring)).toEqual([]);
  });

  it("acceptée : la séance change de jour, la décision est à l'historique, l'événement ne dit rien de la séance", async () => {
    const line = (await weekAdvisor(db.pool, keyring)).lines[0]!;
    expect(await decideWeekAdvice(db.pool, keyring, { keys: [line.key], decision: "accepted" }, "owner")).toEqual({ decided: 1 });
    expect(await dayOf(sessions[3]!)).toBe(day(5));
    expect((await weekAdvisor(db.pool, keyring)).lines).toEqual([]);
    const [logged] = await listAdviceLog(db.pool, keyring);
    expect(logged).toMatchObject({ source: "rule", scope: "week", kind: "move", decision: "accepted", body: { title: line.title } });
    // En base, le texte est chiffré.
    const raw = (await db.pool.query<{ body_enc: string }>(`SELECT body_enc FROM sport_advice_log`)).rows[0]!.body_enc;
    expect(raw).not.toContain("Essai");
    const event = (await listEvents(db.pool, { type: "sport.advice_decided" }))[0]!;
    expect(event.payload).toEqual({ source: "rule", kind: "move", decision: "accepted" });
  });

  it("refusée : rien ne bouge, et la proposition ne revient pas", async () => {
    // Une séance le quatrième jour refait une série : cinq jours de suite, la règle vise la dernière.
    sessions.push(await plan(4));
    const line = (await weekAdvisor(db.pool, keyring)).lines[0]!;
    expect(line.key).toBe(`rule:streak:${sessions[3]}:${day(5)}`);
    await decideWeekAdvice(db.pool, keyring, { keys: [line.key], decision: "refused" }, "owner");
    expect(await dayOf(sessions[3]!)).toBe(day(5));
    expect((await weekAdvisor(db.pool, keyring)).lines).toEqual([]);
    const log = await listAdviceLog(db.pool, keyring);
    expect(log.map((l) => l.decision).sort()).toEqual(["accepted", "refused"]);
  });
});

describe("historique", () => {
  it("un conseil ne s'écrit qu'une fois ; décidé, il ne redevient pas « lu »", async () => {
    const record = {
      source: "ai",
      scope: "run",
      kind: "text",
      dedupeKey: "ai:text:run:essai",
      body: { title: "Course", why: "Texte fictif." },
    } as const;
    expect(await recordAdvice(db.pool, keyring, record)).toBe(true);
    expect(await recordAdvice(db.pool, keyring, record)).toBe(false);
    expect(await recordAdvice(db.pool, keyring, { ...record, decision: "refused" })).toBe(true);
    expect(await recordAdvice(db.pool, keyring, record)).toBe(false);
    const run = await listAdviceLog(db.pool, keyring, { scope: "run" });
    expect(run).toHaveLength(1);
    expect(run[0]).toMatchObject({ decision: "refused", body: { why: "Texte fictif." } });
  });

  it("s'efface ligne par ligne, puis en entier", async () => {
    const [first] = await listAdviceLog(db.pool, keyring, { scope: "run" });
    expect(await forgetAdviceHistory(db.pool, first!.id, "owner")).toEqual({ removed: 1 });
    expect(await forgetAdviceHistory(db.pool, "all", "owner")).toEqual({ removed: 2 });
    expect(await listAdviceLog(db.pool, keyring)).toEqual([]);
  });

  it("par l'action : Alex seul, un agent est refusé", async () => {
    const services = { keyring: () => keyring };
    const input = { keys: ["rule:streak:x"], decision: "refused" as const };
    await expect(
      runAction(db.pool, { kind: "agent", agentId: "assistant" }, "sport.advice.decide", input, {}, services),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(runAction(db.pool, { kind: "owner" }, "sport.advice.decide", input, {}, services)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});
