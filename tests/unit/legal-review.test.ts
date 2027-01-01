import { describe, expect, it } from "vitest";
import { authorize, type Principal } from "@/actions/action";
import { getAction } from "@/actions/registry";
import { BUILTIN_RULES } from "@/automations/catalog";
import { legalReviewSchema, legalReviewTitle, missingReviewStep } from "@/domains/tasks/legal-review";

/** Veille légale de janvier (ADR 0084) : ce que dit la notification, et quand SYLAS rappelle un contrôle manquant. */
describe("veille légale", () => {
  it("le titre dit l'essentiel : des modifications, une attente, ou rien", () => {
    expect(legalReviewTitle({ year: 2027, proposals: 1, pending: 2 })).toBe("Veille légale 2027 : 1 modification proposée");
    expect(legalReviewTitle({ year: 2027, proposals: 3, pending: 0 })).toBe("Veille légale 2027 : 3 modifications proposées");
    expect(legalReviewTitle({ year: 2027, proposals: 0, pending: 1 })).toBe(
      "Veille légale 2027 : rien à changer pour l'instant, 1 repère pas encore publié",
    );
    expect(legalReviewTitle({ year: 2028, proposals: 0, pending: 0 })).toBe("Veille légale 2028 : rien ne change");
  });

  it("le rappel : rien avant le 27 janvier, une étape jusqu'au 9 février, une seconde jusqu'à fin mars, puis plus rien", () => {
    expect(missingReviewStep("2027-01-05")).toBeNull();
    expect(missingReviewStep("2027-01-26")).toBeNull();
    expect(missingReviewStep("2027-01-27")).toBe("janvier");
    expect(missingReviewStep("2027-02-09")).toBe("janvier");
    expect(missingReviewStep("2027-02-10")).toBe("fevrier");
    expect(missingReviewStep("2027-03-31")).toBe("fevrier");
    expect(missingReviewStep("2027-04-01")).toBeNull();
    expect(missingReviewStep("2027-12-31")).toBeNull();
  });

  it("l'entrée : une année et des comptes, zéro par défaut ; ni montant ni texte", () => {
    expect(legalReviewSchema.parse({ year: 2027 })).toEqual({ year: 2027, proposals: 0, pending: 0, unverified: 0, byHand: false });
    expect(legalReviewSchema.safeParse({ year: 1999 }).success).toBe(false);
    expect(legalReviewSchema.safeParse({ year: 2027, proposals: -1 }).success).toBe(false);
    expect(legalReviewSchema.safeParse({ year: 2027, pending: 101 }).success).toBe(false);
  });

  it("un agent note le contrôle seul (aucun montant n'est écrit) ; les plafonds restent sur validation", () => {
    const agent: Principal = { kind: "agent", agentId: "assistant", grant: { active: true, modules: null, overrides: {} } };
    expect(authorize(agent, getAction("tasks.legal_review.record")).allowed).toBe(true);
    expect(authorize(agent, getAction("business.allowance_cap.save")).allowed).toBe(false);
  });

  it("la règle du filet existe, allumée, sans IA ni sortie de SYLAS", () => {
    const rule = BUILTIN_RULES.find((r) => r.id === "veille-legale-manquante")!;
    expect(rule).toMatchObject({ defaultEnabled: true, modules: ["taches"], schedule: { kind: "daily", at: "09:00" } });
    expect(rule.ai).toBeUndefined();
    expect(rule.outbound).toBeUndefined();
  });
});
