import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listAudit } from "@/lib/audit/audit";
import { AiCallError, AiUnavailableError, callClaude, callClaudeJson, type AiDeps } from "@/ai/gateway";
import { MODELS } from "@/ai/models";
import { listRoutes, loadProviders, saveProvider, saveRoute } from "@/ai/routing";
import { setApiKey } from "@/ai/settings";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";
import { FakeOllama, ollamaReply } from "../support/fake-ollama";

/**
 * Lot 18 (ADR 0048) contre de faux serveurs Claude et Ollama : la route d'un
 * usage, la politique des données qui décide de ce qui part, le secours
 * quand un fournisseur est en panne, le journal par fournisseur, et le
 * masquage qui s'applique partout.
 */
let db: TestDatabase;
let claude: FakeAnthropic;
let ollama: FakeOllama;
const keyring = parseKeyring(`test:${generateKey()}`);
const deps = (): AiDeps => ({ keyring, env: { SYLAS_ANTHROPIC_BASE_URL: claude.url } });
const triage = (text = "Mail du club : match samedi") => ({
  purpose: "tri" as const,
  system: "Tu tries des mails.",
  messages: [{ role: "user" as const, content: text }],
  maxTokens: 200,
  actor: "system" as const,
});
const ALL = ["publique", "personnelle", "tiers", "finances"] as const;

beforeAll(async () => {
  db = await createTestDatabase("ai_routing");
  claude = await new FakeAnthropic().start();
  ollama = await new FakeOllama().start();
  await setApiKey(db.pool, keyring, claude.apiKey, "owner");
});
afterAll(async () => {
  await claude?.stop();
  await ollama?.stop();
  await db?.drop();
});
beforeEach(async () => {
  claude.requests.length = 0;
  claude.queue.length = 0;
  ollama.requests.length = 0;
  ollama.queue.length = 0;
  await db.pool.query(`DELETE FROM ai_routes`);
  await db.pool.query(`DELETE FROM ai_calls`);
  await saveProvider(db.pool, { provider: "ollama", enabled: true, categories: [...ALL], baseUrl: ollama.url }, "owner");
});

