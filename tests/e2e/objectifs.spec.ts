import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { archiveItem } from "../../src/lib/items/items";
import { createLifeGoal, removeLifeGoal } from "../../src/domains/halloffame/goals";
import { createBook, removeBook } from "../../src/domains/inventory/books";
import { listCareerGoals, removeCareerGoal } from "../../src/domains/objectives/career";
import { listFinanceGoals, removeFinanceGoal } from "../../src/domains/objectives/finance";
import { listLearning, removeLearning } from "../../src/domains/objectives/learning";
import { createProject } from "../../src/domains/tasks/projects";
import { createGoal, removeGoal } from "../../src/domains/sport/goals";
import { addDays, localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Objectifs (ADR 0074) : l'aperçu réunit un objectif de l'année et un objectif
 * de sport, la page Perso compte un livre noté « lu », et le Hall of Fame
 * reste entier derrière le dernier onglet. Titres fictifs, retirés à la fin.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const folder = process.env.SYLAS_E2E_CAPTURES;
const today = localDate();
const year = Number(today.slice(0, 4));
const created: { life?: string; sport?: string; book?: string; reading?: string; project?: string } = {};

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
  created.life = await createLifeGoal(pool, { title: "Lire douze livres (e2e)", year, metric: "books", target: 12 }, "owner");
  created.sport = await createGoal(
    pool,
    {
      kind: "volume",
      title: "Courir 300 km (e2e)",
      sport: "running",
      metric: "distance",
      target: 300,
      // Une année glissante commencée il y a quatre mois : sans séance, l'objectif est en retard tous les jours
      // de l'année. Du 1er janvier au 31 décembre, il ne l'était pas encore au début de janvier.
      startsOn: addDays(today, -120),
      endsOn: addDays(today, 245),
    },
    "owner",
  );
  created.book = (await createBook(pool, { title: "Roman fictif (e2e)", status: "read", finishedOn: today }, "owner")).id;
  created.project = (await createProject(pool, { title: "Atelier fictif (e2e)" }, "owner")).id;
  created.reading = (await createBook(pool, { title: "Récit en cours (e2e)", status: "reading" }, "owner")).id;
});

test.afterAll(async () => {
  if (created.life) await removeLifeGoal(pool, created.life, "owner").catch(() => undefined);
  if (created.sport) await removeGoal(pool, created.sport, "owner").catch(() => undefined);
  if (created.book) await removeBook(pool, created.book, "owner").catch(() => undefined);
  if (created.reading) await removeBook(pool, created.reading, "owner").catch(() => undefined);
  for (const g of await listLearning(pool).catch(() => []))
    if (g.title.includes("(e2e)")) await removeLearning(pool, g.id, "owner").catch(() => undefined);
  for (const g of await listCareerGoals(pool).catch(() => []))
    if (g.title.includes("(e2e)")) await removeCareerGoal(pool, g.id, "owner").catch(() => undefined);
  for (const g of await listFinanceGoals(pool).catch(() => []))
    if (g.title.includes("(e2e)")) await removeFinanceGoal(pool, g.id, "owner").catch(() => undefined);
  if (created.project) await archiveItem(pool, created.project, "owner").catch(() => undefined);
  await pool.query(`DELETE FROM objective_reviews`).catch(() => undefined);
  // La tâche créée depuis la fiche de l'apprentissage reste dans Tâches : on la range aussi.
  const tasks = await pool.query<{ id: string }>(`SELECT id FROM items WHERE kind = 'task' AND title = $1 AND archived_at IS NULL`, [
    "Réviser le vocabulaire (e2e)",
  ]);
  const actions = await pool.query<{ id: string }>(`SELECT id FROM items WHERE kind = 'task' AND title = $1 AND archived_at IS NULL`, [
    "Sortie longue (e2e)",
  ]);
  for (const t of actions.rows) await archiveItem(pool, t.id, "owner").catch(() => undefined);
  for (const t of tasks.rows) await archiveItem(pool, t.id, "owner").catch(() => undefined);
  await pool?.end();
  await page?.context().close();
});

