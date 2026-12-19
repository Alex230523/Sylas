import { describe, expect, it } from "vitest";
import { profileLinks, projectProfileLabel, todoOrder, todoState } from "@/domains/business/project-profile";

/** Plan unique 30 : la fenêtre commune d'un projet. Données fictives. */

const today = "2026-12-19";

describe("état d'une ligne, calculé et dit en mots", () => {
  it("échéance passée, aujourd'hui, demain, dans la semaine, plus tard, sans date", () => {
    expect(todoState({ status: "todo", dueOn: "2026-12-18" }, today)).toEqual({ label: "En retard", tone: "late" });
    expect(todoState({ status: "todo", dueOn: today }, today)).toEqual({ label: "Aujourd'hui", tone: "soon" });
    expect(todoState({ status: "todo", dueOn: "2026-12-20" }, today)).toEqual({ label: "Demain", tone: "soon" });
    expect(todoState({ status: "todo", dueOn: "2026-12-26" }, today)).toEqual({ label: "Dans 7 jours", tone: "soon" });
    expect(todoState({ status: "todo", dueOn: "2026-12-27" }, today)).toEqual({ label: "Planifié", tone: "plan" });
    expect(todoState({ status: "todo", dueOn: null }, today)).toEqual({ label: "Sans échéance", tone: "none" });
  });

  it("en attente dit qui ; commencée dit « En cours » ; une demande neuve se signale", () => {
    expect(todoState({ status: "waiting", dueOn: "2026-12-01", waitingFor: "le comptable" }, today)).toEqual({
      label: "On attend le comptable",
      tone: "wait",
    });
    expect(todoState({ status: "waiting", dueOn: null }, today).label).toBe("En attente");
    expect(todoState({ status: "in_progress", dueOn: null }, today)).toEqual({ label: "En cours", tone: "progress" });
    // Le retard passe avant « en cours » : une tâche commencée mais dépassée est d'abord en retard.
    expect(todoState({ status: "in_progress", dueOn: "2026-12-10" }, today).label).toBe("En retard");
    expect(todoState({ status: "new", dueOn: null, kind: "request" }, today).label).toBe("Nouvelle demande");
  });

  it("ordre : échéance d'abord, sans échéance à la fin", () => {
    const rows = [
      { dueOn: null, title: "B" },
      { dueOn: "2026-12-20", title: "Z" },
      { dueOn: "2026-12-18", title: "A" },
    ];
    expect([...rows].sort(todoOrder).map((r) => r.title)).toEqual(["A", "Z", "B"]);
  });
});

describe("profil et liens de contexte", () => {
  const all = new Set(["mails", "documents", "notes", "mega-hub", "finances"]);
  it("un club, une société, un projet générique", () => {
    expect(projectProfileLabel("tigerstorm")).toBe("Club");
    expect(projectProfileLabel("pret")).toBe("Société");
    expect(projectProfileLabel("volte")).toBeNull();
  });

  it("les liens suivent les modules allumés et le profil", () => {
    expect(profileLinks("volte", [], all).map((l) => l.label)).toEqual(["Mails du projet", "Documents", "Notes"]);
    expect(profileLinks("tigerstorm", [], all).at(-1)).toEqual({ label: "Finances", href: "/finances" });
    expect(profileLinks("tigerstorm", [], new Set(["mails"])).map((l) => l.label)).toEqual(["Mails du projet"]);
    const app = { appId: "powerchair-manager", label: "Powerchair Manager", appUrl: "https://app.example.test" };
    expect(profileLinks("powerchair-manager", [app], all).slice(3)).toEqual([
      { label: "Demandes Powerchair Manager", href: "/hub?app=powerchair-manager" },
      { label: "Ouvrir Powerchair Manager", href: "https://app.example.test", external: true },
    ]);
  });

  it("une adresse d'application qui n'est pas une adresse web ne devient pas un lien", () => {
    const app = { appId: "x", label: "X", appUrl: "javascript:alert(1)" };
    expect(profileLinks("x", [app], new Set(["mega-hub"])).map((l) => l.label)).toEqual(["Demandes X"]);
  });
});
