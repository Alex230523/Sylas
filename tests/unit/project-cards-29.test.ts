import { describe, expect, it } from "vitest";
import { authorize, type Principal } from "@/actions/action";
import { getAction } from "@/actions/registry";
import { changeSince, comparableChange, parseWindowAction, projectActions, signed, sinceVisitParts } from "@/domains/business/project-card";
import type { ProjectPilotage } from "@/domains/business/projects";
import { addDays } from "@/lib/time";
import { buildProjectCards } from "@/server/project-cards";

/** Plan unique 29 : les cartes « Mes projets ». Données fictives. */

const today = "2026-12-19";
/** Une valeur par jour, de `days` jours avant aujourd'hui jusqu'à aujourd'hui. */
const daily = (days: number, start: number, step = 1) =>
  Array.from({ length: days + 1 }, (_, i) => ({ day: addDays(today, i - days), value: start + i * step }));

describe("écarts sur des séries comparables", () => {
  it("un an d'historique : un écart sur chaque période", () => {
    const points = daily(400, 100);
    expect(comparableChange(points, today, "7j")).toMatchObject({ base: { day: "2026-12-12" }, delta: 7 });
    expect(comparableChange(points, today, "1m")).toMatchObject({ delta: 30 });
    expect(comparableChange(points, today, "1a")).toMatchObject({ delta: 365, percent: Math.round((365 / 135) * 100) });
  });

  it("un historique commencé il y a trois jours n'a d'écart ni sur un mois ni sur un an", () => {
    const points = daily(3, 40);
    expect(comparableChange(points, today, "7j")).toBeNull();
    expect(comparableChange(points, today, "1m")).toBeNull();
    expect(comparableChange(points, today, "1a")).toBeNull();
  });

  it("une lecture manquée au début de la période passe, dans la tolérance (trois jours sur un mois)", () => {
    const points = daily(40, 10).filter((p) => p.day < addDays(today, -32) || p.day > addDays(today, -28));
    expect(comparableChange(points, today, "1m")).toMatchObject({ base: { day: addDays(today, -33) } });
    const gap = daily(40, 10).filter((p) => p.day < addDays(today, -34) || p.day > addDays(today, -26));
    expect(comparableChange(gap, today, "1m")).toBeNull();
  });

  it("une base à zéro donne un écart sans pourcentage ; un seul point, rien", () => {
    expect(comparableChange(daily(7, 0), today, "7j")).toMatchObject({ delta: 7, percent: null });
    expect(comparableChange([{ day: addDays(today, -7), value: 5 }], today, "7j")).toBeNull();
  });

  it("depuis la visite : la valeur connue ce jour-là contre la plus récente", () => {
    const points = [
      { day: "2026-12-10", value: 40 },
      { day: "2026-12-15", value: 42 },
      { day: "2026-12-19", value: 45 },
    ];
    expect(changeSince(points, "2026-12-16")).toBe(3);
    expect(changeSince(points, "2026-12-19")).toBeNull();
    expect(changeSince(points, "2026-12-01")).toBeNull();
  });
});

describe("résumé depuis la dernière visite", () => {
  it("dit ce qui est arrivé, et seulement cela", () => {
    const base = { seenAt: "2026-12-17T10:00:00.000Z", mails: 0, newTasks: 0, doneTasks: 0, metrics: [] };
    expect(sinceVisitParts(base)).toEqual([]);
    expect(sinceVisitParts({ ...base, mails: 2, doneTasks: 1, metrics: [{ label: "Fauteuils suivis", delta: -1.5, unit: null }] })).toEqual(
      ["2 mails arrivés", "1 tâche faite", "Fauteuils suivis −1,5"],
    );
    expect(signed(3)).toBe("+3");
    expect(signed(0)).toBe("0");
  });
});

