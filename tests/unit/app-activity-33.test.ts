import { describe, expect, it } from "vitest";
import {
  delayLabel,
  domainOf,
  quarterBars,
  quarterOf,
  revenueKind,
  supportStats,
  yearToDateChange,
  type SupportRequest,
} from "@/domains/business/app-activity-rules";
import { projectSettingsInput } from "@/domains/business/projects";
import { todoState } from "@/domains/business/project-profile";
import { buildActivity } from "@/server/project-activity";

/** Plan unique 33 : l'activité de Prêt — calculs purs. Données FICTIVES. */

describe("revenus de la société par trimestre", () => {
  it("abonnements et commissions de location sont isolés ; le reste compte à part", () => {
    expect(revenueKind("Abonnements")).toBe("subscriptions");
    expect(revenueKind("Abonnement annuel")).toBe("subscriptions");
    expect(revenueKind("Commissions (location)")).toBe("commissions");
    expect(revenueKind("Remboursement")).toBe("other");
    expect(revenueKind(null)).toBe("other");
  });

  it("le total d'un trimestre est exactement la somme de ses segments", () => {
    const bars = quarterBars([
      { quarter: 1, category: "Abonnements", amountEur: 2100.1 },
      { quarter: 1, category: "Commissions", amountEur: 300.2 },
      { quarter: 1, category: "Abonnements", amountEur: 0.3 },
      { quarter: 2, category: "Divers", amountEur: 15 },
      { quarter: 4, category: "Commissions", amountEur: 510 },
    ]);
    expect(bars).toHaveLength(4);
    for (const b of bars) expect(b.total).toBeCloseTo(b.subscriptions + b.commissions + b.other, 10);
    expect(bars[0]).toEqual({ quarter: 1, subscriptions: 2100.4, commissions: 300.2, other: 0, total: 2400.6 });
    expect(bars[1]!.other).toBe(15);
    expect(bars[2]!.total).toBe(0);
  });

  it("trimestre d'une date ; écart sur l'année seulement s'il y a de quoi comparer", () => {
    expect(quarterOf("2026-01-01")).toBe(1);
    expect(quarterOf("2026-06-30")).toBe(2);
    expect(quarterOf("2026-12-20")).toBe(4);
    expect(yearToDateChange(11460, 8750)).toBe(31);
    expect(yearToDateChange(100, null)).toBeNull();
    expect(yearToDateChange(100, 0)).toBeNull();
  });
});

const req = (over: Partial<SupportRequest>): SupportRequest => ({
  itemId: "x",
  title: "Demande (exemple)",
  status: "open",
  priority: "normal",
  origin: "app",
  receivedAt: new Date("2026-12-19T00:00:00Z"),
  updatedAt: null,
  ...over,
});

describe("demandes d'aide", () => {
  const now = new Date("2026-12-20T00:00:00Z");
  it("compte les ouvertes, l'âge de la plus ancienne et la clôture médiane sur 90 jours", () => {
    const stats = supportStats(
      [
        req({ itemId: "a", receivedAt: new Date("2026-12-19T15:00:00Z") }),
        req({ itemId: "b", priority: "urgent", receivedAt: new Date("2026-12-19T22:00:00Z") }),
        req({ itemId: "c", status: "closed", receivedAt: new Date("2026-12-01T00:00:00Z"), updatedAt: new Date("2026-12-01T06:00:00Z") }),
        req({ itemId: "d", status: "closed", receivedAt: new Date("2026-12-02T00:00:00Z"), updatedAt: new Date("2026-12-02T12:00:00Z") }),
        // Fermée il y a plus de 90 jours : hors du délai médian.
        req({ itemId: "e", status: "closed", receivedAt: new Date("2026-08-01T00:00:00Z"), updatedAt: new Date("2026-08-20T00:00:00Z") }),
      ],
      now,
    );
    expect(stats.open).toBe(2);
    expect(stats.oldestOpenHours).toBe(9);
    expect(stats.medianCloseHours).toBe(9);
    expect(stats.list.map((r) => r.itemId)).toEqual(["b", "a"]);
  });

  it("sans demande : zéro ouverte, aucun délai inventé", () => {
    expect(supportStats([], now)).toEqual({ open: 0, oldestOpenHours: null, medianCloseHours: null, list: [] });
  });

  it("délai lisible et état « Urgent »", () => {
    expect(delayLabel(9)).toBe("9 h");
    expect(delayLabel(72)).toBe("3 j");
    expect(todoState({ status: "new", dueOn: null, kind: "request", priority: "urgent" }, "2026-12-20")).toEqual({
      label: "Urgent",
      tone: "late",
    });
    expect(todoState({ status: "new", dueOn: null, kind: "task", priority: "urgent" }, "2026-12-20").label).not.toBe("Urgent");
  });
});

describe("en-tête et dépôt", () => {
  it("domaine d'une adresse web seulement", () => {
    expect(domainOf("https://www.app-exemple.example.test/connexion")).toBe("app-exemple.example.test");
    expect(domainOf("javascript:alert(1)")).toBeNull();
    expect(domainOf(null)).toBeNull();
  });

  it("un dépôt se donne sous la forme propriétaire/nom ; vide = aucun", () => {
    expect(projectSettingsInput.parse({ contextId: "pret", githubRepo: " exemple/app " }).githubRepo).toBe("exemple/app");
    expect(projectSettingsInput.parse({ contextId: "pret", githubRepo: "" }).githubRepo).toBeNull();
    expect(() => projectSettingsInput.parse({ contextId: "pret", githubRepo: "https://github.com/exemple/app" })).toThrow();
    expect(() => projectSettingsInput.parse({ contextId: "pret", githubRepo: "exemple" })).toThrow();
  });
});

describe("assemblage de l'activité", () => {
  const revenue = { budgets: [], year: 2026, quarters: quarterBars([]), yearToDateEur: 0, previousSamePeriodEur: null };
  it("sans application ni budget : chaque métrique est vide et dit pourquoi", () => {
    const a = buildActivity({
      today: "2026-12-20",
      appUrl: null,
      apps: [],
      kpis: [],
      revenue,
      requests: [],
      repoName: null,
      repo: null,
      now: new Date("2026-12-20T12:00:00Z"),
    });
    expect(a.metrics.map((m) => m.value)).toEqual([null, null, null, null]);
    expect(a.metrics.every((m) => m.missing)).toBe(true);
    expect(a.revenue.linked).toBe(false);
    expect(a.hub).toBeNull();
    expect(a.support.connected).toBe(false);
    expect(a.owners.every((o) => o.value === null)).toBe(true);
  });

  it("les revenus suivent l'année (écart sur la même période), pas la période choisie", () => {
    const a = buildActivity({
      today: "2026-12-20",
      appUrl: "https://app.example.test",
      apps: [],
      kpis: [],
      revenue: { ...revenue, budgets: ["actual-societe"], yearToDateEur: 1100, previousSamePeriodEur: 1000 },
      requests: [],
      repoName: null,
      repo: null,
      now: new Date("2026-12-20T12:00:00Z"),
    });
    const r = a.metrics.find((m) => m.key === "revenue.year")!;
    expect(r.value).toBe(1100);
    expect(r.ranges).toBeNull();
    expect(r.year?.change).toBe(10);
    expect(r.year?.previousLabel).toBe("même période de 2025");
    expect(a.domain).toBe("app.example.test");
  });
});
