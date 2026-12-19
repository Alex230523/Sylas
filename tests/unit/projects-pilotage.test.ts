import { describe, expect, it } from "vitest";
import { authorize, type Principal } from "@/actions/action";
import { getAction } from "@/actions/registry";
import { arrangeProjects } from "@/domains/business/project-arrange";
import { nextActionOf, projectSettingsInput, waitingOf } from "@/domains/business/projects";
import type { Task } from "@/domains/tasks/tasks";

/** Plan unique 28 : la vue de pilotage des projets. Données fictives. */

const task = (over: Partial<Task>): Task =>
  ({ id: "t", title: "Tâche", contextId: "pret", status: "todo", importance: 2, dueOn: null, waitingFor: null, ...over }) as Task;

describe("prochaine action et qui on attend", () => {
  const tasks = [
    task({ id: "a", title: "Sans date", importance: 4 }),
    task({ id: "b", title: "Bientôt", dueOn: "2026-12-22" }),
    task({ id: "c", title: "Plus tôt mais en attente", dueOn: "2026-12-20", status: "waiting", waitingFor: "le comptable" }),
    task({ id: "d", title: "Un jour", dueOn: "2026-12-19", status: "someday" }),
    task({ id: "e", title: "Autre projet", dueOn: "2026-12-19", contextId: "tigerstorm" }),
    task({ id: "f", title: "Devis", status: "waiting", waitingFor: "le menuisier" }),
  ];
  it("la tâche ouverte la plus pressée, sans les tâches en attente ni « un jour »", () => {
    expect(nextActionOf(tasks, "pret")).toEqual({ taskId: "b", title: "Bientôt", dueOn: "2026-12-22" });
    expect(nextActionOf(tasks, "volte")).toBeNull();
  });
  it("la personne attendue la plus pressée, et combien d'autres", () => {
    expect(waitingOf(tasks, "pret")).toEqual({ taskId: "c", who: "le comptable", title: "Plus tôt mais en attente", others: 1 });
    expect(waitingOf(tasks, "tigerstorm")).toBeNull();
  });
});

describe("filtres et tri", () => {
  const cards = [
    { label: "Volte", status: "active" as const, favorite: false, nextDeadline: "2026-12-21", lastActivity: "2026-12-01T10:00:00.000Z" },
    { label: "Prêt", status: "active" as const, favorite: false, nextDeadline: null, lastActivity: "2026-12-18T10:00:00.000Z" },
    { label: "Tigerstorm", status: "active" as const, favorite: true, nextDeadline: "2026-12-30", lastActivity: null },
    { label: "Ancien", status: "archived" as const, favorite: true, nextDeadline: "2026-12-19", lastActivity: null },
    { label: "Pause", status: "waiting" as const, favorite: false, nextDeadline: null, lastActivity: null },
  ];
  const labels = (list: { label: string }[]) => list.map((c) => c.label);
  it("favoris d'abord, puis l'échéance la plus proche (sans échéance à la fin) ou l'activité la plus récente", () => {
    expect(labels(arrangeProjects(cards, "actifs", "echeance"))).toEqual(["Tigerstorm", "Volte", "Prêt"]);
    expect(labels(arrangeProjects(cards, "actifs", "activite"))).toEqual(["Tigerstorm", "Prêt", "Volte"]);
  });
  it("actifs, en attente, archivés, favoris (sans les archivés), tous", () => {
    expect(labels(arrangeProjects(cards, "en-attente", "echeance"))).toEqual(["Pause"]);
    expect(labels(arrangeProjects(cards, "archives", "echeance"))).toEqual(["Ancien"]);
    expect(labels(arrangeProjects(cards, "favoris", "echeance"))).toEqual(["Tigerstorm"]);
    expect(arrangeProjects(cards, "tous", "echeance")).toHaveLength(5);
  });
});

describe("réglages d'un projet", () => {
  it("demandent au moins un changement, et rien d'autre", () => {
    expect(projectSettingsInput.safeParse({ contextId: "pret" }).success).toBe(false);
    expect(projectSettingsInput.safeParse({ contextId: "pret", favorite: true }).success).toBe(true);
    expect(projectSettingsInput.safeParse({ contextId: "pret", status: "paused" }).success).toBe(false);
    expect(projectSettingsInput.safeParse({ contextId: "pret", favorite: true, label: "x" }).success).toBe(false);
  });
  it("un proche ne peut pas les changer ; un agent les propose seulement", () => {
    const member: Principal = { kind: "member", userId: "proche", spaces: [{ space: "livres", level: "write" }] };
    const action = getAction("business.project.settings");
    expect(authorize(member, action).allowed).toBe(false);
    expect(authorize({ kind: "agent", agentId: "assistant", grant: { active: true, modules: null, overrides: {} } }, action).allowed).toBe(
      false,
    );
    expect(authorize({ kind: "owner" }, action).allowed).toBe(true);
  });
});
