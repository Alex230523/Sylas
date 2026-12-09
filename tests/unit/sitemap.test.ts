import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { currentPage, moduleOf, SITE } from "@/components/shell/sitemap";
import { networkFromSlug, NETWORK_IDS, NETWORK_SLUGS } from "@/domains/homestead/plan-format";

/** Le menu en sections : une seule liste pour le menu déroulant et les onglets des modules. */
describe("plan du site", () => {
  const pages = SITE.flatMap((s) => s.modules.flatMap((m) => m.pages));

  it("chaque page du menu existe, et aucune n'y est deux fois", () => {
    const paths = pages.map((p) => p.href);
    expect(new Set(paths).size).toBe(paths.length);
    for (const href of paths) {
      const file = join(process.cwd(), "src/app/(owner)", href === "/" ? "" : href, "page.tsx");
      expect(existsSync(file), `${href} : ${file}`).toBe(true);
    }
  });

  it("chaque module commence par sa propre adresse, et ses vues de plan sont des réseaux connus", () => {
    for (const m of SITE.flatMap((s) => s.modules)) expect(m.pages[0]!.href).toBe(m.href);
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
    expect(moduleOf("/reglages/securite")?.module.id).toBe("reglages");
    expect(moduleOf("/homestead/plan")?.module.id).toBe("homestead");
  });

  it("six sections, et pas plus de six modules dans une section", () => {
    expect(SITE).toHaveLength(6);
    for (const s of SITE) expect(s.modules.length).toBeLessThanOrEqual(6);
  });
});
