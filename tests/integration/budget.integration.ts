import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listAudit } from "@/lib/audit/audit";
import { aiReservedEur, readBudgetSettings, releaseAiReservation, reserveAiBudget } from "@/ai/budget";
import { callClaude, type AiDeps } from "@/ai/gateway";
import { MODELS } from "@/ai/models";
import { listModelPrices, loadPriceGrid, updateModelPrice } from "@/ai/prices";
import { setApiKey } from "@/ai/settings";
import {
  createFixedCost,
  deleteFixedCost,
  listFixedCosts,
  monthBudget,
  updateBudgetSettings,
  updateFixedCost,
} from "@/domains/budget/budget";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic } from "../support/fake-anthropic";

/**
 * Budget en euros (lot 13, ADR 0044) contre une vraie base : réglages,
 * coûts fixes, prix des modèles en base, et surtout la réservation sous
 * verrou — 50 appels lancés ensemble ne dépassent jamais le plafond.
 */
let db: TestDatabase;
let fake: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const NOW = new Date("2026-11-10T09:00:00Z");

const deps = (): AiDeps => ({ keyring, env: { SYLAS_ANTHROPIC_BASE_URL: fake.url }, now: () => NOW });

beforeAll(async () => {
  db = await createTestDatabase("budget");
  fake = await new FakeAnthropic().start();
  await setApiKey(db.pool, keyring, fake.apiKey, "owner");
});

afterAll(async () => {
  await fake?.stop();
  await db?.drop();
});

beforeEach(async () => {
  fake.requests.length = 0;
  fake.queue.length = 0;
  await db.pool.query(`DELETE FROM ai_calls`);
  await db.pool.query(`DELETE FROM ai_budget_reservations`);
  await db.pool.query(`DELETE FROM budget_fixed_costs`);
  await db.pool.query(`UPDATE budget_settings SET monthly_cap_eur = 10, ai_cap_eur = 2.5, usd_eur_rate = 1, ai_vat_rate = 0.21`);
});

describe("réglages du budget", () => {
  it("part de 10 € par mois, dont 2,50 € pour l'IA, au taux prudent de 1 € le dollar et 21 % de TVA", async () => {
    expect(await readBudgetSettings(db.pool)).toMatchObject({ monthlyCapEur: 10, aiCapEur: 2.5, usdEurRate: 1, aiVatRate: 0.21 });
  });

  it("enregistre un changement avec son événement (sans montant) et son audit", async () => {
    const settings = await updateBudgetSettings(db.pool, { aiCapEur: 3, usdEurRate: 0.87 }, "owner");
    expect(settings).toMatchObject({ monthlyCapEur: 10, aiCapEur: 3, usdEurRate: 0.87 });
    const event = (await db.pool.query(`SELECT payload FROM events WHERE type = 'budget.settings_updated' ORDER BY id DESC LIMIT 1`))
      .rows[0];
    expect(event.payload).toEqual({ fields: ["aiCapEur", "usdEurRate"] });
    expect((await listAudit(db.pool, { limit: 3 })).map((a) => a.action)).toContain("budget.settings_updated");
    await expect(updateBudgetSettings(db.pool, {}, "owner")).rejects.toThrow();
    await expect(updateBudgetSettings(db.pool, { aiVatRate: 2 }, "owner")).rejects.toThrow();
  });
});

