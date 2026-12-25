import { describe, expect, it } from "vitest";
import { intendedTarget, shownPath } from "../../src/components/shell/intended-path";

describe("le repère du menu suit le clic", () => {
  const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  const link = (href: string, extra: Partial<{ target: string; download: boolean }> = {}) => ({
    href,
    target: "",
    download: false,
    ...extra,
  });
  const origin = "https://sylas.example.test";

  it("un clic ordinaire sur un lien du menu vise sa page", () => {
    expect(intendedTarget(plain, link(`${origin}/agenda?vue=mois`), origin, "/taches")).toBe("/agenda");
    expect(intendedTarget(plain, link("/mails"), origin, "/")).toBe("/mails");
  });

  it("nouvel onglet, téléchargement, autre site ou page déjà affichée : rien", () => {
    expect(intendedTarget({ ...plain, metaKey: true }, link("/agenda"), origin, "/")).toBeNull();
    expect(intendedTarget({ ...plain, button: 1 }, link("/agenda"), origin, "/")).toBeNull();
    expect(intendedTarget(plain, link("/agenda", { target: "_blank" }), origin, "/")).toBeNull();
    expect(intendedTarget(plain, link("/export.csv", { download: true }), origin, "/")).toBeNull();
    expect(intendedTarget(plain, link("https://ailleurs.example.test/agenda"), origin, "/")).toBeNull();
    expect(intendedTarget(plain, link("/#capture"), origin, "/")).toBeNull();
  });

  it("l'intention ne vaut que depuis la page où le clic a eu lieu", () => {
    expect(shownPath("/taches", { from: "/taches", to: "/agenda" })).toBe("/agenda");
    // La page est arrivée, ou on est allé ailleurs : c'est la page affichée qui compte.
    expect(shownPath("/agenda", { from: "/taches", to: "/agenda" })).toBe("/agenda");
    expect(shownPath("/mails", { from: "/taches", to: "/agenda" })).toBe("/mails");
    expect(shownPath("/taches", null)).toBe("/taches");
  });
});
