import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { addDays, localDate } from "@/lib/time";
import { saveProvider } from "@/ai/routing";
import { setApiKey } from "@/ai/settings";
import { adviceAvailability, adviceFacts, clearAdvice, readAdvice, refreshAdvice } from "@/domains/sport/ai-advice";
import { createGoal } from "@/domains/sport/goals";
import { createManualWorkout } from "@/domains/sport/workouts";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";

/**
 * Conseil sport par IA (ADR 0079) contre le faux serveur Claude : rien ne part tant qu'Alex n'a pas coché
 * « Sport et forme » ; une fois coché, seuls les faits prévus partent (jamais le cache Strava) ; le conseil est
 * validé, gardé chiffré, et s'efface. Données FICTIVES.
 */
let db: TestDatabase;
let ai: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const deps = () => ({ keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } });
const today = localDate();
const answer = (run: unknown[] = []) => ({
  overview: { headline: "Tu es dans le rythme", text: "Deux sorties cette semaine. Garde la prochaine facile." },
  week: { text: "Quatre semaines régulières." },
  gym: { review: "", next: [{ ref: "e9", proposal: "4 × 8 à 65 kg", why: "inventé : cet exercice n'existe pas" }] },
  run: { gap: "Il te manque quelques secondes par kilomètre.", next: run },
});
const anthropicCategories = async (categories: string[]) =>
  saveProvider(db.pool, { provider: "anthropic", enabled: true, categories, baseUrl: null } as never, "owner");

beforeAll(async () => {
  db = await createTestDatabase("conseil_sport_ia");
  ai = await new FakeAnthropic().start();
  await setApiKey(db.pool, keyring, ai.apiKey, "owner");
  await db.pool.query(`UPDATE budget_settings SET monthly_cap_eur = 1000, ai_cap_eur = 10, usd_eur_rate = 1, ai_vat_rate = 0`);
  await createManualWorkout(
    db.pool,
    { sport: "running", day: addDays(today, -2), time: "07:00", durationMinutes: 45, distanceKm: 8.2 },
    "owner",
  );
  await createManualWorkout(
    db.pool,
    { sport: "running", day: addDays(today, -9), time: "07:00", durationMinutes: 40, distanceKm: 7 },
    "owner",
  );
  await createGoal(
    db.pool,
    { kind: "race", title: "10 km de Fictiville", sport: "running", raceOn: addDays(today, 26), distanceKm: 10, targetMinutes: 52 },
    "owner",
  );
  // Une activité dans le cache de l'API Strava : elle ne doit jamais partir.
  await db.pool.query(`INSERT INTO connectors (id, kind, label, enabled) VALUES ('strava', 'strava', 'Strava', true)`);
  await db.pool.query(
    `INSERT INTO strava_activities (id, connector_id, name, sport_type, started_at, distance_m) VALUES ('991', 'strava', 'SortieSecreteStrava', 'Run', now() - interval '1 day', 12345)`,
  );
});

afterAll(async () => {
  await ai?.stop();
  await db?.drop();
});

beforeEach(() => {
  ai.requests.length = 0;
  ai.queue.length = 0;
});

describe("avant l'accord d'Alex", () => {
  it("par défaut, Claude ne reçoit pas « Sport et forme » : le conseil est refusé sans aucun appel", async () => {
    expect(await adviceAvailability(db.pool)).toMatchObject({ available: false, reason: expect.stringContaining("sport et forme") });
    await expect(refreshAdvice(db.pool, deps(), "owner")).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(ai.requests).toHaveLength(0);
    expect(await readAdvice(db.pool, keyring)).toBeNull();
  });
});

describe("une fois « Sport et forme » coché pour Claude", () => {
  beforeAll(async () => {
    await anthropicCategories(["publique", "personnelle", "tiers", "finances", "sante"]);
  });

  it("les faits : séances, semaines, objectif ; jamais le cache Strava", async () => {
    const { facts } = await adviceFacts(db.pool, keyring, today);
    expect(facts.weeks).toHaveLength(5);
    expect(facts.recent).toHaveLength(2);
    expect(facts.recent[0]).toMatchObject({ km: 8.2, minutes: 45, pace: "5:29 /km" });
    expect(facts.goals[0]).toMatchObject({ title: "10 km de Fictiville", daysLeft: 26, km: 10, targetPace: "5:12 /km" });
    expect(JSON.stringify(facts)).not.toMatch(/SortieSecreteStrava|12345|12\.3/);
  });

  it("le conseil part, sans outil, les faits entre balises ; la réponse est filtrée puis gardée chiffrée", async () => {
    expect(await adviceAvailability(db.pool)).toMatchObject({ available: true, provider: "anthropic", local: false });
    ai.queue.push(
      reply.json(
        answer([
          { day: addDays(today, 2), session: "6 km facile", why: "Récupérer" },
          { day: addDays(today, 40), session: "Trop loin", why: "hors des dix jours" },
          { day: "demain", session: "Date illisible", why: "écartée" },
        ]),
      ),
    );
    const stored = await refreshAdvice(db.pool, deps(), "owner");
    expect(ai.requests).toHaveLength(1);
    const body = ai.requests[0]!.body;
    const sent = JSON.stringify(body);
    expect(sent).toContain("<faits>");
    expect(sent).toContain("10 km de Fictiville");
    expect(sent).not.toMatch(/SortieSecreteStrava/);
    expect(body.tools ?? []).toHaveLength(0);
    // Exercice inconnu et sorties hors période écartés.
    expect(stored.advice.gym.next).toEqual([]);
    expect(stored.advice.run.next).toEqual([{ day: addDays(today, 2), session: "6 km facile", why: "Récupérer" }]);
    const row = (await db.pool.query<{ advice_enc: string }>(`SELECT advice_enc FROM sport_ai_advice`)).rows[0]!;
    expect(row.advice_enc).not.toContain("rythme");
    expect((await readAdvice(db.pool, keyring))?.advice.overview.headline).toBe("Tu es dans le rythme");
    const audit = await db.pool.query<{ details: unknown }>(`SELECT details FROM audit_log WHERE action = 'sport.ai_advice_generated'`);
    expect(JSON.stringify(audit.rows)).not.toContain("rythme");
  });

  it("une réponse hors format ne remplace pas le conseil gardé", async () => {
    ai.queue.push(
      reply.json({ overview: { headline: "", text: "" }, week: { text: "" }, gym: { review: "", next: [] }, run: { gap: "", next: [] } }),
    );
    await expect(refreshAdvice(db.pool, deps(), "owner")).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect((await readAdvice(db.pool, keyring))?.advice.overview.headline).toBe("Tu es dans le rythme");
  });

  it("décoché : plus aucun appel ; le conseil s'efface à la demande", async () => {
    await anthropicCategories(["publique", "personnelle", "tiers", "finances"]);
    await expect(refreshAdvice(db.pool, deps(), "owner")).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(ai.requests).toHaveLength(0);
    await clearAdvice(db.pool, "owner");
    expect(await readAdvice(db.pool, keyring)).toBeNull();
  });
});
