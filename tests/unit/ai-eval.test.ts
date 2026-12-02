import { describe, expect, it } from "vitest";
import { MAIL_TYPES } from "@/domains/mail/message";
import { triageResultSchema, triageUserContent } from "@/ai/prompts/triage-mail";
import { EVAL_ACCOUNTS, TRIAGE_CASES } from "@/ai/eval/triage-cases";
import { belowThreshold, caseInput, CRITERIA, failedScores, scoreCase, summarize, THRESHOLDS } from "@/ai/eval/score";

/**
 * Le jeu de test du tri (src/ai/eval) : ses cas sont cohérents et fictifs,
 * et la notation dit juste. L'appel à Claude lui-même se fait avec
 * `npm run ai:eval`, jamais dans la CI (vraie clé, vrai coût).
 */
const CONTEXTS = ["perso", "tigerstorm", "powerchair-manager", "pret", "volte"];
const result = triageResultSchema(CONTEXTS);

describe("cas du jeu de test", () => {
  it("compte cent cas aux identifiants uniques, reçus la semaine du 9 novembre 2026", () => {
    expect(TRIAGE_CASES).toHaveLength(100);
    expect(new Set(TRIAGE_CASES.map((c) => c.id)).size).toBe(100);
    for (const c of TRIAGE_CASES) {
      expect(c.at, c.id).toMatch(/^2026-11-(09|1[0-5])T\d{2}:\d{2}$/);
    }
  });

  it("n'utilise que des personnes et des adresses fictives (example.test)", () => {
    for (const c of TRIAGE_CASES) {
      const addresses = [c.from, c.to ?? "", c.cc ?? ""].join(" ").match(/[\w.+-]+@[\w.-]+/g) ?? [];
      expect(addresses.length, c.id).toBeGreaterThan(0);
      for (const address of addresses) expect(address, c.id).toMatch(/(^|[@.])example\.test$/);
    }
    for (const account of Object.values(EVAL_ACCOUNTS)) expect(account.address).toMatch(/example\.test$/);
  });

  it("attend des valeurs que le tri sait rendre", () => {
    for (const c of TRIAGE_CASES) {
      const { expect: want } = c;
      expect(MAIL_TYPES, c.id).toContain(want.type);
      for (const u of Array.isArray(want.urgency) ? want.urgency : [want.urgency]) expect([1, 2, 3, 4], c.id).toContain(u);
      if (want.context !== null) expect(CONTEXTS, c.id).toContain(want.context);
      if (want.dueOn) {
        expect(want.dueOn, c.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(want.dueOn >= c.at.slice(0, 10), `${c.id} : échéance avant la réception`).toBe(true);
      }
      if (want.parcel) expect(want.type, `${c.id} : un colis n'existe que pour une commande`).toBe("commande");
      if (want.appRequest) expect(want.type, `${c.id} : une demande d'utilisateur demande une action`).toBe("action");
    }
  });

  it("couvre chaque type de mail et chaque critère", () => {
    for (const type of MAIL_TYPES) expect(TRIAGE_CASES.filter((c) => c.expect.type === type).length, type).toBeGreaterThanOrEqual(8);
    for (const criterion of CRITERIA) {
      expect(TRIAGE_CASES.filter((c) => criterion in c.expect).length, criterion).toBeGreaterThanOrEqual(5);
    }
  });

  it("présente chaque cas à Claude comme un vrai mail : date, compte, mail entre balises", () => {
    const c = TRIAGE_CASES.find((x) => x.id === "action-feuille-de-match")!;
    const input = caseInput(c);
    expect(input).toMatchObject({
      receivedOn: "2026-11-10",
      weekday: "mardi",
      accountLabel: "Gmail du club",
      accountContextId: "tigerstorm",
    });
    expect(input.receivedAt.toISOString()).toBe("2026-11-10T08:12:00.000Z");
    expect(input.to).toBe("Alex <club@example.test>");
    const content = triageUserContent(input);
    expect(content).toContain("Reçu le : 2026-11-10 (mardi)");
    expect(content).toMatch(/<mail[^>]*>[\s\S]*Feuille de match à renvoyer[\s\S]*<\/mail>/);
  });
});

describe("notation", () => {
  const want = TRIAGE_CASES.find((x) => x.id === "commande-expediee")!.expect;
  const perfect = result.parse({
    type: "commande",
    urgency: 1,
    context: "perso",
    summary: "La commande 88102 est expédiée.",
    dueOn: "",
    dueReason: "",
    needsReply: false,
    parcel: {
      merchant: "Boutique Exemple",
      orderNumber: "88102",
      carrier: "bpost",
      trackingNumber: "",
      trackingUrl: "",
      status: "shipped",
      orderedOn: "",
      expectedOn: "2026-11-12",
      deliveredOn: "",
    },
    appRequest: null,
  });

  it("donne raison à une réponse juste, critère par critère", () => {
    expect(scoreCase(want, perfect)).toEqual({ type: true, urgency: true, context: true, parcel: true });
    expect(scoreCase(want, { ...perfect, parcel: { ...perfect.parcel!, status: "delivered" } }).parcel).toBe(false);
    expect(scoreCase(want, { ...perfect, parcel: null }).parcel).toBe(false);
    expect(scoreCase(want, { ...perfect, type: "info", context: "pret" })).toMatchObject({ type: false, context: false });
  });

  it("accepte plusieurs urgences quand le cas le permet", () => {
    const range = { ...want, urgency: [1, 2] };
    expect(scoreCase(range, { ...perfect, urgency: 2 }).urgency).toBe(true);
    expect(scoreCase(range, { ...perfect, urgency: 3 }).urgency).toBe(false);
  });

  it("compte un appel en échec comme raté sur tous les critères du cas", () => {
    expect(failedScores(want)).toEqual({ type: false, urgency: false, context: false, parcel: false });
  });

  it("résume les taux et signale les critères sous leur seuil", () => {
    const results = [
      { id: "a", scores: { type: true, urgency: true, context: true } },
      { id: "b", scores: { type: true, urgency: false, context: true, dueOn: true } },
    ];
    const summary = summarize(results);
    expect(summary.type).toEqual({ checked: 2, passed: 2, rate: 1 });
    expect(summary.urgency.rate).toBe(0.5);
    expect(summary.parcel).toEqual({ checked: 0, passed: 0, rate: 1 });
    expect(belowThreshold(summary)).toEqual(["urgency"]);
    expect(THRESHOLDS.type).toBeGreaterThanOrEqual(0.9);
  });
});
