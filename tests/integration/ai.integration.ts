import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listAudit } from "@/lib/audit/audit";
import { listNotifications } from "@/lib/notifications/notifications";
import { AiCallError, AiUnavailableError, callClaude, callClaudeJson, type AiDeps } from "@/ai/gateway";
import { getAiSettings, monthUsage, resolveApiKey, setApiKey } from "@/ai/settings";
import { updateBudgetSettings } from "@/domains/budget/budget";
import { MODELS } from "@/ai/models";
import { PLACEHOLDERS } from "@/ai/redact";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";

/**
 * Passerelle vers Claude (ADR 0017) contre un faux serveur de l'API :
 * clé (serveur ou Réglages › IA), plafond mensuel, masquage avant l'envoi,
 * journal des appels et audit sans contenu, refus et erreurs.
 */
let db: TestDatabase;
let fake: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const NOW = new Date("2026-11-10T09:00:00Z");

function deps(env: Record<string, string> = {}): AiDeps {
  return { keyring, env: { SYLAS_ANTHROPIC_BASE_URL: fake.url, ...env }, now: () => NOW };
}

const simple = (text = "Bonjour") => ({
  purpose: "tri" as const,
  system: "Tu tries des mails.",
  messages: [{ role: "user" as const, content: text }],
  maxTokens: 200,
  actor: "system" as const,
});

beforeAll(async () => {
  db = await createTestDatabase("ai");
  fake = await new FakeAnthropic().start();
});

afterAll(async () => {
  await fake?.stop();
  await db?.drop();
});

beforeEach(async () => {
  fake.requests.length = 0;
  fake.queue.length = 0;
  await db.pool.query(`DELETE FROM ai_calls`);
  await db.pool.query(`DELETE FROM notifications`);
  await db.pool.query(`DELETE FROM ai_budget_reservations`);
  await db.pool.query(`DELETE FROM budget_fixed_costs`);
  // Un euro pour un dollar, sans TVA : les montants des tests se lisent dans les deux monnaies.
  await db.pool.query(`UPDATE budget_settings SET monthly_cap_eur = 1000, ai_cap_eur = 10, usd_eur_rate = 1, ai_vat_rate = 0`);
});

