import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { createPool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Recette finale des 18 vues (plan unique 45) : les six grandes vues et les
 * douze fenêtres des maquettes (canevas « SYLAS — ergonomie et allègement »),
 * sur les données de démonstration, à 1440 et 390 px.
 *
 * Pour chaque vue : statut, un seul h1, aucune exception, aucun débordement,
 * axe (contraste compris), puis les RÉGIONS dans l'ordre de la page avec leur
 * boîte — ce qui permet de mesurer ordre, alignement, hauteur et espaces face
 * à la maquette. Pour chaque fenêtre : badge, titre, croix, deux actions au
 * plus, fermeture (Échap, adresse), réouverture par lien direct après
 * actualisation. Avec SYLAS_E2E_CAPTURES=<dossier>, les captures et la
 * matrice mesurée (`recette.json`) y sont écrites.
 */
const folder = process.env.SYLAS_E2E_CAPTURES;

type Box = { name: string; x: number; y: number; w: number; h: number };
type Measure = {
  view: string;
  width: number;
  path: string;
  status: number;
  h1: string[];
  errors: string[];
  overflow: number;
  regions: Box[];
  charts: number;
};

/** Les six grandes vues et l'artboard de référence. */
export const VIEWS = [
  { id: "aujourdhui", ref: "Version 2 — Aujourd'hui, complet", path: "/?moment=journee" },
  { id: "finances", ref: "Version 2 — Finances en graphes", path: "/finances" },
  { id: "habitudes", ref: "Version 3 — Habitudes, historique", path: "/journal/historique?periode=mois" },
  { id: "tigerstorm", ref: "Version 3 — Projet Tigerstorm, ouvert", path: "/projets/tigerstorm" },
  { id: "pret", ref: "Version 3 — Projet Prêt, ouvert", path: "/projets/pret?periode=1a" },
  { id: "concentration", ref: "Version 3 — Mode concentration", path: "/concentration" },
] as const;

async function measure(page: Page, view: string, path: string, width: number): Promise<Measure> {
  const errors: string[] = [];
  const onError = (e: Error) => errors.push(e.message.slice(0, 200));
  page.on("pageerror", onError);
  const response = await page.goto(path);
  await page.waitForLoadState("networkidle").catch(() => undefined);
  page.off("pageerror", onError);
  const data = await page.evaluate(() => {
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return {
        x: Math.round(r.left + window.scrollX),
        y: Math.round(r.top + window.scrollY),
        w: Math.round(r.width),
        h: Math.round(r.height),
      };
    };
    const main = document.querySelector("main") ?? document.body;
    // Une région nommée : une section reliée à son titre, ou un rôle explicite. Les régions imbriquées comptent aussi.
    const regions = [...main.querySelectorAll("section[aria-labelledby], [role=region][aria-label], section[aria-label]")]
      .filter((el) => (el as HTMLElement).offsetParent !== null)
      .map((el) => {
        const id = el.getAttribute("aria-labelledby");
        // innerText : le texte affiché (une période masquée par le sélecteur ne compte pas, comme pour un lecteur d'écran).
        const name = (id ? (document.getElementById(id) as HTMLElement | null)?.innerText : el.getAttribute("aria-label")) ?? "";
        return { name: name.replace(/\s+/g, " ").trim().slice(0, 60), ...box(el) };
      });
    return {
      h1: [...document.querySelectorAll("h1")].map((h) => (h as HTMLElement).innerText.trim()),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      regions,
      // Un graphe : une image dessinée et nommée (SVG, canvas) ou une barre de progression annoncée.
      charts: main.querySelectorAll("svg[role=img], svg[aria-label], canvas, figure svg, [role=img]").length,
    };
  });
  return { view, width, path, status: response?.status() ?? 0, errors, ...data };
}

