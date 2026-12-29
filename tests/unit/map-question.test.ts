import { describe, expect, it } from "vitest";
import { readMapQuestion, silenceLabel } from "@/domains/crm/map-question";

const read = (q: string) => readMapQuestion(q, "2026-12-29");

describe("Demander à la carte : lire la question", () => {
  it("un silence, avec sa durée ou six mois par défaut", () => {
    expect(read("Qui je n'ai pas vu depuis 6 mois ?")).toEqual({ kind: "silence", days: 180 });
    expect(read("Sans nouvelles depuis 6 mois")).toEqual({ kind: "silence", days: 180 });
    expect(read("à qui je n’ai plus parlé depuis un an")).toEqual({ kind: "silence", days: 365 });
    expect(read("pas eu de nouvelles depuis trois semaines")).toEqual({ kind: "silence", days: 21 });
    expect(read("Qui ai-je perdu de vue ?")).toEqual({ kind: "silence", days: 182 });
    // Une durée absurde ne fait pas déborder le calcul.
    expect(read("sans nouvelles depuis 900 ans")).toEqual({ kind: "silence", days: 3650 });
  });

  it("une compétence, une langue, un chemin : le nom garde ses majuscules et ses accents", () => {
    expect(read("Qui peut m'aider en fundraising ?")).toEqual({ kind: "skill", skill: "fundraising" });
    expect(read("Qui parle néerlandais ?")).toMatchObject({ kind: "language" });
    expect(read("Comment joindre la Fondation Horizon ?")).toEqual({ kind: "reach", target: "Fondation Horizon" });
    expect(read("chemin vers Noé Réseau")).toEqual({ kind: "reach", target: "Noé Réseau" });
    expect(read("Qui connaît Inès Costa ?")).toEqual({ kind: "reach", target: "Inès Costa" });
    expect(read("Qui peut me présenter à Zoé Adam ?")).toMatchObject({ kind: "reach", target: "Zoé Adam" });
  });

  it("le reste est un nom ; presque rien n'est pas une question", () => {
    expect(read("  Jade  ")).toEqual({ kind: "name", term: "Jade" });
    expect(read("Élodie ?")).toEqual({ kind: "name", term: "Élodie" });
    expect(read("a")).toBeNull();
    expect(read("   ")).toBeNull();
  });

  it("dit une durée simplement", () => {
    expect([21, 30, 180, 182, 365, 730, 10].map(silenceLabel)).toEqual([
      "3 semaines",
      "30 jours",
      "6 mois",
      "6 mois",
      "un an",
      "2 ans",
      "10 jours",
    ]);
  });
});
