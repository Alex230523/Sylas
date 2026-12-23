import { describe, expect, it } from "vitest";
import { chips, interpret, readPeriod } from "@/domains/search/interpret";

const TODAY = "2026-12-22";
const CONTEXTS = [
  { id: "tigerstorm", label: "Tigerstorm" },
  { id: "pret", label: "Prêt" },
];

describe("questions de recette (12.3)", () => {
  it("« Retrouve le dernier mail concernant les chargeurs de fauteuils »", () => {
    expect(interpret("Retrouve le dernier mail concernant les chargeurs de fauteuils", TODAY)).toMatchObject({
      sources: ["mails"],
      latest: true,
      terms: ["chargeurs", "fauteuils"],
      period: null,
    });
  });

  it("« Factures de ce trimestre au-dessus de 500 € »", () => {
    const plan = interpret("Factures de ce trimestre au-dessus de 500 €", TODAY);
    expect(plan).toMatchObject({
      sources: ["mails", "documents"],
      topic: "invoice",
      period: { from: "2026-10-01", to: "2027-01-01", label: "ce trimestre" },
      amount: { min: 50000, max: null },
      terms: [],
    });
    expect(chips(plan).map((c) => c.label)).toEqual([
      "Dans : Mails, Documents",
      "Factures",
      "Période : ce trimestre",
      "Montant au-dessus de 500 €",
    ]);
  });

  it("« Réunions proposées auxquelles je n'ai pas répondu »", () => {
    expect(interpret("Réunions proposées auxquelles je n'ai pas répondu", TODAY)).toMatchObject({
      sources: ["mails", "messages"],
      topic: "meeting",
      reply: "awaiting-me",
      terms: [],
    });
  });

  it("« Quels partenaires n'ont pas répondu à mes demandes de sponsoring ? »", () => {
    expect(interpret("Quels partenaires n'ont pas répondu à mes demandes de sponsoring ?", TODAY)).toMatchObject({
      reply: "awaiting-them",
      sources: ["mails", "messages"],
      terms: ["sponsoring"],
    });
  });
});

describe("questions du carnet (C3)", () => {
  it("croisés à un lieu le mois dernier ; langue ; organismes liés à deux projets ; présenter", () => {
    expect(interpret("Qui ai-je croisé à Bruxelles le mois dernier ?", TODAY)).toMatchObject({
      sources: ["contacts"],
      intent: { kind: "met", place: "Bruxelles" },
      period: { from: "2026-11-01", to: "2026-12-01" },
    });
    expect(interpret("Qui parle néerlandais parmi les contacts de Tigerstorm ?", TODAY, CONTEXTS)).toMatchObject({
      intent: { kind: "language", language: "neerlandais" },
      contextId: "tigerstorm",
    });
    expect(interpret("Quels organismes sont liés à deux de mes projets ?", TODAY).intent).toEqual({ kind: "organizations", projects: 2 });
    expect(interpret("Qui peut me présenter à Camille Exemple ?", TODAY).intent).toEqual({ kind: "introduce", person: "Camille Exemple" });
  });
});

describe("périodes et montants", () => {
  it("lit les périodes usuelles en jours de Bruxelles", () => {
    expect(readPeriod("cette semaine", TODAY)?.period).toEqual({ from: "2026-12-21", to: "2026-12-28", label: "cette semaine" });
    expect(readPeriod("la semaine dernière", TODAY)?.period).toMatchObject({ from: "2026-12-14", to: "2026-12-21" });
    expect(readPeriod("hier", TODAY)?.period).toMatchObject({ from: "2026-12-21", to: "2026-12-22" });
    expect(readPeriod("en mars", TODAY)?.period).toMatchObject({ from: "2026-03-01", to: "2026-04-01", label: "mars 2026" });
    expect(readPeriod("depuis février 2025", TODAY)?.period).toMatchObject({ from: "2025-02-01", to: "2026-12-23" });
    expect(readPeriod("les 30 derniers jours", TODAY)?.period).toMatchObject({ from: "2026-11-22" });
    expect(readPeriod("l'année dernière", TODAY)?.period).toMatchObject({ from: "2025-01-01", to: "2026-01-01" });
  });

  it("montants entre deux bornes, en dessous, avec espaces et virgules", () => {
    expect(interpret("factures entre 100 et 1 250,50 €", TODAY).amount).toEqual({ min: 10000, max: 125050 });
    expect(interpret("factures de moins de 80 euros", TODAY).amount).toEqual({ min: null, max: 8000 });
  });

  it("un projet n'est reconnu que s'il existe ; sans indice, toutes les sources et les mots", () => {
    expect(interpret("mails de Volte", TODAY, CONTEXTS)).toMatchObject({ contextId: null, terms: ["volte"] });
    expect(interpret("mails Prêt", TODAY, CONTEXTS)).toMatchObject({ contextId: "pret", terms: [] });
    expect(interpret("tournoi de samedi", TODAY)).toMatchObject({
      sources: ["mails", "messages", "contacts", "documents"],
      terms: ["tournoi", "samedi"],
    });
  });
});