test("recette des 18 vues : six grandes vues et douze fenêtres, bureau et mobile", async ({ browser }) => {
  test.setTimeout(600_000);
  // Les données de démonstration, comme la suite de captures (idempotent).
  const reset = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  execFileSync(process.execPath, ["--import", "tsx", "scripts/demo-seed.ts"], {
    env: { ...process.env, DATABASE_URL: process.env.SYLAS_E2E_DATABASE_URL!, SYLAS_ENCRYPTION_KEYS: E2E_ENCRYPTION_KEYS },
    stdio: "ignore",
  });
  await reset.query(`UPDATE "session" SET "createdAt" = now()`);
  const today = (await reset.query<{ d: string }>(`SELECT (now() AT TIME ZONE 'Europe/Brussels')::date::text AS d`)).rows[0]!.d;
  const idOf = async (externalId: string) =>
    (await reset.query<{ id: string }>(`SELECT id FROM items WHERE source = 'demo' AND external_id = $1`, [externalId])).rows[0]?.id;
  const trip = await idOf("demo-voyage-lisbonne");
  const project = await idOf("demo-projet-subsides");
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
  });
  const page = await context.newPage();
  const matrix: { views: Measure[]; windows: unknown[] } = { views: [], windows: [] };

  // Les budgets Actual sont relevés puis coupés : un budget laissé en marche par un test précédent
  // (« Perso (e2e) ») rendrait l'état vide invisible selon l'ordre des tests. Remis tels quels à la fin.
  const budgets = (await reset.query<{ id: string; enabled: boolean }>(`SELECT id, enabled FROM connectors WHERE kind = 'actual-budget'`))
    .rows;
  await reset.query(`UPDATE connectors SET enabled = false WHERE kind = 'actual-budget'`);
  try {
    // ── État vide : aucun budget en marche, la prévision le dit (écart corrigé au plan 45) ──
    await page.goto("/finances");
    await expect(page.getByText(/Prévision indisponible : aucun budget d'Actual en marche/)).toBeVisible();
    await page.goto("/?moment=journee");
    await expect(page.getByText(/Aucun budget d'Actual en marche/)).toBeVisible();
    // Pour comparer à la maquette des Finances (M7) : le budget de démonstration en marche, sur la base de test seule.
    await reset.query(`UPDATE connectors SET enabled = true WHERE id = 'actual-demo'`);

    // ── Six grandes vues ────────────────────────────────────────────────
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      for (const v of VIEWS) {
        const m = await measure(page, v.id, v.path, width);
        matrix.views.push(m);
        expect.soft(m.status, `${v.id} ${width}`).toBeLessThan(400);
        expect.soft(m.errors, `${v.id} ${width}`).toEqual([]);
        expect.soft(m.h1.length, `${v.id} ${width} : un seul h1`).toBe(1);
        expect.soft(m.overflow, `${v.id} ${width} : débordement`).toBeLessThanOrEqual(0);
        if (folder) await page.screenshot({ path: `${folder}/recette-${v.id}-${width}.png`, fullPage: true });
        await page.evaluate(() => window.scrollTo(0, 0));
        await expectNoA11yViolations(page);
      }
    }

    // ── M8 et règle prioritaire, sur téléphone (le bureau est vérifié par lot-14b « plan 01 » à « plan 03 ») ──
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/?moment=journee");
    await page.locator(".side-top").getByRole("button", { name: "Menu" }).click();
    const menu = page.getByRole("navigation", { name: "Navigation principale" });
    await expect(menu).toBeVisible();
    await expect(menu.getByText(/^Domaines$/i)).toHaveCount(0);
    for (const section of ["Santé et forme", "Argent et papiers", "Maison", "Souvenirs et loisirs", "SYLAS"]) {
      const button = menu.getByRole("button", { name: new RegExp(`^${section}`) });
      if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
    }
    await expect(menu.getByRole("link", { name: "Projets", exact: true })).toHaveCount(1);
    await expect(menu.getByRole("link", { name: "Contacts", exact: true })).toHaveAttribute("href", "/contacts");
    await expect(menu.locator('a[href="/maison"]')).toHaveCount(1);
    await page.locator(".side-top").getByRole("button", { name: "Menu" }).click();
    // Couple, Famille, Amis, Foyer et Vacances : jamais une carte projet, ni sur Aujourd'hui ni sur la page Projets.
    for (const path of ["/?moment=journee", "/hub"]) {
      await page.goto(path);
      const projects = page.getByRole("region", { name: /^Projets/ });
      await expect(projects.getByRole("heading", { name: "Tigerstorm", exact: true })).toBeVisible();
      for (const label of ["Couple", "Famille", "Amis", "Foyer", "Vacances"]) {
        await expect(projects.getByRole("heading", { name: label, exact: true })).toHaveCount(0);
      }
    }

    // ── Douze fenêtres : tout ce qui ouvre une fiche sur Aujourd'hui ─────
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.goto("/?moment=journee");
      const openers = page.locator("main [aria-haspopup=dialog]");
      const count = await openers.count();
      const seen = new Set<string>();
      for (let i = 0; i < count; i++) {
        const opener = openers.nth(i);
        if (!(await opener.isVisible())) continue;
        await opener.scrollIntoViewIfNeeded();
        await opener.click();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        const ref = new URL(page.url()).searchParams.get("fiche") ?? "";
        const kind = ref.split(":")[0] ?? "";
        const facts = await dialog.evaluate((d) => {
          const r = d.getBoundingClientRect();
          return {
            title: d.querySelector("h2")?.textContent?.trim() ?? "",
            badge: d.querySelector(".fiche-tag")?.textContent?.trim() ?? "",
            close: Boolean(d.querySelector("button[aria-label^=Fermer]")),
            actions: d.querySelectorAll(".fiche-actions a, .fiche-actions button").length,
            linked: d.querySelectorAll(".fiche-links li").length,
            box: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
            overflow: d.scrollWidth - d.clientWidth,
          };
        });
        matrix.windows.push({ width, ref, kind, ...facts });
        expect.soft(facts.close, `${ref} : croix`).toBe(true);
        expect.soft(facts.actions, `${ref} : deux actions au plus`).toBeLessThanOrEqual(2);
        if (!seen.has(kind)) {
          seen.add(kind);
          if (folder) await page.screenshot({ path: `${folder}/recette-fenetre-${kind}-${width}.png` });
          await expectNoA11yViolations(page);
          // Lien direct, après actualisation : la même fiche se rouvre.
          await page.reload();
          await expect(page.getByRole("dialog")).toBeVisible();
        }
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(page).not.toHaveURL(/fiche=/);
      }
    }
    // ── Les fenêtres qu'Aujourd'hui n'ouvre pas d'elle-même ce jour-là : par lien direct ──
    // Un voyage se gère dans Vacances seulement : sa fiche s'ouvre sur /voyages ; Aujourd'hui renvoie vers Vacances.
    const direct = [
      `/?fiche=seance:${today}`,
      ...(trip ? [`/voyages?fiche=voyage:${trip}`] : []),
      ...(project ? [`/?fiche=projet:${project}`] : []),
    ];
    if (trip) {
      await page.goto(`/?fiche=voyage:${trip}`);
      const elsewhere = page.getByRole("dialog");
      await expect(elsewhere.getByRole("heading", { level: 2 })).toHaveText("Fiche gérée ailleurs");
      await expect(elsewhere.getByRole("link", { name: "Ouvrir Vacances" })).toHaveAttribute("href", "/voyages");
      await page.keyboard.press("Escape");
    }
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      for (const ref of direct) {
        await page.goto(ref);
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await expect(dialog.getByRole("heading", { level: 2 })).not.toHaveText(/Fiche indisponible|Chargement/);
        const kind = ref.split("fiche=")[1]!.split(":")[0]!;
        matrix.windows.push({
          width,
          ref: kind,
          kind,
          actions: await dialog.locator(".fiche-actions a, .fiche-actions button").count(),
          close: await dialog.getByRole("button", { name: "Fermer" }).count(),
        });
        if (folder) await page.screenshot({ path: `${folder}/recette-fenetre-${kind}-${width}.png` });
        await expectNoA11yViolations(page);
        await page.keyboard.press("Escape");
        await expect(page).not.toHaveURL(/fiche=/);
      }
    }
  } finally {
    for (const b of budgets) await reset.query(`UPDATE connectors SET enabled = $2 WHERE id = $1`, [b.id, b.enabled]);
  }
  await reset.end();
  if (folder) writeFileSync(`${folder}/recette.json`, JSON.stringify(matrix, null, 2));
  await context.close();
});