test("aperçu : les objectifs de tous les modules, et les onglets, le Hall of Fame en dernier", async () => {
  await page.goto("/objectifs");
  await expect(page.getByRole("heading", { level: 1, name: "Objectifs" })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Objectifs" });
  await expect(tabs.getByRole("link")).toHaveText(["Aperçu", "Pilotage", "Perso", "Sport", "Carrière", "Finance", "Hall of Fame"]);
  await expect(tabs.getByRole("link", { name: "Aperçu" })).toHaveAttribute("aria-current", "page");

  const perso = page.locator("#perso");
  await expect(perso.getByRole("link", { name: "Lire douze livres (e2e)" })).toBeVisible();
  await expect(perso).toContainText(/1 sur 12 livres/);
  const sport = page.locator("#sport");
  await expect(sport.getByRole("link", { name: "Courir 300 km (e2e)" })).toHaveAttribute("href", `/sport/objectifs/${created.sport}`);
  await expect(page.locator("#resume")).toContainText("En cours");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/objectifs-apercu.png`, fullPage: true });
});

test("perso : le livre noté « lu » compte dans l'année, avec sa date", async () => {
  await page.getByRole("navigation", { name: "Objectifs" }).getByRole("link", { name: "Perso" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Objectifs perso" })).toBeVisible();
  const reading = page.locator("#lecture");
  await expect(reading).toContainText(/livres? lus? sur 12 visés/);
  await expect(reading.getByRole("link", { name: "Roman fictif (e2e)" })).toHaveAttribute("href", `/inventaire/livres/${created.book}`);
  await expect(page.locator("#annee").getByRole("link", { name: "Lire douze livres (e2e)" })).toBeVisible();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/objectifs-perso.png`, fullPage: true });
});

