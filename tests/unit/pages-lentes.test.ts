import { describe, expect, it } from "vitest";
import {
  emptyJournal,
  isMeasured,
  journalPath,
  KEPT,
  likelyCause,
  record,
  requestKind,
  SLOW_MS,
  type SlowRequest,
} from "@/lib/diagnostics/slow-requests";

/** Journal des pages lentes (Réglages › Système) : ce qui est gardé, et ce qui ne l'est jamais. */
describe("journal des pages lentes", () => {
  const entry = (over: Partial<SlowRequest> = {}): SlowRequest => ({
    at: 1,
    method: "GET",
    path: "/mails",
    kind: "navigation",
    status: 200,
    ms: 2400,
    queries: 20,
    dbMs: 300,
    poolWaitMs: 0,
    stallMs: 0,
    concurrent: 0,
    ...over,
  });

  it("garde une adresse sans paramètres ni identifiants", () => {
    // Une recherche est écrite dans les paramètres : elle ne doit pas entrer dans le journal.
    expect(journalPath("/mails?q=facture+notaire&dossier=3")).toBe("/mails");
    expect(journalPath("/contacts/3f2b8c1e-9a4d-4e21-8c55-0123456789ab/modifier")).toBe("/contacts/…/modifier");
    expect(journalPath("/mails/184467")).toBe("/mails/…");
    expect(journalPath("/partage/Zk3PqR7sT9uVwXyZ0aBcDeFgH")).toBe("/partage/…");
    expect(journalPath("/sante/mesures#t-nuits")).toBe("/sante/mesures");
    expect(journalPath("/")).toBe("/");
    expect(journalPath(`/${"a".repeat(10)}/${"b-c".repeat(80)}`).length).toBeLessThanOrEqual(120);
  });

  it("ne mesure ni les fichiers statiques ni la vérification de vie", () => {
    for (const url of ["/_next/static/chunks/a.js", "/favicon.ico", "/sw.js", "/api/health", "/icon.png", "/carte/tuiles/3/1/2"])
      expect(isMeasured(url)).toBe(false);
    for (const url of ["/", "/mails?q=x", "/api/tasks", "/sante/mesures"]) expect(isMeasured(url)).toBe(true);
  });

  it("distingue un chargement complet, un clic, un préchargement et une action", () => {
    expect(requestKind("/mails", {})).toBe("page");
    expect(requestKind("/mails?_rsc=abc", { rsc: "1" })).toBe("navigation");
    expect(requestKind("/mails?_rsc=abc", { rsc: "1", "next-router-prefetch": "1" })).toBe("prechargement");
    expect(requestKind("/api/tasks", { rsc: "1" })).toBe("api");
  });

  it("compte tout, ne garde que le lent, les plus récents d'abord, sans grossir sans fin", () => {
    const journal = emptyJournal(0);
    record(journal, entry({ ms: SLOW_MS - 1 }));
    expect(journal).toMatchObject({ served: 1, slow: 0, entries: [] });
    for (let i = 0; i < KEPT + 30; i++) record(journal, entry({ at: i }));
    expect(journal.served).toBe(KEPT + 31);
    expect(journal.slow).toBe(KEPT + 30);
    expect(journal.entries).toHaveLength(KEPT);
    expect(journal.entries[0]!.at).toBe(KEPT + 29);
  });

  it("donne une piste d'après les chiffres", () => {
    expect(likelyCause(entry({ poolWaitMs: 1500 }))).toMatch(/connexion à la base/);
    expect(likelyCause(entry({ stallMs: 1800 }))).toMatch(/bloqué par un calcul/);
    expect(likelyCause(entry({ dbMs: 2000, queries: 120 }))).toBe("beaucoup de requêtes à la base");
    expect(likelyCause(entry({ dbMs: 2000, queries: 4 }))).toBe("requêtes lentes à la base");
    expect(likelyCause(entry({ concurrent: 12 }))).toMatch(/en même temps/);
    expect(likelyCause(entry())).toMatch(/hors de la base/);
  });
});