describe("coûts fixes", () => {
  it("s'ajoutent, se suspendent et se suppriment ; le plafond de l'IA suit ce qu'ils laissent", async () => {
    const server = await createFixedCost(db.pool, { label: "Serveur (fictif)", kind: "hosting", monthlyEur: 7.25 }, "owner");
    let month = await monthBudget(db.pool, NOW);
    expect(month.fixedEur).toBe(7.25);
    expect(month.aiCapEur).toBe(2.5); // 10 − 7,25 = 2,75 ; la part de l'IA (2,50) est plus petite

    const storage = await createFixedCost(db.pool, { label: "Stockage (fictif)", kind: "storage", monthlyEur: 1.5 }, "owner");
    month = await monthBudget(db.pool, NOW);
    expect(month.aiCapEur).toBe(1.25); // 10 − 8,75

    await updateFixedCost(db.pool, storage, { active: false }, "owner");
    expect((await monthBudget(db.pool, NOW)).aiCapEur).toBe(2.5);
    expect((await listFixedCosts(db.pool)).map((c) => [c.label, c.active])).toEqual([
      ["Serveur (fictif)", true],
      ["Stockage (fictif)", false],
    ]);

    await deleteFixedCost(db.pool, storage, "owner");
    await expect(deleteFixedCost(db.pool, storage, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
    const kinds = (await db.pool.query(`SELECT payload FROM events WHERE type = 'budget.fixed_cost_changed' ORDER BY id`)).rows.map(
      (r) => r.payload,
    );
    expect(kinds.slice(-4)).toEqual([
      { action: "created", kind: "hosting" },
      { action: "created", kind: "storage" },
      { action: "updated", kind: "storage" },
      { action: "deleted", kind: "storage" },
    ]);
    await deleteFixedCost(db.pool, server, "owner");
  });

  it("au-delà du plafond global, l'IA est à l'arrêt", async () => {
    await createFixedCost(db.pool, { label: "Trop cher (fictif)", kind: "hosting", monthlyEur: 12 }, "owner");
    const month = await monthBudget(db.pool, NOW);
    expect(month).toMatchObject({ fixedOverCap: true, aiCapEur: 0 });
    await expect(callClaude(db.pool, deps(), simple(100))).rejects.toMatchObject({ reason: "budget" });
    expect(fake.requests).toHaveLength(0);
  });
});

function simple(maxTokens: number) {
  return {
    purpose: "tri" as const,
    system: "Tu tries des mails.",
    messages: [{ role: "user" as const, content: "Bonjour" }],
    maxTokens,
    actor: "system" as const,
  };
}

describe("réservation sous verrou", () => {
  it("50 réservations simultanées : seules celles qui tiennent passent, jamais une de trop", async () => {
    // 1 € le dollar, sans TVA : un plafond de 0,01 € tient exactement 10 réservations de 0,001 $.
    await updateBudgetSettings(db.pool, { aiCapEur: 0.01, aiVatRate: 0 }, "owner");
    const results = await Promise.all(
      Array.from({ length: 50 }, () => reserveAiBudget(db.pool, { purpose: "tri", worstCaseUsd: 0.001, now: NOW })),
    );
    expect(results.filter(Boolean)).toHaveLength(10);
    expect(await aiReservedEur(db.pool)).toBeCloseTo(0.01, 6);
    for (const r of results) if (r) await releaseAiReservation(db.pool, r.id);
    expect(await aiReservedEur(db.pool)).toBe(0);
  });

  it("50 appels simultanés à l'IA ne dépassent jamais le plafond, et ne laissent aucune réservation", async () => {
    // Pire coût d'un appel de 4 000 jetons de sortie chez Haiku : ~0,002 $ ; plafond : 0,01 €, soit 4 appels à la fois.
    await updateBudgetSettings(db.pool, { aiCapEur: 0.01, aiVatRate: 0 }, "owner");
    const outcomes = await Promise.allSettled(Array.from({ length: 50 }, () => callClaude(db.pool, deps(), simple(4000))));
    const ok = outcomes.filter((o) => o.status === "fulfilled").length;
    const refused = outcomes.filter((o) => o.status === "rejected" && (o.reason as { reason?: string }).reason === "budget").length;
    expect(ok).toBeGreaterThan(0);
    expect(ok + refused).toBe(50);
    expect(fake.requests).toHaveLength(ok);
    const spent = Number((await db.pool.query(`SELECT coalesce(sum(cost_eur), 0) AS s FROM ai_calls`)).rows[0].s);
    expect(spent).toBeLessThanOrEqual(0.01);
    expect(await aiReservedEur(db.pool)).toBe(0);
  });

  it("une réservation abandonnée depuis plus de 15 minutes ne compte plus", async () => {
    await updateBudgetSettings(db.pool, { aiCapEur: 0.01, aiVatRate: 0 }, "owner");
    await db.pool.query(
      `INSERT INTO ai_budget_reservations (purpose, amount_eur, created_at) VALUES ('tri', 5, now() - interval '20 minutes')`,
    );
    expect(await aiReservedEur(db.pool)).toBe(0);
    const reservation = await reserveAiBudget(db.pool, { purpose: "tri", worstCaseUsd: 0.001, now: NOW });
    expect(reservation).not.toBeNull();
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ai_budget_reservations`)).rows[0].n).toBe(1);
  });

  it("compte chaque appel en euros au taux et à la TVA du moment", async () => {
    await updateBudgetSettings(db.pool, { usdEurRate: 0.9, aiVatRate: 0.21 }, "owner");
    const result = await callClaude(db.pool, deps(), simple(100));
    // 1 000 jetons d'entrée et 100 de sortie chez Haiku 5.5 : 0,00015 $.
    expect(result.costUsd).toBeCloseTo(0.00015, 8);
    expect(result.costEur).toBeCloseTo(0.00015 * 0.9 * 1.21, 6);
    const row = (await db.pool.query(`SELECT cost_eur::float AS eur FROM ai_calls`)).rows[0];
    expect(row.eur).toBeCloseTo(result.costEur, 6);
    expect((await monthBudget(db.pool, NOW)).aiSpentEur).toBeCloseTo(result.costEur, 6);
  });
});

describe("prix des modèles en base", () => {
  it("part des prix relevés, se modifie sans toucher au code, et sert au coût des appels", async () => {
    const prices = await listModelPrices(db.pool);
    expect(prices.map((p) => p.model).sort()).toEqual([MODELS.haiku, MODELS.opus, MODELS.sonnet].sort());
    expect(prices.find((p) => p.model === MODELS.haiku)?.long?.above).toBe(100_000);

    await updateModelPrice(
      db.pool,
      { model: MODELS.haiku, inputUsd: 1, outputUsd: 5, cacheWriteUsd: 1.25, cacheReadUsd: 0.1, checkedOn: "2026-12-15" },
      "owner",
    );
    expect((await loadPriceGrid(db.pool))[MODELS.haiku]?.base.input).toBe(1);
    const result = await callClaude(db.pool, deps(), simple(100));
    expect(result.costUsd).toBeCloseTo((1000 * 1 + 100 * 5) / 1e6, 8);
    const event = (await db.pool.query(`SELECT payload FROM events WHERE type = 'ai.prices_updated' ORDER BY id DESC LIMIT 1`)).rows[0];
    expect(event.payload).toEqual({ model: MODELS.haiku });

    await expect(
      updateModelPrice(
        db.pool,
        { model: "modele-inconnu", inputUsd: 1, outputUsd: 1, cacheWriteUsd: 1, cacheReadUsd: 1, checkedOn: "2026-12-15" },
        "owner",
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await updateModelPrice(
      db.pool,
      { model: MODELS.haiku, inputUsd: 0.1, outputUsd: 0.5, cacheWriteUsd: 0.125, cacheReadUsd: 0.01, checkedOn: "2026-12-15" },
      "owner",
    );
  });
});

describe("le mois en un coup d'œil", () => {
  it("additionne coûts fixes et IA, et projette la fin du mois au rythme observé", async () => {
    await createFixedCost(db.pool, { label: "Serveur (fictif)", kind: "hosting", monthlyEur: 7.25 }, "owner");
    // 1 € d'IA dépensé en 10 jours de novembre (30 jours) : 3 € au rythme actuel, ramenés au plafond de 2,50 €.
    await db.pool.query(
      `INSERT INTO ai_calls (at, purpose, model, status, cost_usd, cost_eur, actor) VALUES ($1, 'assistant', $2, 'ok', 0.8, 1, 'system')`,
      [NOW, MODELS.sonnet],
    );
    const month = await monthBudget(db.pool, NOW);
    expect(month).toMatchObject({ fixedEur: 7.25, aiSpentEur: 1, totalEur: 8.25, aiForecastEur: 2.5, totalForecastEur: 9.75 });
    expect(month.usage.byPurpose[0]).toMatchObject({ purpose: "assistant", costEur: 1 });
  });
});