test("sport : en cours et passés ; puis le Hall of Fame garde ses pages", async () => {
  await page.getByRole("navigation", { name: "Objectifs" }).getByRole("link", { name: "Sport" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Objectifs de sport" })).toBeVisible();
  await expect(page.locator("#en-cours").getByRole("link", { name: "Courir 300 km (e2e)" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: /Passés/ })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByRole("navigation", { name: "Objectifs" }).getByRole("link", { name: "Hall of Fame" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Hall of Fame" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Objectifs" }).getByRole("link", { name: "Hall of Fame" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const hall = page.getByRole("navigation", { name: "Hall of Fame" });
  await expect(hall.getByRole("link")).toHaveText(["Trophées", "Billets", "Objectifs de l'année", "Bucket list", "Frise", "Récap"]);
  await hall.getByRole("link", { name: "Bucket list" }).click();
  await expect(page).toHaveURL(/\/hall-of-fame\/bucket-list$/);
  await expect(hall.getByRole("link", { name: "Bucket list" })).toHaveAttribute("aria-current", "page");
  // L'onglet d'Objectifs reste sur « Hall of Fame » dans ses sous-pages.
  await expect(page.getByRole("navigation", { name: "Objectifs" }).getByRole("link", { name: "Hall of Fame" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expectNoA11yViolations(page);
});

test("en cours de lecture : dans la Bibliothèque et dans Perso ; « Fini » compte le livre dans l'année", async () => {
  await page.goto("/inventaire/bibliotheque");
  const shelf = page.locator("#en-cours-de-lecture");
  await expect(shelf.getByRole("link", { name: "Récit en cours (e2e)" })).toHaveAttribute("href", `/inventaire/livres/${created.reading}`);
  await expect(shelf).toContainText("depuis le");
  await expectNoA11yViolations(page);

  await page.goto("/objectifs/perso");
  const current = page.locator("#en-cours-de-lecture");
  await expect(current.getByRole("link", { name: "Récit en cours (e2e)" })).toBeVisible();
  await expect(page.locator("#lecture").getByRole("link", { name: "Récit en cours (e2e)" })).toHaveCount(0);
  await current.getByRole("button", { name: /Fini.*Récit en cours \(e2e\)/ }).click();
  // Le livre quitte « en cours » et compte dans l'année, à la date du jour.
  await expect(page.locator("#lecture").getByRole("link", { name: "Récit en cours (e2e)" })).toBeVisible();
  await expect(current.getByRole("link", { name: "Récit en cours (e2e)" })).toHaveCount(0);
  await expect(page.locator("#annee")).toContainText(/2 sur 12 livres/);
  await expectNoA11yViolations(page);
});

test("apprendre : une envie, « Je commence », un plan, du temps noté, une tâche reliée, puis l'aperçu", async () => {
  await page.goto("/objectifs/perso");
  await page.getByRole("button", { name: "+ Ajouter à apprendre" }).click();
  const add = page.getByRole("form", { name: "Ajouter un apprentissage" });
  await add.getByLabel("Ce que je veux apprendre").fill("Langue fictive (e2e)");
  await add.getByLabel("Objectif : ce que je saurai ou saurai faire").fill("Tenir une conversation simple");
  await add.getByRole("button", { name: "Ajouter" }).click();
  // Une envie reste sur la page, dans la liste « À apprendre un jour ».
  const wishes = page.locator("#a-apprendre");
  await expect(wishes.getByRole("link", { name: "Langue fictive (e2e)" })).toBeVisible();
  await expectNoA11yViolations(page);
  await wishes.getByRole("button", { name: /Je commence.*Langue fictive \(e2e\)/ }).click();
  await expect(page.locator("#apprendre").getByRole("link", { name: "Langue fictive (e2e)" })).toBeVisible();
  await expect(wishes.getByRole("link", { name: "Langue fictive (e2e)" })).toHaveCount(0);

  await page.locator("#apprendre").getByRole("link", { name: "Langue fictive (e2e)" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Langue fictive (e2e)" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Objectifs" }).getByRole("link", { name: "Perso" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  // Durée visée.
  const sheet = page.getByRole("form", { name: "Modifier l'apprentissage" });
  await sheet.getByLabel("Durée visée (heures)").fill("10");
  await sheet.getByRole("button", { name: "Enregistrer" }).click();
  await expect(sheet.getByRole("status")).toHaveText("Enregistré.");

  // Plan : deux étapes, la première cochée.
  const plan = page.locator("#plan");
  const step = page.getByRole("form", { name: "Ajouter une étape" });
  await step.getByLabel("Nouvelle étape").fill("Alphabet et sons");
  await step.getByRole("button", { name: "Ajouter l'étape" }).click();
  await expect(plan.getByRole("checkbox", { name: /Alphabet et sons/ })).toBeVisible();
  await step.getByLabel("Nouvelle étape").fill("Cent mots");
  await step.getByRole("button", { name: "Ajouter l'étape" }).click();
  await expect(plan.getByRole("checkbox")).toHaveCount(2);
  await plan.getByRole("checkbox", { name: /Alphabet et sons/ }).check();
  await expect(plan).toContainText("fait le");

  // Temps noté à la main.
  const time = page.getByRole("form", { name: "Noter du temps" });
  await time.getByLabel("Minutes").fill("90");
  await time.getByLabel("Note").fill("Cours du soir");
  await time.getByRole("button", { name: "Noter le temps" }).click();
  await expect(page.locator("#temps")).toContainText("Cours du soir");
  await expect(page.locator("#avancement")).toContainText(/1 h 30 sur 10 h/);

  // Une tâche reliée, visible dans Tâches.
  const task = page.getByRole("form", { name: "Créer une tâche reliée" });
  await task.getByLabel("Nouvelle tâche reliée").fill("Réviser le vocabulaire (e2e)");
  await task.getByRole("button", { name: "Créer la tâche" }).click();
  await expect(page.locator("#taches").getByRole("link", { name: "Réviser le vocabulaire (e2e)" })).toBeVisible();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/objectifs-apprendre.png`, fullPage: true });

  // L'aperçu le montre avec les autres.
  await page.goto("/objectifs");
  const perso = page.locator("#perso");
  await expect(perso.getByRole("link", { name: "Langue fictive (e2e)" })).toBeVisible();
  await expect(perso).toContainText(/1 h 30 sur 10 h · 1 sur 2 étapes/);
});

test("carrière : « Mon emploi », puis un cadre par projet ; mesure tenue à la main, atteint, aperçu", async () => {
  await page.goto("/objectifs/carriere");
  await expect(page.getByRole("heading", { level: 1, name: "Objectifs de carrière" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Objectifs" }).getByRole("link", { name: "Carrière" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  // Le cadre « Mon emploi » existe toujours.
  const job = page.locator("#cadre-job");
  await expect(job.getByRole("heading", { level: 2, name: /Mon emploi/ })).toBeVisible();
  await job.getByRole("button", { name: "Ajouter un objectif : Mon emploi" }).click();
  const jobForm = page.getByRole("form", { name: "Nouvel objectif : Mon emploi" });
  await jobForm.getByLabel("Objectif").fill("Promotion fictive (e2e)");
  await jobForm.getByRole("button", { name: "Ajouter l'objectif" }).click();
  await expect(job.locator("strong", { hasText: "Promotion fictive (e2e)" })).toBeVisible();
  await expect(job).toContainText("Sans mesure");

  // Le premier objectif d'un projet ouvre son cadre.
  await page.getByRole("button", { name: "+ Un autre projet" }).click();
  const other = page.getByRole("form", { name: "Nouvel objectif pour un projet" });
  await other.getByLabel("Projet").selectOption({ label: "Atelier fictif (e2e)" });
  await other.getByLabel("Objectif").fill("Dix clients (e2e)");
  await other.getByLabel("Cible chiffrée (facultatif)").fill("10");
  await other.getByLabel("Unité").fill("clients");
  await other.getByRole("button", { name: "Ajouter l'objectif" }).click();
  const frame = page.locator(`#cadre-${created.project}`);
  await expect(frame.getByRole("heading", { level: 2, name: /Atelier fictif \(e2e\)/ })).toBeVisible();
  await expect(frame).toContainText("0 sur 10 clients");
  await expect(frame.getByRole("link", { name: "Projet" })).toHaveAttribute("href", `/taches/projets/${created.project}`);

  // La mesure se tient à la main.
  const value = page.getByRole("form", { name: "Avancement : Dix clients (e2e)" });
  await value.getByLabel(/Où j'en suis/).fill("4");
  await value.getByRole("button", { name: /Mettre à jour/ }).click();
  await expect(frame).toContainText("4 sur 10 clients · 40 %");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/objectifs-carriere.png`, fullPage: true });

  // L'aperçu les montre, avec le nom du cadre.
  await page.goto("/objectifs");
  const career = page.locator("#carriere");
  await expect(career.getByRole("link", { name: "Dix clients (e2e)" })).toBeVisible();
  await expect(career).toContainText("Atelier fictif (e2e)");
  await expect(career).toContainText("Mon emploi");

  // Atteint.
  await page.goto("/objectifs/carriere");
  await frame.getByRole("button", { name: /Atteint.*Dix clients/ }).click();
  await expect(frame).toContainText("atteint le");
  await expect(frame.getByRole("button", { name: /Rouvrir.*Dix clients/ })).toBeVisible();
});

test("finance : une épargne tenue à la main, un budget sans lecture, puis l'aperçu", async () => {
  await page.goto("/objectifs/finance");
  await expect(page.getByRole("heading", { level: 1, name: "Objectifs de finance" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Objectifs" }).getByRole("link", { name: "Finance" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expectNoA11yViolations(page);

  await page.getByRole("button", { name: "+ Nouvel objectif" }).click();
  const add = page.getByRole("form", { name: "Ajouter un objectif de finance" });
  await add.getByLabel("Sorte").selectOption({ label: "Épargne visée" });
  await add.getByLabel("Nom").fill("Coussin fictif (e2e)");
  await add.getByLabel("Montant visé (€)").fill("5000");
  await add.getByLabel(/Déjà mis de côté/).fill("1000");
  await add.getByRole("button", { name: "Ajouter l'objectif" }).click();
  const goal = page.locator("#en-cours li", { hasText: "Coussin fictif (e2e)" });
  await expect(goal).toContainText(/1\s000,00\s€ sur 5\s000,00\s€/);
  await expect(goal).toContainText("Montant tenu à la main");

  // Le montant se tient à la main : 2 000 € = un quart du chemin depuis 1 000 €.
  const manual = page.getByRole("form", { name: "Montant : Coussin fictif (e2e)" });
  await manual.getByLabel("Mis de côté (€)").fill("2000");
  await manual.getByRole("button", { name: /Mettre à jour/ }).click();
  await expect(goal).toContainText(/2\s000,00\s€ sur 5\s000,00\s€ · 25 %/);

  // Un budget : le plafond est facultatif, l'échéance disparaît ; sans mois lu, rien n'est inventé.
  await page.getByRole("button", { name: "+ Nouvel objectif" }).click();
  await add.getByLabel("Sorte").selectOption({ label: "Budget à tenir" });
  await expect(add.getByLabel("Échéance")).toHaveCount(0);
  await add.getByLabel("Nom").fill("Budget fictif (e2e)");
  await add.getByLabel(/Plafond du mois/).fill("800");
  await add.getByRole("button", { name: "Ajouter l'objectif" }).click();
  const budget = page.locator("#en-cours li", { hasText: "Budget fictif (e2e)" });
  await expect(budget).toBeVisible();
  await expect(budget.getByRole("button", { name: /Atteint/ })).toHaveCount(0);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/objectifs-finance.png`, fullPage: true });

  await page.goto("/objectifs");
  const finance = page.locator("#finance");
  await expect(finance.getByRole("link", { name: "Coussin fictif (e2e)" })).toBeVisible();
  await expect(finance).toContainText("Épargne visée");

  await page.goto("/objectifs/finance");
  await goal.getByRole("button", { name: /Atteint.*Coussin fictif/ }).click();
  await expect(page.locator("#passes")).toContainText("Coussin fictif (e2e)");
});

test("pilotage : l'objectif en retard d'abord, sa prochaine action devient une tâche, puis le bilan du mois", async () => {
  await page.goto("/objectifs/pilotage");
  await expect(page.getByRole("heading", { level: 1, name: "Pilotage" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Objectifs" }).getByRole("link", { name: "Pilotage" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  // L'objectif de sport sans séance est en retard.
  const late = page.locator("#groupe-watch");
  const run = late.locator(`[data-objective="${created.sport}"]`);
  await expect(run.getByRole("link", { name: "Courir 300 km (e2e)" })).toBeVisible();
  await expect(run).toContainText("Sport");

  const next = page.getByRole("form", { name: "Prochaine action : Courir 300 km (e2e)" });
  await next.getByLabel("Prochaine action").fill("Sortie longue (e2e)");
  await next.getByRole("button", { name: /Poser/ }).click();
  await expect(run.getByRole("link", { name: "Sortie longue (e2e)" })).toHaveAttribute("href", /\/taches\//);
  await expect(page.getByRole("form", { name: "Prochaine action : Courir 300 km (e2e)" })).toHaveCount(0);

  // Bilan du mois.
  const review = page.locator("#bilan").getByRole("form").first();
  await review.getByRole("textbox").fill("Bilan fictif (e2e) : reprendre la course.");
  await review.getByRole("button", { name: "Noter le bilan" }).click();
  await expect(review.getByRole("status")).toHaveText("Bilan noté.");
  await expect(page.locator("#bilans")).toContainText("Bilan fictif (e2e) : reprendre la course.");
  await expect(page.locator("#bilans")).toContainText(/en cours · \d+ en avance/);
  await expect(page.locator("#bilan")).toContainText("noté");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/objectifs-pilotage.png`, fullPage: true });
});
