import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { setApiKey } from "@/ai/settings";
import { assistStatus, rewritePassage, suggestSynonyms } from "@/domains/writing/assist";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";

/**
 * Assistant de rédaction (Communication V7, M10) contre le faux serveur Claude : destination et coût annoncés avant
 * l'accord, accord exigé, seul le passage part (entre balises, sans outil), éléments protégés signalés, passage
 * sensible refusé sans appel, plafond et clé absente dits sans bloquer.
 */
let db: TestDatabase;
let ai: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const deps = () => ({ keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } });

beforeAll(async () => {
  db = await createTestDatabase();
  ai = await new FakeAnthropic().start();
});

afterAll(async () => {
  await ai?.stop();
  await db?.drop();
});

beforeEach(async () => {
  ai.requests.length = 0;
  ai.queue.length = 0;
  await db.pool.query(`DELETE FROM ai_budget_reservations`);
  await db.pool.query(`DELETE FROM budget_fixed_costs`);
  await db.pool.query(`UPDATE budget_settings SET monthly_cap_eur = 1000, ai_cap_eur = 10, usd_eur_rate = 1, ai_vat_rate = 0`);
});

describe("avant l'accord", () => {
  it("sans clé : indisponible, dit pourquoi ; avec clé : la destination et le coût maximal", async () => {
    await setApiKey(db.pool, keyring, null, "owner");
    expect(await assistStatus(db.pool, deps(), { kind: "redaction", chars: 200 })).toMatchObject({
      available: false,
      reason: "no_key",
      destination: { provider: "Claude (Anthropic)", local: false },
    });
    await setApiKey(db.pool, keyring, "sk-ant-test-0000000000000000000000", "owner");
    const status = await assistStatus(db.pool, deps(), { kind: "redaction", chars: 200 });
    expect(status).toMatchObject({ available: true, reason: null, destination: { model: "claude-sonnet-5-5" } });
    expect(status.maxCostEur).toBeGreaterThan(0);
    expect((await assistStatus(db.pool, deps(), { kind: "synonymes", chars: 50 })).destination?.model).toBe("claude-haiku-5-5");
    expect(ai.requests).toHaveLength(0);
  });

  it("plafond du mois atteint : indisponible, sans appel", async () => {
    await db.pool.query(`UPDATE budget_settings SET ai_cap_eur = 0`);
    expect(await assistStatus(db.pool, deps(), { kind: "redaction", chars: 200 })).toMatchObject({ available: false, reason: "budget" });
  });

  it("sans accord explicite, rien ne part", async () => {
    await expect(
      rewritePassage(db.pool, deps(), { op: "shorten", text: "Un passage.", language: "fr" } as never, "owner"),
    ).rejects.toThrow();
    expect(ai.requests).toHaveLength(0);
  });
});

describe("réécriture d'un passage", () => {
  it("seul le passage part, entre balises et sans outil ; avant et après ; ce qui a changé de protégé est signalé", async () => {
    ai.queue.push(reply.json({ text: "Merci Camille, rendez-vous samedi à 15 h au club.", note: "Plus court." }));
    const result = await rewritePassage(
      db.pool,
      deps(),
      { op: "shorten", text: "Salut, je voulais te dire merci, et donc rendez-vous samedi à 14 h au club.", language: "fr", consent: true },
      "owner",
    );
    expect(result.text).toBe("Merci Camille, rendez-vous samedi à 15 h au club.");
    expect(result.note).toBe("Plus court.");
    expect(result.warnings).toEqual(["nombre « 14 » changé ou retiré"]);
    expect(result.diff.some((d) => d.kind === "removed")).toBe(true);
    const request = ai.requests.at(-1)!.body;
    expect(request.model).toBe("claude-sonnet-5-5");
    expect(request.tools ?? []).toEqual([]);
    const sent = JSON.stringify(request.messages);
    expect(sent).toContain("<passage>");
    expect(sent).toContain("Raccourcis le passage");
    const calls = await db.pool.query(`SELECT purpose FROM ai_calls ORDER BY id DESC LIMIT 1`);
    expect(calls.rows[0]).toEqual({ purpose: "redaction" });
  });

  it("le HTML ou le gras Markdown d'une réponse n'entrent pas dans le texte", async () => {
    ai.queue.push(reply.json({ text: "<p>Merci **beaucoup** !</p>", note: "" }));
    const result = await rewritePassage(db.pool, deps(), { op: "rephrase", text: "Merci bien !", language: "fr", consent: true }, "owner");
    expect(result.text).toBe("Merci beaucoup !");
  });

  it("un passage avec un IBAN ou de la santé est refusé sans appel", async () => {
    await expect(
      rewritePassage(db.pool, deps(), { op: "rephrase", text: "Verse sur BE68 5390 0754 7034.", language: "fr", consent: true }, "owner"),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      suggestSynonyms(db.pool, deps(), { word: "rapide", sentence: "Mon médecin veut un retour rapide.", consent: true }, "owner"),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(ai.requests).toHaveLength(0);
  });

  it("plafond atteint pendant la rédaction : une erreur lisible, pas un blocage", async () => {
    await db.pool.query(`UPDATE budget_settings SET ai_cap_eur = 0`);
    await expect(
      rewritePassage(db.pool, deps(), { op: "clarify", text: "Un passage.", language: "fr", consent: true }, "owner"),
    ).rejects.toMatchObject({
      code: "UNAVAILABLE",
    });
  });
});

describe("synonymes", () => {
  it("Haiku, la phrase autour du mot seulement, sans doublon ni le mot lui-même", async () => {
    ai.queue.push(reply.json({ synonyms: ["chaleureux", "cordial", "Chaleureux", "accueillant"], note: "" }));
    const long = `${"Un début très long sans rapport. ".repeat(20)}Merci pour ton accueil chaleureux au club.`;
    const result = await suggestSynonyms(db.pool, deps(), { word: "chaleureux", sentence: long, consent: true }, "owner");
    expect(result.synonyms).toEqual(["cordial", "accueillant"]);
    const request = ai.requests.at(-1)!.body;
    expect(request.model).toBe("claude-haiku-5-5");
    expect(JSON.stringify(request.messages).length).toBeLessThan(900);
  });
});