describe("deux actions selon le projet et les modules allumés", () => {
  const all = new Set(["mega-hub", "mails", "documents"]);
  it("Tigerstorm, Prêt et Parasport Manager ont chacun les leurs", () => {
    expect(projectActions("tigerstorm", [], all).map((a) => a.label)).toEqual(["Noter un défraiement", "Mails du projet"]);
    expect(projectActions("tigerstorm", [], all)[0]!.href).toBe("/projets/tigerstorm?action=defraiement");
    expect(projectActions("pret", [{ appId: "pret", open: 3 }], all)).toEqual([
      { label: "Noter un versement", href: "/projets/pret?action=versement" },
      { label: "Demandes et tâches (3)", href: "/hub?app=pret" },
    ]);
    expect(projectActions("parasport", [{ appId: "powerchair-manager", open: 0 }], all).map((a) => a.label)).toEqual([
      "Demandes et tâches",
      "Mails du projet",
    ]);
  });

  it("un module éteint retire son action", () => {
    expect(projectActions("parasport", [{ appId: "pm", open: 1 }], new Set(["documents"])).map((a) => a.label)).toEqual(["Documents"]);
    expect(projectActions("tigerstorm", [], new Set()).map((a) => a.label)).toEqual(["Noter un défraiement", "Ajouter un sponsor"]);
    expect(projectActions("volte", [], new Set())).toEqual([]);
  });

  it("une action de carte n'ouvre que les formulaires connus", () => {
    expect(parseWindowAction("versement")).toBe("versement");
    expect(parseWindowAction("supprimer")).toBeNull();
    expect(parseWindowAction(undefined)).toBeNull();
  });

  it("une visite se note par Alex, jamais par une IA", () => {
    const agent = { kind: "agent", agentId: "a", policies: {}, grants: [] } as unknown as Principal;
    expect(authorize(agent, getAction("business.project.seen")).allowed).toBe(false);
  });
});

describe("la carte assemblée", () => {
  const ctx = (id: string, label: string) => ({ id, label, color: "#2563EB", position: 0, archived_at: null, parent_id: null });
  const app = {
    connectorId: "c-pm",
    appId: "powerchair-manager",
    label: "Powerchair Manager",
    appUrl: null,
    contextId: "parasport",
    enabled: true,
    status: "ok",
    lastSuccessAt: new Date("2026-12-19T08:00:00Z"),
    lastError: null,
    capabilities: [],
    openTasks: 1,
    openRequests: 1,
    metrics: [
      { key: "chairs", label: "Fauteuils suivis", value: 45, unit: null, period: null, trend: "up" as const },
      { key: "clubs", label: "Clubs", value: 3, unit: null, period: null, trend: null },
    ],
  };
  const pilotage = new Map<string, ProjectPilotage>([
    [
      "parasport",
      {
        status: "active",
        favorite: false,
        nextEvent: null,
        counts: { mails: 0, documents: 0, contacts: 0 },
        lastActivity: null,
        waiting: null,
        sinceVisit: { seenAt: new Date("2026-12-16T09:00:00Z"), mails: 1, newTasks: 0, doneTasks: 2 },
      },
    ],
  ]);
  const history = new Map([["c-pm:chairs", daily(10, 35)]]);

  it("sous-titre, chiffres avec courbe et écart, résumé et actions", () => {
    const [parasport, volte] = buildProjectCards(
      [ctx("parasport", "Parasport Manager"), ctx("volte", "Volte")],
      [app],
      [],
      [],
      today,
      new Date(`${today}T09:00:00Z`),
      { pilotage, history, modules: new Set(["mega-hub", "mails"]) },
    );
    expect(parasport!.subtitle).toBe("Powerchair Manager");
    const chairs = parasport!.metrics[0]!;
    expect(chairs.ranges["7j"].change).toEqual({ delta: 7, percent: Math.round((7 / 38) * 100) });
    expect(chairs.ranges["7j"].points).not.toBe("");
    // Dix jours d'historique : pas d'écart « sur 1 an », mais la courbe de ce qui est connu.
    expect(chairs.ranges["1a"].change).toBeNull();
    expect(chairs.since).toBe(addDays(today, -10));
    // Un chiffre sans historique : ni courbe ni écart.
    expect(parasport!.metrics[1]!.ranges["1m"]).toEqual({ change: null, points: "" });
    expect(parasport!.sinceVisit).toEqual({
      seenAt: "2026-12-16T09:00:00.000Z",
      mails: 1,
      newTasks: 0,
      doneTasks: 2,
      metrics: [{ label: "Fauteuils suivis", delta: 3, unit: null }],
    });
    expect(parasport!.actions.map((a) => a.label)).toEqual(["Demandes et tâches (2)", "Mails du projet"]);
    // Projet sans application, jamais ouvert.
    expect(volte).toMatchObject({ subtitle: "Sans application branchée", metrics: [], sinceVisit: null, connected: false });
  });
});
