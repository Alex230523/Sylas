import { describe, expect, it } from "vitest";
import { agentsState, budgetState, linksState, membersState, tokensState } from "@/domains/settings/states";

/** Les états de l'accueil des Réglages (01/01/2027) : quelques mots, et un ton qui ne crie que quand il faut. */
describe("états des réglages", () => {
  it("budget : vert, orange au-delà de 80 %, rouge au-delà du plafond", () => {
    expect(budgetState(3.1, 10)).toMatchObject({ tone: "ok" });
    expect(budgetState(3.1, 10).label).toMatch(/^3,10\s€ sur 10,00\s€ ce mois$/);
    expect(budgetState(8.5, 10).tone).toBe("warning");
    expect(budgetState(10.2, 10).tone).toBe("critical");
    expect(budgetState(0, 0).tone).toBe("critical");
  });

  it("agents : l'arrêt général l'emporte", () => {
    expect(agentsState(2, true)).toEqual({ tone: "warning", label: "Arrêt général" });
    expect(agentsState(0, false)).toEqual({ tone: "unknown", label: "Aucun agent" });
    expect(agentsState(1, false).label).toBe("1 agent branché");
    expect(agentsState(2, false).label).toBe("2 agents branchés");
  });

  it("jetons : un jeton jamais utilisé se voit", () => {
    expect(tokensState(0, 0)).toEqual({ tone: "unknown", label: "Aucun jeton" });
    expect(tokensState(5, 0)).toEqual({ tone: "ok", label: "5 jetons" });
    expect(tokensState(5, 1)).toEqual({ tone: "warning", label: "5 jetons · 1 jamais utilisé" });
    expect(tokensState(1, 1).label).toBe("1 jeton · 1 jamais utilisé");
  });

  it("proches et liens", () => {
    expect(membersState(0, 0).label).toBe("Personne");
    expect(membersState(2, 1).label).toBe("2 proches · 1 invitation en attente");
    expect(membersState(0, 2).label).toBe("0 proche · 2 invitations en attente");
    expect(linksState(0)).toEqual({ tone: "unknown", label: "Aucun lien" });
    expect(linksState(1).label).toBe("1 lien actif");
  });
});
