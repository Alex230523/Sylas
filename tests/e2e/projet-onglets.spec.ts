import { expect, test, type Page } from "@playwright/test";
import { createPayout } from "../../src/domains/business/business";
import { markProjectSeen } from "../../src/domains/business/projects";
import { createNote } from "../../src/domains/notes/notes";
import type { DocNode, NoteDoc } from "../../src/domains/notes/doc";
import { createTask } from "../../src/domains/tasks/tasks";
import { createPool, type Pool } from "../../src/lib/db";
import { localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Projet ouvert : onglets, « Depuis ta dernière visite », feuille de route lue dans une note, versements par
 * mois. Données fictives dans Volte et Prêt, retirées à la fin.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const folder = process.env.SYLAS_E2E_CAPTURES;
const TAG = "(e2e-onglets)";
const created: string[] = [];
let payoutId = "";

const text = (t: string): DocNode => ({ type: "text", text: t });
const p = (t: string): DocNode => ({ type: "paragraph", content: [text(t)] });
const h = (t: string): DocNode => ({ type: "heading", attrs: { level: 2 }, content: [text(t)] });
const ul = (...items: string[]): DocNode => ({ type: "bulletList", content: items.map((t) => ({ type: "listItem", content: [p(t)] })) });

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1440, height: 1000 },
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  // Une visite il y a deux jours, puis une tâche ajoutée depuis.
  await markProjectSeen(pool, "volte", "owner", new Date(Date.now() - 2 * 86_400_000));
  await pool.query(`UPDATE project_settings SET seen_at = now() - interval '2 days' WHERE context_id = 'volte'`);
  created.push((await createTask(pool, { title: `Relancer le fournisseur ${TAG}`, contextId: "volte" }, "owner")).id);
  const roadmap: NoteDoc = {
    type: "doc",
    content: [
      p("Mise à jour chaque mois."),
      h("Livré"),
      ul(`Feuilles de match ${TAG}`),
      h("En cours"),
      ul(`Statistiques par joueur ${TAG}`),
      h("Idées"),
      ul(`Application des coachs ${TAG}`),
    ],
  };
  created.push(await createNote(pool, { title: "Feuille de route", body: roadmap, contextId: "volte" }, "owner"));
  payoutId = await createPayout(
    pool,
    { contextId: "pret", kind: "dividend", paidOn: localDate(), grossEur: 321, withholdingRate: null, note: `Versement ${TAG}` },
    "owner",
  );
});

test.afterAll(async () => {
  await pool?.query("DELETE FROM items WHERE id = ANY($1::uuid[])", [created]).catch(() => {});
  if (payoutId) await pool?.query("DELETE FROM income_payouts WHERE id = $1", [payoutId]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const region = (name: string | RegExp) => page.getByRole("region", { name });

test("vue d'ensemble : depuis la dernière visite et la feuille de route, sans santé technique inventée", async () => {
  await page.goto("/projets/volte");
  const tabs = page.getByRole("group", { name: "Parties de Volte" });
  await expect(tabs.getByRole("button", { name: "Vue d'ensemble" })).toHaveAttribute("aria-pressed", "true");
  await expect(region("Depuis ta dernière visite").getByRole("listitem")).toContainText(["1 tâche ajoutée"]);
  // Les états se lisent en mots, dans l'ordre : en cours, livré, idée.
  const roadmap = region("Feuille de route").first();
  await expect(roadmap.getByRole("listitem")).toHaveText([
    `Statistiques par joueur ${TAG}En cours`,
    `Feuilles de match ${TAG}Livré`,
    `Application des coachs ${TAG}Idée`,
  ]);
  await expect(roadmap.getByRole("link", { name: "Modifier la note" })).toHaveAttribute("href", /^\/notes\/[0-9a-f-]{36}$/);
  // Volte n'a ni application ni dépôt : aucun bloc technique, plutôt qu'un bloc vide ou deviné.
  await expect(region("Santé technique")).toHaveCount(0);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/projet-onglets-ensemble-1440.png`, fullPage: true });
});

test("les onglets ne montrent que leur sujet, sans recharger la page", async () => {
  await page.goto("/projets/volte");
  const tabs = page.getByRole("group", { name: "Parties de Volte" });
  const todo = region("À faire, rappels et renouvellements");
  await expect(todo).toBeVisible();
  const url = page.url();

  await tabs.getByRole("button", { name: /^Tâches/ }).click();
  await expect(todo.getByRole("row").filter({ hasText: `Relancer le fournisseur ${TAG}` })).toBeVisible();
  await expect(region("Indicateurs")).toBeHidden();
  await expect(region("Depuis ta dernière visite")).toBeHidden();

  await tabs.getByRole("button", { name: /^Notes/ }).click();
  await expect(todo).toBeHidden();
  const notes = page.locator("section[aria-labelledby='pw-notes-tab']");
  await expect(notes.getByRole("link", { name: "Feuille de route" })).toBeVisible();
  await expect(page.locator("section[aria-labelledby='pw-roadmap-notes']").getByRole("listitem")).toHaveCount(3);

  // V7 15B : l'onglet Communication réunit les mails, les discussions et les groupes.
  await tabs.getByRole("button", { name: /^Communication/ }).click();
  await expect(region(/^Mails rangés dans ce projet/)).toBeVisible();
  await expect(notes).toBeHidden();
  await expect(region(/^Mails rangés dans ce projet/).getByRole("link", { name: "Tous les mails de Volte" })).toHaveAttribute(
    "href",
    "/mails?vue=tout&casquette=volte",
  );

  await tabs.getByRole("button", { name: /^Documents/ }).click();
  await expect(region(/^Documents rangés dans ce projet/)).toBeVisible();
  await expect(region(/^Mails rangés dans ce projet/)).toBeHidden();
  // Un onglet vide de sens n'existe pas : Volte n'a ni défraiements, ni financements, ni versements.
  await expect(tabs.getByRole("button", { name: "Finances" })).toHaveCount(0);
  expect(page.url()).toBe(url);
  await expectNoA11yViolations(page);

  await tabs.getByRole("button", { name: "Vue d'ensemble" }).click();
  await expect(todo).toBeVisible();
  await expect(region("Indicateurs")).toBeVisible();
});

test("Finances : les versements notés, mois par mois ; les onglets tiennent sur téléphone", async () => {
  await page.goto("/projets/pret");
  const tabs = page.getByRole("group", { name: "Parties de Prêt" });
  await tabs.getByRole("button", { name: "Finances" }).click();
  const months = region("Versements, mois par mois");
  await expect(months).toBeVisible();
  await expect(months.getByRole("img")).toHaveAccessibleName(/321\s€/);
  await expect(region("À faire, rappels et renouvellements")).toBeHidden();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/projet-onglets-finances-1440.png`, fullPage: true });

  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/projets/pret");
  expect((await tabs.getByRole("button", { name: "Finances" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/projet-onglets-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
});
