import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SETTING_COMMANDS, settingsByKeyword } from "@/lib/settings/palette";
import { searchSettings, SETTING_GROUPS, SETTING_PAGES, settingPageOf, settingState } from "@/lib/settings/registry";

/** Les règles des Réglages (01/01/2027) : sept groupes, chaque page rangée une fois, trouvable par la recherche. */
describe("registre des réglages", () => {
  const root = join(process.cwd(), "src/app/(owner)");

  it("sept groupes au plus, aucun vide", () => {
    expect(SETTING_GROUPS.length).toBeLessThanOrEqual(7);
    for (const group of SETTING_GROUPS)
      expect(
        SETTING_PAGES.some((p) => p.group === group.id),
        group.id,
      ).toBe(true);
  });

  it("chaque page de réglage du code est rangée une fois, et chaque ligne mène à une page qui existe", () => {
    const folders = readdirSync(join(root, "reglages"), { withFileTypes: true })
      .filter((e) => e.isDirectory() && existsSync(join(root, "reglages", e.name, "page.tsx")))
      .map((e) => `/reglages/${e.name}`)
      .sort();
    const listed = SETTING_PAGES.map((p) => p.href);
    expect(new Set(listed).size).toBe(listed.length);
    expect(folders.filter((f) => !listed.includes(f))).toEqual([]);
    for (const href of listed) expect(existsSync(join(root, href, "page.tsx")), href).toBe(true);
  });

  it("chaque ligne a un titre unique, une phrase et des mots-clés", () => {
    const groups = new Set<string>(SETTING_GROUPS.map((g) => g.id));
    expect(new Set(SETTING_PAGES.map((p) => p.title)).size).toBe(SETTING_PAGES.length);
    for (const page of SETTING_PAGES) {
      expect(groups.has(page.group), page.href).toBe(true);
      expect(page.text.length, page.href).toBeGreaterThan(20);
      expect(page.keywords.length, page.href).toBeGreaterThanOrEqual(2);
    }
  });

  it("le fil commun : chaque page sous /reglages se retrouve, et le bouton « Ouvrir » mène à un écran qui existe", () => {
    expect(settingPageOf("/reglages")).toBeNull();
    expect(settingPageOf("/reglages/mails")?.title).toBe("Mails");
    expect(settingPageOf("/reglages/mails/quelque-chose")?.title).toBe("Mails");
    expect(settingPageOf("/connecteurs")).toBeNull();
    for (const page of SETTING_PAGES) {
      if (page.href.startsWith("/reglages/")) expect(settingPageOf(page.href), page.href).toBe(page);
      if (page.module) expect(existsSync(join(root, page.module.href, "page.tsx")), page.module.href).toBe(true);
    }
    // Aucune page de réglage n'écrit plus son propre retour : le fil est posé une fois, par la mise en page.
    const own = readdirSync(join(root, "reglages"), { withFileTypes: true })
      .filter((e) => e.isDirectory() && existsSync(join(root, "reglages", e.name, "page.tsx")))
      .filter((e) => /href="\/reglages"/.test(readFileSync(join(root, "reglages", e.name, "page.tsx"), "utf8")))
      .map((e) => e.name);
    expect(own).toEqual([]);
  });

  it("la palette ⌘K tient ses réglages du registre : chaque page s'y trouve, par son nom ou par un mot-clé", () => {
    const hrefs = new Set(SETTING_COMMANDS.map((c) => c.href));
    // Les deux vues des journaux gardent leur propre commande dans la palette.
    const palette = readFileSync(join(root, "../../components/shell/command-palette.tsx"), "utf8");
    expect(palette).toContain('href: "/reglages/journaux"');
    for (const page of SETTING_PAGES.filter((p) => p.href.startsWith("/reglages/") && p.href !== "/reglages/journaux"))
      expect(hrefs.has(page.href), page.href).toBe(true);
    // Plus aucune commande de réglage écrite à la main, hors journaux.
    const manual = [...palette.matchAll(/href: "(\/reglages\/[a-z-]+)/g)].map((m) => m[1]);
    expect([...new Set(manual)]).toEqual(["/reglages/journaux"]);
    // Un mot-clé trouve la page ; un mot du nom ne la répète pas (elle est déjà parmi les commandes).
    expect(settingsByKeyword("strava").map((c) => c.href)).toContain("/reglages/sport");
    expect(settingsByKeyword("Sport").map((c) => c.href)).not.toContain("/reglages/sport");
    expect(settingsByKeyword("s")).toEqual([]);
  });

  it("chaque module mène à sa page de réglage (règle 10, sens module → réglage)", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name)) : e.name === "page.tsx" ? [join(dir, e.name)] : [],
      );
    for (const page of SETTING_PAGES.filter((p) => p.module)) {
      const sources = walk(join(root, page.module!.href)).map((file) => readFileSync(file, "utf8"));
      expect(
        sources.some((source) => source.includes(`href="${page.href}"`)),
        `${page.module!.href} → ${page.href}`,
      ).toBe(true);
    }
  });

  it("les quatre étages : chaque page de réglage les suit, sauf celles d'un seul bloc", () => {
    // Une page d'un seul bloc n'a rien à ordonner : un titre d'étage au-dessus d'un bloc unique ne serait que du bruit.
    // Cette liste ne fait que raccourcir : une page qui gagne un second bloc passe aux étages.
    const singleBlock = ["apparence", "contextes", "journaux", "modules", "securite"];
    const without = readdirSync(join(root, "reglages"), { withFileTypes: true })
      .filter((e) => e.isDirectory() && existsSync(join(root, "reglages", e.name, "page.tsx")))
      .filter((e) => !/<Settings(Stage|Advanced)\b/.test(readFileSync(join(root, "reglages", e.name, "page.tsx"), "utf8")))
      .map((e) => e.name)
      .sort();
    expect(without).toEqual(singleBlock);
  });

  it("la recherche ignore les accents et la casse, et demande tous les mots", () => {
    expect(searchSettings("securite").map((p) => p.title)).toContain("Sécurité");
    expect(searchSettings("STRAVA").map((p) => p.title)).toEqual(["Sport"]);
    expect(searchSettings("signature").map((p) => p.title)).toEqual(["Mails"]);
    expect(searchSettings("plafond").map((p) => p.title)).toEqual(["IA", "Budget"]);
    expect(searchSettings("plafond serveur").map((p) => p.title)).toEqual(["Budget"]);
    expect(searchSettings("zzz introuvable")).toEqual([]);
    expect(searchSettings("  ")).toHaveLength(SETTING_PAGES.length);
  });

  it("l'état d'une page vient de ses connecteurs, le pire d'abord", () => {
    const mails = SETTING_PAGES.find((p) => p.href === "/reglages/mails")!;
    const one = (status: "never" | "ok" | "error" | "needs_auth", kind = "gmail", enabled = true) => ({ kind, status, enabled });
    expect(settingState(mails, [])).toEqual({ tone: "unknown", label: "Pas branché" });
    expect(settingState(mails, [one("ok")])).toEqual({ tone: "ok", label: "Branché" });
    expect(settingState(mails, [one("ok"), one("ok", "outlook-graph")])).toEqual({ tone: "ok", label: "2 branchés" });
    expect(settingState(mails, [one("ok"), one("error", "outlook-graph")])).toEqual({ tone: "warning", label: "2 branchés · en échec" });
    expect(settingState(mails, [one("error"), one("needs_auth", "outlook-graph")])?.tone).toBe("critical");
    expect(settingState(mails, [one("never")])).toEqual({ tone: "unknown", label: "Branché · jamais synchronisé" });
    // Un connecteur éteint ou d'une autre page ne compte pas ; une page sans connecteur n'a pas d'état.
    expect(settingState(mails, [one("ok", "gmail", false), one("ok", "slack")])?.label).toBe("Pas branché");
    expect(
      settingState(
        SETTING_PAGES.find((p) => p.href === "/reglages/apparence")!,
        [one("ok")],
      ),
    ).toBeNull();
  });
});