describe("routes", () => {
  it("sans route, chaque usage garde son modèle Claude, comme avant", async () => {
    await callClaude(db.pool, deps(), triage());
    expect(claude.requests[0]!.body.model).toBe(MODELS.haiku);
    expect(ollama.requests).toHaveLength(0);
    const routes = await listRoutes(db.pool);
    expect(routes.every((r) => !r.custom && r.route.primary.provider === "anthropic")).toBe(true);
  });

  it("un usage routé vers Ollama y part : schéma JSON traduit, masquage appliqué, rien de facturé ni réservé", async () => {
    await saveRoute(db.pool, { purpose: "tri", primary: { provider: "ollama", model: "qwen3:8b" } }, "owner");
    ollama.queue.push(ollamaReply.json({ type: "info" }));
    const result = await callClaudeJson(
      db.pool,
      deps(),
      { ...triage("Virement sur BE68 5390 0754 7034 demandé"), jsonSchema: { type: "object", properties: { type: { type: "string" } } } },
      (v) => z.object({ type: z.string() }).parse(v),
    );
    expect(result).toMatchObject({ value: { type: "info" }, provider: "ollama", costUsd: 0 });
    const sent = ollama.requests[0]!;
    expect(sent).toMatchObject({ model: "qwen3:8b", stream: false, format: { type: "object" } });
    expect(sent.messages[0]).toEqual({ role: "system", content: "Tu tries des mails." });
    expect(JSON.stringify(sent.messages)).not.toContain("BE68 5390");
    expect(claude.requests).toHaveLength(0);
    const call = (await db.pool.query(`SELECT provider, model, cost_usd::float AS cost FROM ai_calls`)).rows[0];
    expect(call).toEqual({ provider: "ollama", model: "qwen3:8b", cost: 0 });
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ai_budget_reservations`)).rows[0].n).toBe(0);
    const audit = (await listAudit(db.pool, { limit: 5 })).find((a) => a.action === "ai.called")!;
    expect(audit.details).toMatchObject({ provider: "ollama", purpose: "tri" });
  });

  it("Ollama en panne : le secours (Claude) prend le relais, et les deux appels sont au journal", async () => {
    await saveRoute(
      db.pool,
      { purpose: "tri", primary: { provider: "ollama", model: "qwen3:8b" }, fallback: { provider: "anthropic", model: MODELS.haiku } },
      "owner",
    );
    ollama.queue.push(ollamaReply.error(500));
    const result = await callClaude(db.pool, deps(), triage());
    expect(result.provider).toBe("anthropic");
    const calls = (await db.pool.query(`SELECT provider, status FROM ai_calls ORDER BY id`)).rows;
    expect(calls).toEqual([
      { provider: "ollama", status: "error" },
      { provider: "anthropic", status: "ok" },
    ]);
  });

  it("un refus de Claude n'appelle pas le secours", async () => {
    await saveRoute(
      db.pool,
      { purpose: "tri", primary: { provider: "anthropic", model: MODELS.haiku }, fallback: { provider: "ollama", model: "qwen3:8b" } },
      "owner",
    );
    claude.queue.push(reply.refusal());
    await expect(callClaude(db.pool, deps(), triage())).rejects.toThrow(AiCallError);
    expect(ollama.requests).toHaveLength(0);
  });

  it("refuse un modèle Claude inconnu, ou un secours identique au préféré", async () => {
    await expect(
      saveRoute(db.pool, { purpose: "tri", primary: { provider: "anthropic", model: "claude-imaginaire" } }, "owner"),
    ).rejects.toThrow();
    const same = { provider: "ollama" as const, model: "qwen3:8b" };
    await expect(saveRoute(db.pool, { purpose: "tri", primary: same, fallback: same }, "owner")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
  });
});

describe("politique des données", () => {
  it("un fournisseur qui ne reçoit pas les données d'un usage est sauté, avant tout envoi", async () => {
    await saveProvider(db.pool, { provider: "ollama", enabled: true, categories: ["publique"], baseUrl: ollama.url }, "owner");
    await saveRoute(
      db.pool,
      { purpose: "tri", primary: { provider: "ollama", model: "qwen3:8b" }, fallback: { provider: "anthropic", model: MODELS.haiku } },
      "owner",
    );
    expect((await callClaude(db.pool, deps(), triage())).provider).toBe("anthropic");
    expect(ollama.requests).toHaveLength(0);
  });

  it("si aucun fournisseur ne le peut, rien ne part et l'erreur dit pourquoi", async () => {
    await saveProvider(db.pool, { provider: "anthropic", enabled: true, categories: ["publique", "personnelle"], baseUrl: null }, "owner");
    try {
      await expect(callClaude(db.pool, deps(), triage())).rejects.toMatchObject({
        reason: "policy",
        message: expect.stringContaining("ne reçoit pas les données de tiers"),
      });
      expect(claude.requests).toHaveLength(0);
      expect((await db.pool.query(`SELECT count(*)::int AS n FROM ai_calls`)).rows[0].n).toBe(0);
    } finally {
      await saveProvider(db.pool, { provider: "anthropic", enabled: true, categories: [...ALL], baseUrl: null }, "owner");
    }
  });

  it("un Ollama éteint ou sans adresse n'est jamais appelé", async () => {
    await saveProvider(db.pool, { provider: "ollama", enabled: false, categories: [...ALL], baseUrl: ollama.url }, "owner");
    await saveRoute(db.pool, { purpose: "genres", primary: { provider: "ollama", model: "qwen3:8b" } }, "owner");
    await expect(callClaude(db.pool, deps(), { ...triage(), purpose: "genres" })).rejects.toBeInstanceOf(AiUnavailableError);
    expect(ollama.requests).toHaveLength(0);
  });

  it("l'adresse d'Ollama du serveur passe devant celle des réglages", async () => {
    const providers = await loadProviders(db.pool, { SYLAS_OLLAMA_URL: "http://host.docker.internal:11434/" });
    expect(providers.find((p) => p.id === "ollama")?.baseUrl).toBe("http://host.docker.internal:11434");
    await expect(loadProviders(db.pool, { SYLAS_OLLAMA_URL: "file:///etc/passwd" })).rejects.toThrow(/SYLAS_OLLAMA_URL/);
  });
});

describe("assistant sur un modèle local", () => {
  it("les appels d'outils et leurs résultats passent dans les deux sens", async () => {
    await saveRoute(db.pool, { purpose: "assistant", primary: { provider: "ollama", model: "qwen3:8b" } }, "owner");
    ollama.queue.push(ollamaReply.tool("meteo", {}));
    const first = await callClaude(db.pool, deps(), {
      purpose: "assistant",
      system: "Tu es SYLAS.",
      messages: [{ role: "user", content: "Quel temps fait-il ?" }],
      tools: [{ name: "meteo", description: "Météo du jour", input_schema: { type: "object", properties: {} } }],
      maxTokens: 500,
      actor: "owner",
    });
    const call = first.response.content.find((b) => b.type === "tool_use") as { id: string; name: string };
    expect(call).toMatchObject({ name: "meteo" });
    expect(first.response.stop_reason).toBe("tool_use");
    expect(ollama.requests[0]!.tools?.[0]).toMatchObject({ type: "function", function: { name: "meteo" } });

    await callClaude(db.pool, deps(), {
      purpose: "assistant",
      system: "Tu es SYLAS.",
      messages: [
        { role: "user", content: "Quel temps fait-il ?" },
        { role: "assistant", content: first.response.content },
        { role: "user", content: [{ type: "tool_result", tool_use_id: call.id, content: "12 °C, nuageux" }] },
      ],
      maxTokens: 500,
      actor: "owner",
    });
    expect(ollama.requests[1]!.messages.slice(-2)).toEqual([
      { role: "assistant", content: "", tool_calls: [{ function: { name: "meteo", arguments: {} } }] },
      { role: "tool", content: "12 °C, nuageux", tool_name: "meteo" },
    ]);
  });
});
