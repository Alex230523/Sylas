import { describe, expect, it } from "vitest";
import { buildVersion } from "@/lib/env";
import { compareDeployment, type DeploymentState } from "@/lib/system/version";

const at = new Date("2026-12-18T09:00:00Z");
const state = (over: Partial<DeploymentState> = {}): DeploymentState => ({
  web: "eb1e91d",
  workers: [{ version: "eb1e91d", startedAt: at, beatAt: at }],
  expectedMigrations: ["0048_hors_ligne.sql", "0049_casquettes.sql", "0050_expediteurs.sql"],
  appliedMigrations: ["0048_hors_ligne.sql", "0049_casquettes.sql", "0050_expediteurs.sql"],
  modules: { enabled: 18, available: 18, disabled: [] },
  budgets: { categories: true, months: true },
  ...over,
});
const verdicts = (s: DeploymentState) => Object.fromEntries(compareDeployment(s).map((r) => [r.id, r.verdict]));

describe("compareDeployment (plan unique 05)", () => {
  it("ne voit aucun écart quand tout est aligné", () => {
    expect(verdicts(state())).toEqual({
      web: "ok",
      worker: "ok",
      migrations: "ok",
      "migrations-recentes": "ok",
      modules: "ok",
      budgets: "ok",
    });
  });

  it("voit un worker resté sur l'ancienne image, ou arrêté", () => {
    expect(verdicts(state({ workers: [{ version: "677d4fa", startedAt: at, beatAt: at }] })).worker).toBe("ecart");
    expect(verdicts(state({ workers: [] })).worker).toBe("ecart");
    // Deux workers de versions différentes : l'ancien conteneur tourne encore.
    const two = state({
      workers: [
        { version: "eb1e91d", startedAt: at, beatAt: at },
        { version: "677d4fa", startedAt: at, beatAt: at },
      ],
    });
    expect(verdicts(two).worker).toBe("ecart");
  });

  it("nomme les migrations 0049 et suivantes qui manquent", () => {
    const rows = compareDeployment(state({ appliedMigrations: ["0048_hors_ligne.sql"] }));
    const recent = rows.find((r) => r.id === "migrations-recentes")!;
    expect(recent.verdict).toBe("ecart");
    expect(recent.observed).toBe("manquantes : 0049_casquettes, 0050_expediteurs");
    expect(rows.find((r) => r.id === "migrations")!.observed).toContain("en attente");
  });

  it("voit une base plus récente que le code (retour arrière)", () => {
    const rows = compareDeployment(state({ appliedMigrations: [...state().appliedMigrations, "0051_trajets.sql"] }));
    const migrations = rows.find((r) => r.id === "migrations")!;
    expect(migrations.verdict).toBe("ecart");
    expect(migrations.observed).toContain("inconnues du code : 0051_trajets");
  });

  it("dit « inconnu » plutôt que de conclure d'un silence", () => {
    const v = verdicts(state({ web: null, expectedMigrations: null, budgets: { categories: false, months: false } }));
    expect(v.web).toBe("inconnu");
    expect(v.worker).toBe("inconnu");
    expect(v.migrations).toBe("inconnu");
    expect(v).not.toHaveProperty("migrations-recentes");
    expect(v.budgets).toBe("inconnu");
    expect(verdicts(state({ web: "dev" })).web).toBe("inconnu");
  });

  it("signale les modules coupés sans en faire un écart, et ne montre jamais un montant", () => {
    const rows = compareDeployment(state({ modules: { enabled: 17, available: 18, disabled: ["streameo"] } }));
    expect(rows.find((r) => r.id === "modules")).toMatchObject({ verdict: "ok", observed: "17 actifs · coupés : streameo" });
    expect(rows.find((r) => r.id === "budgets")!.observed).toBe("présents, avec des mois");
  });
});

describe("buildVersion", () => {
  it("lit SYLAS_VERSION et refuse une valeur qui n'est pas une version", () => {
    expect(buildVersion({ SYLAS_VERSION: "eb1e91d" })).toBe("eb1e91d");
    expect(buildVersion({})).toBeNull();
    expect(buildVersion({ SYLAS_VERSION: "<script>" })).toBeNull();
  });
});
