import { expect, test, type Page } from "@playwright/test";
import { DAILY, QUICK_LINKS, SITE } from "../../src/components/shell/sitemap";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";

/**
 * Tour de tous les boutons de la plateforme, page par page (16 décembre) :
 *
 * - chaque page du menu s'ouvre sans erreur (statut, exception JavaScript) ;
 * - chaque bouton visible a un nom (sinon un lecteur d'écran dit « bouton ») ;
 * - les commandes sans risque (choix d'une vue ou d'une période, menus et
 *   sections dépliables) se cliquent sans faire tomber la page ;
 * - chaque lien interne mène quelque part (ni 404, ni erreur du serveur).
 *
 * Les boutons qui écrivent (valider, supprimer, envoyer) ne se cliquent pas
 * ici : leurs parcours ont chacun leur test dans les spécifications des lots.
 */

const PAGES = [
  "/recherche/fichiers",
  "/engagements",
  ...new Set([
    ...QUICK_LINKS.map((l) => l.href),
    ...[DAILY, ...SITE].flatMap((s) =>
      s.modules.flatMap((m) => [m.href, ...m.pages.flatMap((p) => [p.href, ...(p.parts ?? []).map((x) => x.href)])]),
    ),
    ...[
      "agenda",
      "budget",
      "contacts",
      "contextes",
      "documents",
      "finances",
      "hub",
      "ia",
      "journaux",
      "mails",
      "maison",
      "modules",
      "notes",
      "notifications",
      "photos",
      "agents",
      "proches",
      "raccourcis",
      "securite",
      "sport",
      "streameo",
      "taches",
    ].map((r) => `/reglages/${r}`),
    "/concentration",
    "/?moment=matin",
    "/?moment=soir",
  ]),
];

// Liens qui défont la session ou téléchargent : on ne les suit pas.
const SKIP_LINK = /\/api\/auth|deconnexion|\/export|telecharger|\.(zip|pdf|csv|ics|vcf|json)(\?|$)/;

type Problem = { page: string; what: string };

async function visibleUnnamedButtons(page: Page): Promise<string[]> {
  return page.locator("button:visible, [role=button]:visible").evaluateAll((nodes) =>
    nodes
      .filter((n) => {
        const el = n as HTMLElement;
        const label =
          el.getAttribute("aria-label") ??
          (el.getAttribute("aria-labelledby") ?? "")
            .split(" ")
            .map((id) => document.getElementById(id)?.textContent ?? "")
            .join("") ??
          "";
        // Un bouton dessiné en SVG (<g role="button">) n'a pas d'innerText : on lit alors son texte.
        return !((el.innerText ?? el.textContent ?? "").trim() || label.trim() || el.getAttribute("title")?.trim());
      })
      .map((n) => n.outerHTML.slice(0, 120)),
  );
}

test("toutes les pages s'ouvrent, tous les boutons ont un nom, les commandes sans risque répondent", async ({ browser }) => {
  test.setTimeout(600_000);
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
  });
  const page = await context.newPage();
  const problems: Problem[] = [];
  const links = new Map<string, string>();
  let current = "";
  page.on("pageerror", (error) => problems.push({ page: current, what: `exception : ${error.message.slice(0, 160)}` }));

  for (const path of PAGES) {
    current = path;
    const response = await page.goto(path);
    if (!response || response.status() >= 400) {
      problems.push({ page: path, what: `statut ${response?.status() ?? "aucun"}` });
      continue;
    }
    await page.waitForLoadState("networkidle");

    for (const html of await visibleUnnamedButtons(page)) problems.push({ page: path, what: `bouton sans nom : ${html}` });

    for (const href of await page.locator("a[href^='/']").evaluateAll((as) => as.map((a) => a.getAttribute("href")!))) {
      if (!SKIP_LINK.test(href) && !links.has(href)) links.set(href, path);
    }

    // Commandes sans risque : vues et périodes (boutons à état dans un groupe), puis dépliables.
    const toggles = page.locator("main [role=group] button[aria-pressed]:visible, main button[aria-expanded]:visible");
    const count = Math.min(await toggles.count(), 20);
    for (let i = 0; i < count; i++) {
      const toggle = toggles.nth(i);
      if (!(await toggle.isVisible()) || (await toggle.isDisabled())) continue;
      const name = (await toggle.innerText()).trim().slice(0, 40);
      await toggle.click({ timeout: 5_000 }).catch(() => problems.push({ page: path, what: `ne se clique pas : « ${name} »` }));
      await page.keyboard.press("Escape");
    }
    if (page.url() !== `${E2E_BASE_URL}${path}` && !page.url().startsWith(`${E2E_BASE_URL}${path.split("?")[0]}`)) {
      // Un bouton « sans risque » ne doit pas quitter la page.
      problems.push({ page: path, what: `une commande a quitté la page pour ${page.url().replace(E2E_BASE_URL, "")}` });
    }
  }

  for (const [href, from] of links) {
    const response = await page.request.get(href, { maxRedirects: 5 });
    if (response.status() >= 400) problems.push({ page: from, what: `lien ${href} : statut ${response.status()}` });
  }

  await context.close();
  expect(problems.map((p) => `${p.page} — ${p.what}`)).toEqual([]);
});

test("sur téléphone (390 px), aucune page ne déborde sur le côté", async ({ browser }) => {
  test.setTimeout(600_000);
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  const problems: string[] = [];
  for (const path of PAGES) {
    const response = await page.goto(path);
    if (!response || response.status() >= 400) continue;
    await page.waitForLoadState("networkidle");
    // Ce qui dépasse à droite, hors des cadres qui défilent exprès (tableaux, semaine) : les plus larges d'abord.
    const culprits = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth <= width + 1) return [];
      const scrolls = (el: Element | null): boolean => {
        for (let e = el?.parentElement; e; e = e.parentElement) {
          const style = getComputedStyle(e);
          if (["auto", "scroll", "hidden", "clip"].includes(style.overflowX)) return true;
        }
        return false;
      };
      return [...document.querySelectorAll("body *")]
        .filter((el) => el.getBoundingClientRect().right > width + 1 && !scrolls(el) && getComputedStyle(el).position !== "fixed")
        .map((el) => ({
          right: Math.round(el.getBoundingClientRect().right),
          what: `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)}`,
        }))
        .sort((a, b) => b.right - a.right)
        .slice(0, 3)
        .map((c) => `${c.what} (${c.right} px)`);
    });
    if (culprits.length) problems.push(`${path} — ${culprits.join(", ")}`);
  }
  await context.close();
  expect(problems).toEqual([]);
});
