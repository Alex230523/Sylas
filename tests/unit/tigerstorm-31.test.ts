import { describe, expect, it } from "vitest";
import { allowanceCapSchema } from "@/domains/business/business";
import { clubFigures, isMatch, rankingLabel, seasonOf } from "@/domains/business/club";
import { allowanceProgress, crossedThreshold, type AllowanceCap } from "@/domains/business/format";
import { projectSettingsInput } from "@/domains/business/projects";

/** Plan unique 31 : Tigerstorm, club et défraiements. Données fictives ; aucun plafond légal tiré d'une maquette. */

describe("saison sportive et année civile", () => {
  it("la saison va de septembre à août, à cheval sur deux années", () => {
    expect(seasonOf("2026-12-19")).toEqual({ label: "2026-27", start: "2026-09-01", end: "2027-08-31" });
    expect(seasonOf("2027-03-01").label).toBe("2026-27");
    expect(seasonOf("2027-08-31").label).toBe("2026-27");
    expect(seasonOf("2027-09-01").label).toBe("2027-28");
    expect(seasonOf("2099-10-01").label).toBe("2099-00");
  });

  it("les défraiements, eux, repartent de zéro le 1er janvier, même en pleine saison", () => {
    const cap: AllowanceCap = { year: 2027, kind: "volunteer_coach", yearlyCapEur: 1000, dailyCapEur: 40, source: "exemple" };
    const entries = [
      { day: "2026-12-20", amountEur: 40 },
      { day: "2026-12-27", amountEur: 40 },
      { day: "2027-01-03", amountEur: 40 },
    ];
    expect(allowanceProgress(cap, entries, "2027-01-05")).toMatchObject({ doneEur: 40, days: 1 });
  });
});

describe("seuils réglables et projection fiable", () => {
  const cap: AllowanceCap = { year: 2026, kind: "volunteer_coach", yearlyCapEur: 1000, dailyCapEur: 40, source: "exemple" };
  const days = (n: number, amount = 40) =>
    Array.from({ length: n }, (_, i) => ({ day: `2026-0${(i % 6) + 1}-${String((i % 27) + 1).padStart(2, "0")}`, amountEur: amount }));

  it("80 % et 95 % par défaut ; les seuils du plafond quand il en a", () => {
    expect(allowanceProgress(cap, days(15), "2026-06-30")).toMatchObject({ level: "ok", thresholds: [0.8, 0.95] }); // 600 €
    const custom = { ...cap, warnRatio: 0.5, criticalRatio: 0.7 };
    expect(allowanceProgress(custom, days(15), "2026-06-30")).toMatchObject({ level: "warning", thresholds: [0.5, 0.7] });
    expect(allowanceProgress(custom, days(18), "2026-06-30").level).toBe("critical"); // 720 €
  });

  it("une alerte au passage d'un seuil du plafond, le plus haut s'il en franchit deux", () => {
    expect(crossedThreshold(1000, 400, 520, [0.5, 0.7])).toBe(0.5);
    expect(crossedThreshold(1000, 520, 600, [0.5, 0.7])).toBeNull();
    expect(crossedThreshold(1000, 480, 720, [0.5, 0.7])).toBe(0.7);
  });

  it("pas de projection avant cinq journées et un mois écoulé", () => {
    const few = allowanceProgress(cap, days(3, 200), "2026-06-30");
    expect(few).toMatchObject({ projection: "early", reachedOn: null });
    const january = allowanceProgress(cap, [{ day: "2026-01-02", amountEur: 40 }], "2026-01-10");
    expect(january).toMatchObject({ projection: "early", reachedOn: null });
    const enough = allowanceProgress(cap, days(20), "2026-06-30");
    expect(enough.projection).toBe("reliable");
    expect(enough.reachedOn).toMatch(/^2026-/);
  });

  it("le premier seuil reste sous le second ; les seuils sont facultatifs", () => {
    const base = { year: 2026, kind: "volunteer_coach", yearlyCapEur: 1000, source: "exemple" };
    expect(allowanceCapSchema.safeParse({ ...base, warnRatio: 0.9, criticalRatio: 0.8 }).success).toBe(false);
    expect(allowanceCapSchema.safeParse({ ...base, warnRatio: 0.75, criticalRatio: 0.9 }).success).toBe(true);
    expect(allowanceCapSchema.safeParse(base).success).toBe(true);
  });
});

describe("le club dans la fenêtre", () => {
  const metric = (key: string, value: number, label = key) => ({ key, label, value, unit: null, period: null, trend: null });
  it("sans application qui envoie des chiffres du club : rien d'inventé", () => {
    const f = clubFigures([{ label: "Autre", contextId: "volte", enabled: true, metrics: [metric("users", 3)] }], "tigerstorm");
    expect(f.source).toBeNull();
    expect(f.tiles.map((t) => t.value)).toEqual([null, null, null, null]);
    expect(f.ranking).toBeNull();
  });

  it("les clés club.* d'une application allumée, celle du projet d'abord", () => {
    const pm = {
      label: "Parasport Manager",
      contextId: "powerchair-manager",
      enabled: true,
      metrics: [metric("club.players", 14, "Joueurs"), metric("club.ranking", 3), metric("club.ranking_teams", 8)],
    };
    const own = { label: "Appli du club", contextId: "tigerstorm", enabled: true, metrics: [metric("club.players", 15)] };
    expect(clubFigures([pm], "tigerstorm")).toMatchObject({
      source: "Parasport Manager",
      ranking: { position: 3, teams: 8 },
      tiles: [{ key: "club.players", label: "Joueurs", value: 14 }, { value: null }, { value: null }, { value: null }],
    });
    expect(clubFigures([pm, own], "tigerstorm").source).toBe("Appli du club");
    expect(clubFigures([{ ...pm, enabled: false }], "tigerstorm").source).toBeNull();
  });

  it("classement en mots, et un match se reconnaît à son titre", () => {
    expect(rankingLabel({ position: 3, teams: 8 })).toBe("3e sur 8");
    expect(rankingLabel({ position: 1, teams: null })).toBe("1er");
    expect(isMatch("Match amical (exemple)")).toBe(true);
    expect(isMatch("Matchs de la journée")).toBe(true);
    expect(isMatch("Entraînement")).toBe(false);
    expect(isMatch("Rematchage")).toBe(false);
  });

  it("la description d'un projet : 160 caractères au plus, vide l'efface", () => {
    expect(projectSettingsInput.parse({ contextId: "tigerstorm", description: "  " })).toMatchObject({ description: null });
    expect(projectSettingsInput.safeParse({ contextId: "tigerstorm", description: "x".repeat(161) }).success).toBe(false);
  });
});
