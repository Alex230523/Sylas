import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { currentPage, DAILY, moduleOf, QUICK_LINKS, SITE } from "@/components/shell/sitemap";
import { networkFromSlug, NETWORK_IDS, NETWORK_SLUGS } from "@/domains/homestead/plan-format";

/** Le menu en sections : une seule liste pour le menu déroulant et les onglets des modules. */
describe("plan du site", () => {
  const pages = [DAILY, ...SITE].flatMap((s) => s.modules.flatMap((m) => m.pages));

  it("chaque page du menu existe, et aucune n'y est deux fois", () => {
    const paths = pages.map((p) => p.href);
    expect(new Set(paths).size).toBe(paths.length);
    for (const href of paths) {
      const file = join(process.cwd(), "src/app/(owner)", href === "/" ? "" : href, "page.tsx");
      expect(existsSync(file), `${href} : ${file}`).toBe(true);
    }
  });

  it("chaque module commence par sa propre adresse, et ses vues de plan sont des réseaux connus", () => {
    for (const m of [DAILY, ...SITE].flatMap((s) => s.modules)) expect(m.pages[0]!.href).toBe(m.href);
    const parts = pages.flatMap((p) => p.parts ?? []);
    const slugs = parts.map((p) => new URL(p.href, "http://sylas.example.test").searchParams.get("vue")).filter((v) => v !== null);
    expect(slugs.map((s) => networkFromSlug(s))).toEqual(NETWORK_IDS);
    expect(networkFromSlug("inconnu")).toBeNull();
    expect(Object.values(NETWORK_SLUGS)).toEqual(slugs);
  });

  it("retrouve le module et l'onglet d'une page, fiches comprises", () => {
    expect(moduleOf("/")).toBeNull();
    expect(moduleOf("/sport/seances")?.module.id).toBe("sport");
    expect(moduleOf("/sport/seances")?.section.id).toBe("sante");
    const projet = moduleOf("/taches/projets/3f1a")!;
    expect(currentPage(projet.module, "/taches/projets/3f1a")?.label).toBe("Projets");
    expect(currentPage(projet.module, "/taches/9c2b")?.label).toBe("Aujourd'hui");
    // « /notes » ne doit pas prendre « /notesbis » pour une de ses pages.
    expect(moduleOf("/notesbis")).toBeNull();
    const meuble = moduleOf("/inventaire/bibliotheque/meuble/42")!;
    expect(currentPage(meuble.module, "/inventaire/bibliotheque/meuble/42")?.label).toBe("Bibliothèque");
    // 30/12/2026 : les fiches des livres sous Bibliothèque, Prêts et « Pour l'assurance » sous Objets.
    expect(currentPage(meuble.module, "/inventaire/livres/42")?.label).toBe("Bibliothèque");
    // 01/01/2027 : l'onglet « Objets » s'appelle « Inventaire » (demande d'Alex).
    expect(currentPage(meuble.module, "/inventaire/prets")?.label).toBe("Inventaire");
    expect(currentPage(meuble.module, "/inventaire/assurance")?.label).toBe("Inventaire");
    expect(currentPage(meuble.module, "/inventaire")?.label).toBe("Vue d'ensemble");
    // 01/01/2027 : Agenda a un second onglet, « Trajets et lieux » ; une fiche d'événement reste sous « Agenda ».
    const agenda = moduleOf("/agenda/trajets")!;
    expect(currentPage(agenda.module, "/agenda/trajets")?.label).toBe("Trajets et lieux");
    expect(currentPage(agenda.module, "/agenda/evenements/42")?.label).toBe("Agenda");
    expect(moduleOf("/reglages/securite")?.module.id).toBe("reglages");
    expect(moduleOf("/homestead/plan")?.module.id).toBe("homestead");
  });

  it("cinq sections, et pas plus de six modules dans une section", () => {
    expect(SITE).toHaveLength(5);
    for (const s of SITE) expect(s.modules.length).toBeLessThanOrEqual(6);
  });

  it("plan unique 02 : ni Organisation, ni Projets en double, ni Déposer à part", () => {
    expect(SITE.map((s) => s.label)).toEqual(["Santé et forme", "Argent et papiers", "Maison", "Souvenirs et loisirs", "SYLAS"]);
    // Ce que le menu affiche : les entrées du quotidien, puis les modules des sections.
    const shown = [...QUICK_LINKS.map((l) => l.label), ...SITE.flatMap((s) => s.modules.map((m) => m.label))];
    expect(shown.filter((l) => l === "Projets")).toHaveLength(1);
    expect(QUICK_LINKS.find((l) => l.label === "Projets")?.href).toBe("/hub");
    expect(shown).not.toContain("Déposer");
    expect(shown).not.toContain("Organisation");
    // Mails, Messages puis Contacts (décision d'Alex du 19/12) ; Courses dans la Maison ; le dépôt dans Documents ; les vacances dans Voyages.
    const labels = QUICK_LINKS.map((l) => l.label);
    expect(labels.indexOf("Messages")).toBe(labels.indexOf("Mails") + 1);
    expect(labels.indexOf("Contacts")).toBe(labels.indexOf("Messages") + 1);
    expect(moduleOf("/courses")?.section.id).toBe("maison");
    expect(moduleOf("/deposer")?.module.id).toBe("documents");
    expect(currentPage(moduleOf("/deposer")!.module, "/deposer")?.label).toBe("Déposer");
    expect(currentPage(moduleOf("/voyages")!.module, "/voyages")?.label).toBe("Vacances");
    // Santé et Sport restent deux modules distincts sous un même résumé.
    expect(moduleOf("/sante")?.module.id).toBe("sante");
    expect(moduleOf("/sport")?.module.id).toBe("sport");
    expect(moduleOf("/sport")?.section.label).toBe("Santé et forme");
    // Les onglets des modules du quotidien restent : Tâches › Projets (vue métier), Mails › Newsletters.
    expect(currentPage(moduleOf("/taches/projets")!.module, "/taches/projets")?.label).toBe("Projets");
    expect(moduleOf("/mails/digest")?.module.id).toBe("mails");
    expect(QUICK_LINKS.filter((l) => l.count).map((l) => [l.label, l.count])).toEqual([
      ["Aujourd'hui", "notifications"],
      ["Mails", "mails"],
      ["Messages", "messages"],
    ]);
  });
});