describe("clé API", () => {
  it("refuse d'appeler sans clé, sans rien envoyer ni journaliser", async () => {
    await expect(callClaude(db.pool, deps(), simple())).rejects.toMatchObject({ name: "AiUnavailableError", reason: "no_key" });
    expect(fake.requests).toHaveLength(0);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ai_calls`)).rows[0].n).toBe(0);
  });

  it("chiffre la clé saisie dans SYLAS, la sert à l'appel, et laisse passer devant celle du serveur", async () => {
    await expect(setApiKey(db.pool, keyring, "pas-une-cle", "owner")).rejects.toThrow();
    await setApiKey(db.pool, keyring, fake.apiKey, "owner");
    const stored = (await db.pool.query(`SELECT api_key_encrypted FROM ai_settings`)).rows[0].api_key_encrypted as string;
    expect(stored).not.toContain("sk-ant");
    expect(await getAiSettings(db.pool, {})).toMatchObject({ keySource: "sylas", keyHint: fake.apiKey.slice(-4) });
    expect(await resolveApiKey(db.pool, keyring, {})).toBe(fake.apiKey);
    expect(await resolveApiKey(db.pool, keyring, { ANTHROPIC_API_KEY: "sk-ant-serveur" })).toBe("sk-ant-serveur");
    expect((await getAiSettings(db.pool, { ANTHROPIC_API_KEY: "sk-ant-serveur" })).keySource).toBe("server");
    const audits = await listAudit(db.pool, { limit: 5 });
    expect(audits.find((a) => a.action === "ai.key_updated")?.details).toEqual({ action: "set" });
    expect(JSON.stringify(audits)).not.toContain(fake.apiKey);
  });
});

describe("appel", () => {
  beforeEach(async () => {
    await setApiKey(db.pool, keyring, fake.apiKey, "owner");
  });

  it("applique le modèle et l'effort de l'usage, met le prompt système en cache, journalise sans contenu", async () => {
    fake.queue.push(reply.text("Classé.", { input_tokens: 2000, output_tokens: 300 }));
    const result = await callClaude(db.pool, deps(), { ...simple(), system: "Consignes. ".repeat(200) });
    const sent = fake.requests[0]!.body;
    expect(sent.model).toBe(MODELS.haiku);
    expect(sent.thinking).toEqual({ type: "disabled" });
    expect(sent.output_config).toEqual({ effort: "low" });
    expect(Array.isArray(sent.system) && sent.system[0]?.cache_control).toEqual({ type: "ephemeral" });
    expect(result.costUsd).toBeCloseTo(0.00035, 8);

    const call = (
      await db.pool.query(`SELECT purpose, model, status, input_tokens, output_tokens, cost_usd::float AS cost, request_id FROM ai_calls`)
    ).rows[0];
    expect(call).toMatchObject({ purpose: "tri", model: MODELS.haiku, status: "ok", input_tokens: 2000, output_tokens: 300 });
    expect(call.cost).toBeCloseTo(0.00035, 8);
    expect(call.request_id).toMatch(/^req_fake_/);
    const audit = (await listAudit(db.pool, { limit: 1 }))[0]!;
    expect(audit.action).toBe("ai.called");
    expect(audit.details).toMatchObject({ purpose: "tri", status: "ok", redactions: 0 });
    expect(JSON.stringify(audit)).not.toContain("Bonjour");
  });

  it("masque IBAN et carte avant l'envoi, quel que soit le module appelant", async () => {
    await callClaude(db.pool, deps(), simple("Payer sur BE68 5390 0754 7034 avec la carte 4111 1111 1111 1111."));
    const sent = fake.lastUserText();
    expect(sent).not.toContain("5390");
    expect(sent).not.toContain("4111");
    expect(sent).toContain(PLACEHOLDERS.iban);
    expect((await listAudit(db.pool, { limit: 1 }))[0]!.details).toMatchObject({ redactions: 2 });
  });

  it("lit une réponse JSON validée, et refuse une réponse hors format", async () => {
    const schema = z.object({ type: z.enum(["action", "info"]) });
    const jsonRequest = { ...simple(), jsonSchema: { type: "object" } };
    fake.queue.push(reply.json({ type: "info" }));
    const ok = await callClaudeJson(db.pool, deps(), jsonRequest, (v) => schema.parse(v));
    expect(ok.value).toEqual({ type: "info" });
    expect(fake.requests[0]!.body.output_config?.format).toEqual({ type: "json_schema", schema: { type: "object" } });

    fake.queue.push(reply.json({ type: "inconnu" }));
    await expect(callClaudeJson(db.pool, deps(), jsonRequest, (v) => schema.parse(v))).rejects.toThrow(AiCallError);
    fake.queue.push(reply.text("pas du json"));
    await expect(callClaudeJson(db.pool, deps(), jsonRequest, (v) => schema.parse(v))).rejects.toThrow(/illisible/);
  });

  it("note un refus et une erreur de l'API, sans les cacher", async () => {
    fake.queue.push(reply.refusal());
    await expect(callClaude(db.pool, deps(), simple())).rejects.toThrow(/refusé/);
    fake.queue.push(reply.error(401, "authentication_error"));
    await expect(callClaude(db.pool, deps(), simple())).rejects.toThrow(/Réglages › IA/);
    const statuses = (await db.pool.query(`SELECT status FROM ai_calls ORDER BY id`)).rows.map((r) => r.status);
    expect(statuses).toEqual(["refused", "error"]);
  });
});

describe("plafond mensuel", () => {
  beforeEach(async () => {
    await setApiKey(db.pool, keyring, fake.apiKey, "owner");
  });

  it("bloque un appel qui dépasserait le plafond, et prévient Alex une seule fois", async () => {
    await updateBudgetSettings(db.pool, { aiCapEur: 0.05 }, "owner");
    await db.pool.query(
      `INSERT INTO ai_calls (at, purpose, model, status, cost_usd, cost_eur, actor) VALUES ($1, 'briefing', $2, 'ok', 0.0499, 0.0499, 'system')`,
      [NOW, MODELS.sonnet],
    );
    for (let i = 0; i < 2; i++) {
      await expect(callClaude(db.pool, deps(), { ...simple(), purpose: "briefing", maxTokens: 1500 })).rejects.toBeInstanceOf(
        AiUnavailableError,
      );
    }
    expect(fake.requests).toHaveLength(0);
    const alerts = (await listNotifications(db.pool)).filter((n) => n.title === "Plafond mensuel de l'IA atteint");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ level: "warning", push: true, href: "/reglages/budget" });
  });

  it("ne compte que le mois civil en cours (heure de Bruxelles)", async () => {
    await updateBudgetSettings(db.pool, { aiCapEur: 1 }, "owner");
    // 31 octobre à 23 h 30 à Bruxelles : mois précédent.
    await db.pool.query(
      `INSERT INTO ai_calls (at, purpose, model, status, cost_usd, cost_eur, actor) VALUES ('2026-10-31T22:30:00Z', 'tri', $1, 'ok', 5, 5, 'system')`,
      [MODELS.haiku],
    );
    await callClaude(db.pool, deps(), simple());
    const usage = await monthUsage(db.pool, NOW);
    expect(usage.calls).toBe(1);
    expect(usage.byPurpose[0]).toMatchObject({ purpose: "tri", label: "Tri des mails", calls: 1 });
  });

  it("prévient à 80 % du plafond", async () => {
    await updateBudgetSettings(db.pool, { aiCapEur: 0.01 }, "owner");
    await db.pool.query(
      `INSERT INTO ai_calls (at, purpose, model, status, cost_usd, cost_eur, actor) VALUES ($1, 'tri', $2, 'ok', 0.0079, 0.0079, 'system')`,
      [NOW, MODELS.haiku],
    );
    fake.queue.push(reply.text("ok", { input_tokens: 2000, output_tokens: 100 }));
    await callClaude(db.pool, deps(), { ...simple(), maxTokens: 100 });
    expect((await listNotifications(db.pool)).map((n) => n.title)).toContain("80 % du plafond de l'IA utilisé ce mois-ci");
  });
});
