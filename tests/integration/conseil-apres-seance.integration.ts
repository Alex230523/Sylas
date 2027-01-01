import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { addDays, localDate } from "@/lib/time";
import { saveProvider } from "@/ai/routing";
import { setApiKey } from "@/ai/settings";
import { BUILTIN_HANDLERS } from "@/automations/builtin";
import { BUILTIN_RULES } from "@/automations/catalog";
import { adviceAfterWorkout } from "@/automations/sport-reminders";
import { readAdvice } from "@/domains/sport/ai-advice";
import { createManualWorkout } from "@/domains/sport/workouts";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";

/**
 * « Conseil réécrit après chaque séance » (ADR 0083) contre le faux serveur Claude : rien ne part sans la
 * catégorie « Sport et forme » ; une séance récente fait réécrire le conseil ; plusieurs séances d'un coup,
 * une seule réécriture ; une vieille séance, aucune. Données FICTIVES.
 */
let db: TestDatabase;
let ai: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const deps = () => ({ keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } });
const today = localDate();
const now = () => new Date();
const answer = (headline: string) => ({
  overview: { headline, text: "Deux sorties cette semaine." },
  week: { text: "" },
  month: { text: "" },
  gym: { review: "", next: [] },
  run: { gap: "", next: [] },
  plan: [],
});
const run = (daysAgo: number, time = "06:00") =>
  createManualWorkout(db.pool, { sport: "running", day: addDays(today, -daysAgo), time, durationMinutes: 40, distanceKm: 7 }, "owner");
const categories = (list: string[]) =>
  saveProvider(db.pool, { provider: "anthropic", enabled: true, categories: list, baseUrl: null } as never, "owner");

beforeAll(async () => {
  db = await createTestDatabase("conseil_apres_seance");
  ai = await new FakeAnthropic().start();
  await setApiKey(db.pool, keyring, ai.apiKey, "owner");
  await db.pool.query(`UPDATE budget_settings SET monthly_cap_eur = 1000, ai_cap_eur = 10, usd_eur_rate = 1, ai_vat_rate = 0`);
});
afterAll(async () => {
  await ai?.stop();
  await db?.drop();
});

describe("conseil réécrit après chaque séance", () => {
  it("la règle est au catalogue, allumée, déclarée comme usage de l'IA, avec son gestionnaire", () => {
    const rule = BUILTIN_RULES.find((r) => r.id === "conseil-apres-seance");
    expect(rule).toMatchObject({ events: ["sport.workout_recorded"], defaultEnabled: true, ai: "conseil-sport", modules: ["sport"] });
    expect(BUILTIN_HANDLERS["conseil-apres-seance"]?.onEvent).toBeTypeOf("function");
  });

  it("sans « Sport et forme » coché : rien ne part", async () => {
    const id = await run(1);
    expect(await adviceAfterWorkout(db.pool, deps(), id, "system", now(), false)).toEqual({
      written: false,
      reason: "conseil par IA pas activé",
    });
    expect(ai.requests).toHaveLength(0);
  });

  it("une fois coché : une séance récente fait écrire le conseil, gardé chiffré", async () => {
    await categories(["publique", "personnelle", "sante"]);
    const id = await run(1, "07:00");
    ai.queue.push(reply.json(answer("Premier avis")));
    expect(await adviceAfterWorkout(db.pool, deps(), id, "system", now(), false)).toEqual({ written: true });
    expect(ai.requests).toHaveLength(1);
    expect(ai.requests[0]!.body.tools ?? []).toHaveLength(0);
    expect((await readAdvice(db.pool, keyring))?.advice.overview.headline).toBe("Premier avis");
    // « Garde l'historique » : le conseil écrit par la règle est noté à l'historique du conseiller, chiffré.
    const log = await db.pool.query<{ source: string; scope: string; body_enc: string }>(
      `SELECT source, scope, body_enc FROM sport_advice_log`,
    );
    expect(log.rows.map((r) => [r.source, r.scope])).toEqual([["ai", "week"]]);
    expect(log.rows[0]!.body_enc).not.toContain("Premier avis");
  });

  it("plusieurs séances reçues d'un coup : une seule réécriture", async () => {
    // Hier, pas aujourd'hui : une séance de 00 h 05 lancée juste après minuit finirait dans le futur, et le
    // conseil à peine écrit la compterait comme nouvelle.
    const first = await run(1, "00:05");
    const second = await run(1, "00:10");
    ai.queue.push(reply.json(answer("Deuxième avis")));
    expect((await adviceAfterWorkout(db.pool, deps(), first, "system", now(), false)).written).toBe(true);
    expect(await adviceAfterWorkout(db.pool, deps(), second, "system", now(), false)).toEqual({
      written: false,
      reason: "le conseil connaît déjà cette séance",
    });
    expect(ai.requests).toHaveLength(2);
    expect((await readAdvice(db.pool, keyring))?.advice.overview.headline).toBe("Deuxième avis");
    // Le premier avis reste à l'historique à côté du second.
    expect((await db.pool.query(`SELECT 1 FROM sport_advice_log WHERE source = 'ai' AND scope = 'week'`)).rowCount).toBe(2);
  });

  it("une vieille séance (historique importé) ne réécrit rien ; l'essai à blanc n'appelle pas l'IA", async () => {
    const old = await run(20);
    expect(await adviceAfterWorkout(db.pool, deps(), old, "system", now(), false)).toEqual({ written: false, reason: "séance ancienne" });
    const fresh = await run(1, "08:00");
    expect(await adviceAfterWorkout(db.pool, deps(), fresh, "system", now(), true)).toEqual({ written: true });
    expect(ai.requests).toHaveLength(2);
  });

  it("une réponse illisible de l'IA n'est pas une panne : l'ancien conseil reste", async () => {
    const id = await run(1, "09:00");
    ai.queue.push(
      reply.json({ overview: { headline: "", text: "" }, week: { text: "" }, gym: { review: "", next: [] }, run: { gap: "", next: [] } }),
    );
    expect(await adviceAfterWorkout(db.pool, deps(), id, "system", now(), false)).toEqual({
      written: false,
      reason: "l'IA n'a pas pu écrire le conseil",
    });
    expect((await readAdvice(db.pool, keyring))?.advice.overview.headline).toBe("Deuxième avis");
  });
});
