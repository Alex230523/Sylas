import { expect, request as apiRequest, test, type Page } from "@playwright/test";
import { runAction } from "../../src/actions/run";
import { createLocalEvent } from "../../src/domains/calendar/events";
import { syncCalendarList } from "../../src/domains/calendar/calendars";
import { createTask } from "../../src/domains/tasks/tasks";
import { createProject } from "../../src/domains/tasks/projects";
import { upsertParcelFromMail } from "../../src/domains/mail/parcels";
import { setModuleEnabled } from "../../src/lib/modules/settings";
import { createTrip } from "../../src/domains/travel/trips";
import { addBucketItem, setBucketDone } from "../../src/domains/halloffame/bucket";
import { createPerson } from "../../src/domains/crm/people";
import { createTicket } from "../../src/domains/halloffame/tickets";
import { createTreatment } from "../../src/domains/health/treatments";
import { createAppointment } from "../../src/domains/health/records";
import { createItem } from "../../src/lib/items/items";
import { linkItems } from "../../src/lib/items/links";
import { getAiSettings, setApiKey } from "../../src/ai/settings";
import { createPool, withTransaction, type Pool } from "../../src/lib/db";
import { addDays, localDate, localTime, startOfWeek } from "../../src/lib/time";
import { createHabit, setHabitMeasure } from "../../src/domains/journal/habits";
import { notify } from "../../src/lib/notifications/notifications";
import { saveDailyMetrics } from "../../src/domains/health/metrics";
import { getHealthProfile, saveHealthProfile } from "../../src/domains/health/dossier";
import { addMonths } from "../../src/domains/finances/format";
import { seasonOf } from "../../src/domains/business/club";
import { paramsOf } from "../../src/domains/business/tax-notes";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";
import { closeWindow, openAdd, openOnly } from "./fenetres";

/**
 * Parcours du lot 14B (page Aujourd'hui) : deux rendez-vous Tigerstorm qui se
 * chevauchent et une tâche Prêt à heure fixe. Le fil ouvre une fenêtre de
 * détail ; la semaine écrit le conflit ; le filtre par casquette ne garde que
 * Prêt ; la carte du projet Prêt a sa bulle rouge ; le mode concentration
 * coche la tâche. Tout est archivé à la fin.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let taskId = "";
const today = localDate();

/**
 * Plan unique 15 : un rendez-vous enregistré par-dessus un autre propose d'abord trois choix. Les tests des
 * étapes 13 et 14 ne visent pas ce cas, mais l'agenda de test peut déjà être occupé à cette heure-là.
 */
async function keepIfOverlap(scope: import("@playwright/test").Locator) {
  const prompt = scope.getByRole("group", { name: "Chevauchement" });
  // Le choix arrive après la lecture de l'agenda : on l'attend un peu, sans échouer s'il ne vient pas.
  const shown = await prompt
    .waitFor({ state: "visible", timeout: 3000 })
    .then(() => true)
    .catch(() => false);
  if (shown) await prompt.getByRole("button", { name: "Garder les deux cette fois" }).click();
}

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
  // Le calendrier de test n'a pas de contexte : la casquette se pose sur l'élément, comme depuis sa fiche.
  for (const [title, start] of [
    ["Match amical (e2e-14b)", "22:00"],
    ["Appel sponsor (e2e-14b)", "22:30"],
  ] as const) {
    const event = await createLocalEvent(pool, { title, startDate: today, startTime: start, endTime: "23:00" }, "owner");
    await pool.query(`UPDATE items SET context_id = 'tigerstorm' WHERE id = $1`, [event.id]);
  }
  taskId = (
    await createTask(
      pool,
      { title: "Relire la convention (e2e-14b)", contextId: "pret", dueOn: today, dueTime: "21:00", estimateMinutes: 25 },
      "owner",
    )
  ).id;
});

test.afterAll(async () => {
  await pool?.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-14b)' AND archived_at IS NULL`);
  await pool?.query(`DELETE FROM project_funding WHERE name LIKE '%(e2e-14b)'`);
  await pool?.query(`DELETE FROM allowances WHERE note LIKE '%(e2e-14b)'`);
  await pool?.query(`DELETE FROM income_payouts WHERE note LIKE '%(e2e-14b)'`);
  await pool?.end();
  await page?.context().close();
});

test("le fil ouvre une fenêtre de détail, rendue au clavier", async () => {
  await page.goto("/?moment=journee");
  const feed = page.getByRole("region", { name: /Le fil de la journée/ });
  const match = feed.getByRole("button", { name: /Match amical \(e2e-14b\)/ });
  await match.click();
  const dialog = page.getByRole("dialog", { name: "Match amical (e2e-14b)" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Tigerstorm")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Ouvrir le rendez-vous" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(match).toBeFocused();
});

test("les 7 prochains jours écrivent le conflit en toutes lettres", async () => {
  const week = page.getByRole("region", { name: /^Les 7 prochains jours/ });
  // Encadrés, et « · conflit » écrit à côté de l'heure (plan unique 16) : l'étiquette du jour peut se replier en « + N ».
  for (const title of ["Match amical (e2e-14b)", "Appel sponsor (e2e-14b)"])
    await expect(week.locator("li[data-conflict]").filter({ hasText: title })).toContainText("· conflit");
  // Finitions du cockpit : la proposition de SYLAS et la légende des casquettes.
  // Le conflit de 22 h 30 est encore à venir tant qu'il n'est pas 22 h 30 à Bruxelles.
  if (localTime(new Date()) < "22:30") {
    await expect(week.getByText(/SYLAS propose : .* se chevauchent/)).toBeVisible();
    await expect(week.getByRole("group", { name: "Proposition de SYLAS" }).getByRole("link", { name: "Ouvrir l'agenda" })).toBeVisible();
  }
  await expect(week.getByRole("list", { name: "Couleurs des casquettes" })).toContainText("Tigerstorm");
});

test("le bandeau, les finances du mois et le sport suivent la maquette", async () => {
  // Plan unique 08 : le mode concentration est un bouton blanc à côté du ruban, plus dedans.
  await expect(page.getByRole("link", { name: "Mode concentration" }).first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Prochaine chose" }).getByRole("link", { name: "Mode concentration" })).toHaveCount(0);
  const finances = page.getByRole("region", { name: /^Finances ·/ });
  await expect(finances.getByText("Sorties du mois")).toBeVisible();
  // À traiter (maquette Givre) : ce qu'on attend de toi (mails), puis ce que tu attends (relances), avec leur geste.
  await createTask(pool, { title: "Recevoir le devis (e2e-14b)", status: "waiting", waitingFor: "le menuisier" }, "owner");
  await page.reload();
  const waiting = page.getByRole("region", { name: /^À traiter/ });
  await expect(waiting.getByRole("list", { name: "Mails" })).toBeVisible();
  await expect(waiting.getByRole("link", { name: /^Répondre :/ }).first()).toBeVisible();
  await expect(waiting.getByRole("list", { name: "Relances", exact: true })).toBeVisible();
  await expect(waiting.getByRole("button", { name: /^Relancer :/ }).first()).toBeVisible();
  await expect(finances.getByRole("heading", { name: "Dépenses par catégorie" })).toBeVisible();
  const sport = page.getByRole("region", { name: /^Santé et sport/ });
  // Plan unique 12 : « Santé générale » s'ouvre d'abord ; les séances sont à un clic.
  await sport.getByRole("group", { name: "Vue" }).getByRole("button", { name: "Séances" }).click();
  // La légende du graphe (son tableau pour lecteur d'écran porte la même phrase).
  await expect(sport.locator("figcaption")).toHaveText(/^Séances par semaine, les huit dernières semaines/);
  // Les vues de la maquette : course par mois, puis la forme du jour, sans aucun chiffre de santé.
  await sport.getByRole("group", { name: "Vue" }).getByRole("button", { name: "Course" }).click();
  await sport.getByRole("group", { name: "Période" }).getByRole("button", { name: "Mois" }).click();
  await expect(sport.locator("figcaption")).toHaveText(/^Kilomètres courus par mois, les douze derniers mois/);
  await sport.getByRole("group", { name: "Vue" }).getByRole("button", { name: "Forme" }).click();
  await expect(sport.getByText(/sans aucun chiffre ici/)).toBeVisible();
  await expect(sport.getByRole("group", { name: "Période" })).toBeHidden();
  // Aujourd'hui se repère à son étiquette dans la semaine, pas à une couleur seule.
  await expect(page.getByRole("region", { name: /^Les 7 prochains jours/ }).getByText("Aujourd'hui", { exact: true })).toBeVisible();
  // Le bloc du matin dit bonjour, même affiché le soir.
  await page.goto("/?moment=matin");
  await expect(page.locator("#briefing .hero-line")).toContainText("Bonjour");
  await expectNoA11yViolations(page);
  await page.goto("/?moment=journee");
});

test("le filtre par casquette ne garde que Prêt, et la carte Prêt a sa bulle rouge", async () => {
  const feed = page.getByRole("region", { name: /Le fil de la journée/ });
  const hats = page.getByRole("group", { name: "Casquette" });
  await hats.getByRole("button", { name: "Prêt" }).click();
  await expect(hats.getByRole("button", { name: "Prêt" })).toHaveAttribute("aria-pressed", "true");
  await expect(feed.getByRole("button", { name: /Match amical \(e2e-14b\)/ })).toBeHidden();
  // La ligne elle-même (après 21 h, son bouton « Fait » porte aussi le titre dans son nom).
  await expect(feed.locator(".feed-row", { hasText: "Relire la convention (e2e-14b)" })).toBeVisible();
  const projects = page.getByRole("region", { name: /^Projets/ });
  // Le Homestead n'est pas un projet suivi en chiffres : ses rappels vivent dans « À savoir ».
  await expect(projects.getByRole("listitem").filter({ hasText: "Homestead" })).toHaveCount(0);
  await expect(projects.getByRole("listitem").filter({ hasText: "Tigerstorm" })).toBeHidden();
  await expect(projects.getByRole("listitem").filter({ hasText: "Prêt" })).toContainText("pour aujourd'hui ou en retard");
  await hats.getByRole("button", { name: "Tout" }).click();
  await expect(feed.getByRole("button", { name: /Match amical \(e2e-14b\)/ })).toBeVisible();
});

test("le mode concentration coche la tâche", async () => {
  // La ligne, pas son bouton « Fait » (présent après 21 h, qui porte aussi le titre).
  await page
    .getByRole("region", { name: /Le fil de la journée/ })
    .locator(".feed-row", { hasText: "Relire la convention (e2e-14b)" })
    .click();
  // Plan unique 22 : la concentration est dans « Lié dans SYLAS », les actions étant « Marquer faite » et « Reporter à demain ».
  await page
    .getByRole("dialog")
    .getByRole("link", { name: /Travailler dessus/ })
    .click();
  await expect(page).toHaveURL(new RegExp(`/concentration\\?tache=${taskId}$`));
  await expect(page.getByRole("heading", { name: "Relire la convention (e2e-14b)", level: 1 })).toBeVisible();
  // 25 minutes prévues : le minuteur part de 25:00.
  await expect(page.getByText("25:00")).toBeVisible();
  await page.getByRole("button", { name: "Commencer", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "Terminé" }).click();
  await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
  await expect
    .poll(async () => (await pool.query<{ status: string }>(`SELECT status FROM tasks WHERE item_id = $1`, [taskId])).rows[0]?.status)
    .toBe("done");
});

test("la carte Tigerstorm s'ouvre en fenêtre : un sponsor et une journée défrayée", async () => {
  // Depuis la page Projets, un clic n'importe où sur l'en-tête de la carte (initiale, nom, sous-titre) ouvre
  // la fenêtre ; depuis le plan 29, le reste de la carte (chiffres, période, actions) n'est plus couvert.
  await page.goto("/hub");
  const hubCard = page
    .getByRole("region", { name: /^Projets/ })
    .getByRole("listitem")
    .filter({ hasText: "Tigerstorm" });
  const box = (await hubCard.locator(".pc-head").boundingBox())!;
  await page.mouse.click(box.x + box.width - 12, box.y + box.height - 6);
  await expect(page.getByRole("dialog", { name: "Tigerstorm" })).toBeVisible();
  await expect(page).toHaveURL(/\/projets\/tigerstorm$/);

  await page.goto("/");
  const card = page
    .getByRole("region", { name: /^Projets/ })
    .getByRole("listitem")
    .filter({ hasText: "Tigerstorm" });
  await card.scrollIntoViewIfNeeded();
  const cardBox = (await card.locator(".pc-head").boundingBox())!;
  await page.mouse.click(cardBox.x + cardBox.width - 12, cardBox.y + cardBox.height - 6);
  const dialog = page.getByRole("dialog", { name: "Tigerstorm" });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/projets\/tigerstorm$/);
  // La journée Prêt et les rendez-vous du parcours ne sont pas d'ici.
  await expect(dialog.getByText("Défraiement de coach (volontaire)").first()).toBeVisible();

  await dialog.getByText("Ajouter un sponsor").click();
  const sponsor = dialog.getByRole("form", { name: "Ajouter un sponsor" });
  await sponsor.getByLabel("Sponsor", { exact: true }).fill("Brasserie fictive (e2e-14b)");
  await sponsor.getByLabel("Montant (€)").fill("2500");
  await sponsor.getByLabel("Versement (« mars et septembre »)").fill("en janvier");
  await sponsor.getByLabel("Conditions (facultatif)").fill("Logo sur les maillots");
  await sponsor.getByRole("button", { name: "Ajouter le sponsor" }).click();
  const row = dialog.getByRole("listitem").filter({ hasText: "Brasserie fictive (e2e-14b)" });
  await expect(row).toBeVisible();
  await row.locator("summary").click();
  await expect(row.getByText("Logo sur les maillots")).toBeVisible();

  await dialog.getByText("Noter une journée défrayée").click();
  await dialog.getByLabel("Note (facultatif)").fill("Entraînement (e2e-14b)");
  // Le montant est écrit ici : il n'est pré-rempli que si le plafond de l'année est saisi, et celui de la migration
  // est de 2026. Dès le 1er janvier 2027, le champ restait vide et la journée ne partait pas.
  const dayForm = dialog.locator("form").filter({ has: page.getByRole("button", { name: "Noter la journée" }) });
  await dayForm.getByLabel("Montant (€)").fill("30");
  await dialog.getByRole("button", { name: "Noter la journée" }).click();
  // La liste des journées est repliée : elle s'allonge chaque semaine.
  await dialog.getByText(/Dernières journées notées/).click();
  await expect(dialog.getByText(/Entraînement \(e2e-14b\)/)).toBeVisible();
  await expectNoA11yViolations(page);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
});

test("plan 01 : Couple, Famille, Amis, Foyer et Vacances restent des catégories, jamais des cartes projet", async () => {
  // Chaque catégorie a un rendez-vous et une tâche du jour : avant le correctif, elles avaient leur carte et leur bulle.
  for (const id of ["couple", "famille", "amis", "foyer", "vacances"]) {
    const event = await createLocalEvent(pool, { title: `Moment ${id} (e2e-14b)`, startDate: today, startTime: "21:00" }, "owner");
    await pool.query(`UPDATE items SET context_id = $2 WHERE id = $1`, [event.id, id]);
    await createTask(pool, { title: `À faire ${id} (e2e-14b)`, contextId: id, dueOn: today }, "owner");
  }
  const LABELS = ["Couple", "Famille", "Amis", "Foyer", "Vacances"];
  for (const path of ["/", "/hub"]) {
    await page.goto(path);
    const projects = page.getByRole("region", { name: /^Projets/ });
    await expect(projects.getByRole("heading", { name: "Tigerstorm", exact: true })).toBeVisible();
    for (const label of LABELS) await expect(projects.getByRole("heading", { name: label, exact: true })).toHaveCount(0);
  }
  // Le compteur de /hub est celui des cartes affichées.
  const cards = await page
    .getByRole("region", { name: /^Projets/ })
    .getByRole("listitem")
    .count();
  await expect(page.getByRole("heading", { name: `Projets ${cards}`, exact: true })).toBeVisible();
  // Les catégories restent dans l'agenda, avec leurs événements.
  await page.goto("/agenda");
  await expect(page.getByText("Moment couple (e2e-14b)").first()).toBeVisible();
  // Un ancien lien direct mène à l'espace de la catégorie.
  for (const [id, target] of [
    ["vacances", /\/voyages$/],
    ["foyer", /\/maison$/],
    ["couple", /\/contacts\?etiquette=partenaire$/],
    ["famille", /\/contacts\?etiquette=famille$/],
    ["amis", /\/contacts\?etiquette=ami$/],
  ] as const) {
    await page.goto(`/projets/${id}`);
    await expect(page).toHaveURL(target);
  }
});

test("ouverte directement, la fenêtre Prêt est une page : un versement et ses repères", async () => {
  await page.goto("/projets/pret?periode=1a");
  await expect(page.getByRole("heading", { name: "Prêt", level: 1 })).toBeVisible();
  // Sans application branchée, pas de choix de période (plan unique 30) : `?periode=` se vérifie sur Parasport Manager (« plan 30 »).
  await expect(page.getByRole("group", { name: "Évolution sur" })).toHaveCount(0);
  await page.getByText("Noter un versement").click();
  const form = page.getByRole("form", { name: "Noter un versement" });
  await form.getByLabel("Montant brut (€)").fill("1000");
  // Plan unique 34 : aucun taux proposé tant que le repère n'est pas validé ; on saisit celui du relevé.
  await expect(form.getByLabel("Précompte retenu (%)")).toHaveValue("");
  await form.getByLabel("Précompte retenu (%)").fill("15");
  await form.getByRole("button", { name: "Noter le versement" }).click();
  const mine = page.getByRole("region", { name: /Ce que Prêt me rapporte/ });
  await expect(mine.getByText(/150,00\s€/).first()).toBeVisible();
  await expect(mine.getByText("Repères à voir avec ton comptable")).toBeVisible();
  await expectNoA11yViolations(page);
  // Le versement est noté sans note : on le retrouve par son montant pour le nettoyage.
  await pool.query(`UPDATE income_payouts SET note = 'Versement (e2e-14b)' WHERE gross_eur = 1000 AND note IS NULL`);
});

test("l'historique des habitudes s'ouvre en fenêtre et change de période", async () => {
  await page.goto("/");
  await page
    .getByRole("region", { name: /Habitudes du jour/ })
    .getByRole("link", { name: "Historique" })
    .click();
  // Plan unique 23 : le titre dit la période (« Habitudes · les 14 derniers jours »).
  const dialog = page.getByRole("dialog", { name: /^Habitudes · / });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/journal\/historique$/);
  await expect(dialog.getByRole("table", { name: /14 jours/ })).toBeVisible();
  // Changer de période ne recharge rien : la fenêtre reste ouverte.
  await dialog.getByRole("button", { name: "Année" }).click();
  await expect(dialog.getByRole("table", { name: /année/ })).toBeVisible();
  await expect(dialog.getByRole("table", { name: /14 jours/ })).toBeHidden();
  // Sous la grille, une carte par habitude, comme dans la maquette.
  await expect(dialog.getByRole("list", { name: "Habitudes en graphes, année" })).toBeVisible();
  await expect(dialog.getByRole("list", { name: "Habitudes en graphes, année" }).getByRole("listitem").first()).toContainText(
    /% tenue|en moyenne|Rien de mesuré|Masqué|—/,
  );
  await expectNoA11yViolations(page);
});

test("sur téléphone, la barre d'onglets du bas : Aujourd'hui, Agenda, capture, À traiter, Tout", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/agenda");
  const bar = page.getByRole("navigation", { name: "Raccourcis du téléphone" });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("link", { name: "Agenda" })).toHaveAttribute("aria-current", "page");
  await expect(bar.getByRole("link", { name: "Capturer une tâche ou une idée" })).toHaveAttribute("href", "/#capture");
  await bar.getByRole("button", { name: "Tout" }).click();
  await expect(page.getByRole("navigation", { name: "Navigation principale" })).toBeVisible();
  await expectNoA11yViolations(page);
  await bar.getByRole("link", { name: "Aujourd'hui" }).click();
  await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(bar).toBeHidden();
});

test("plan 02 : le menu sans « Domaines », sans Organisation ni Projets en double ; les anciennes adresses répondent", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "Navigation principale" });
  // Le menu déplié (232 px), par défaut depuis le style Givre (ADR 0057) : plusieurs sections ouvertes à la fois,
  // celle de la page ouverte d'office. Le menu compact est vérifié par v7-apparence.spec.ts.
  await expect(page.getByRole("button", { name: "Replier le menu" })).toBeVisible();
  await expect(menu.getByText("Domaines", { exact: true })).toHaveCount(0);
  await expect(menu.getByRole("button", { name: /^Organisation/ })).toHaveCount(0);
  await expect(menu.getByRole("link", { name: "Déposer", exact: true })).toHaveCount(0);
  // Une seule entrée Projets, vers /hub, même sections dépliées.
  for (const section of ["Santé et forme", "Argent et papiers", "Maison", "Souvenirs et loisirs", "SYLAS"]) {
    const button = menu.getByRole("button", { name: new RegExp(`^${section}`) });
    if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
  }
  await expect(menu.getByRole("link", { name: "Projets", exact: true })).toHaveCount(1);
  await expect(menu.getByRole("link", { name: "Projets", exact: true })).toHaveAttribute("href", "/hub");
  // Mails, Messages puis Contacts (décision d'Alex du 19/12 ; le nom d'un lien porte aussi son compteur éventuel).
  const names = (await menu.getByRole("link").allInnerTexts()).map((n) => n.split("\n")[0]!.trim());
  expect(names.indexOf("Messages")).toBe(names.indexOf("Mails") + 1);
  expect(names.indexOf("Contacts")).toBe(names.indexOf("Messages") + 1);
  await expect(menu.getByRole("link", { name: "Courses", exact: true })).toBeVisible();
  await expectNoA11yViolations(page);

  // Au clavier : une section se déplie avec Entrée et se replie avec Échap.
  const maison = menu.getByRole("button", { name: /^Maison/ });
  await maison.click();
  await expect(maison).toHaveAttribute("aria-expanded", "false");
  await maison.focus();
  await page.keyboard.press("Enter");
  await expect(maison).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(maison).toHaveAttribute("aria-expanded", "false");

  // Les anciennes adresses : le dépôt vit sous Documents, Courses dans la Maison, les séjours sous « Vacances ».
  await page.goto("/deposer");
  await expect(page.getByRole("heading", { name: "Déposer", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Documents" }).getByRole("link", { name: "Déposer" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.goto("/courses");
  await expect(menu.getByRole("button", { name: /^Maison \(section de la page\)/ })).toHaveAttribute("aria-expanded", "true");
  await expect(menu.getByRole("link", { name: "Courses", exact: true })).toHaveAttribute("aria-current", "true");
  await page.goto("/voyages");
  await expect(page.getByRole("navigation", { name: "Voyages" }).getByRole("link", { name: "Vacances" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.goto("/taches/projets");
  await expect(page.getByRole("navigation", { name: "Tâches" }).getByRole("link", { name: "Projets" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.goto("/projets/tigerstorm");
  await expect(menu.getByRole("link", { name: "Projets", exact: true })).toHaveAttribute("aria-current", "page");
  // La recherche garde l'accès au dépôt. La page projet porte aussi le menu
  // « Statut du projet » (plan 28) : la recherche se vise par son nom.
  // Le raccourci n'existe qu'une fois la page hydratée : on le retente jusqu'à voir la recherche (avant le style
  // Givre, le clic sur « Déplier le menu » en tête de ce parcours faisait attendre l'hydratation).
  const search = page.getByRole("combobox", { name: /Rechercher dans SYLAS/ });
  await expect(async () => {
    await page.keyboard.press("Control+k");
    await expect(search).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await search.fill("Déposer");
  await expect(page.getByRole("option", { name: /Déposer un texte ou un document/ })).toBeVisible();
  await page.keyboard.press("Escape");

  // Zoom à 200 % (fenêtre de 1440 px vue comme 720) puis téléphone : rien ne déborde sur le côté, le menu reste complet.
  for (const width of [720, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    // Sous 1024 px, le menu se range derrière son bouton « Menu ».
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await expect(menu.getByRole("link", { name: "Contacts", exact: true })).toBeVisible();
    await expect(menu.getByText("Domaines", { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  // La suite de ce fichier a été écrite avec le menu compact : on le replie ici, et il le reste.
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/reglages/apparence") && r.ok()),
    page.getByRole("button", { name: "Replier le menu" }).click(),
  ]);
});

test("plan 03 : casquette et habitude depuis la fiche, rendez-vous depuis un contact, Vacances en lecture, le foyer dans Maison", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  // Un rendez-vous du jour : sa casquette se choisit à la main, son habitude se relie et se coche d'ici.
  const event = await createLocalEvent(
    pool,
    { title: "Séance d'essai (e2e-14b)", startDate: today, startTime: "23:00", endTime: "23:30" },
    "owner",
  );
  await page.goto(`/agenda/evenements/${event.id}`);
  const tidy = page.getByRole("region", { name: "Casquette et personnes" });
  await tidy.getByLabel("Casquette").selectOption({ label: "Famille" });
  await tidy.getByRole("button", { name: "Enregistrer la casquette" }).click();
  await expect(tidy.getByText("Casquette enregistrée.").first()).toBeVisible();
  await expect
    .poll(
      async () => (await pool.query<{ context_id: string }>(`SELECT context_id FROM items WHERE id = $1`, [event.id])).rows[0]?.context_id,
    )
    .toBe("famille");
  const habit = page.getByRole("region", { name: "Habitude", exact: true });
  await habit.getByLabel("Habitude reliée").selectOption({ label: "Salle" });
  await habit.getByRole("button", { name: "Enregistrer l'habitude" }).click();
  await expect(habit.getByRole("button", { name: /Cocher « Salle » aujourd'hui|Décocher « Salle » aujourd'hui/ })).toBeVisible();
  await expectNoA11yViolations(page);

  // Depuis un contact : ses rendez-vous, et un nouveau relié à lui seul (aucune invitation envoyée).
  const person = await createPerson(
    pool,
    { givenName: "Lucie", familyName: "Exemple (e2e-14b)", tags: ["famille"], inICloud: false },
    "owner",
  );
  await page.goto(`/contacts/${person.id}`);
  const meetings = page.getByRole("region", { name: /^Rendez-vous/ });
  await openAdd(page, "Un rendez-vous");
  const form = page.getByRole("form", { name: "Nouveau rendez-vous avec Lucie" });
  await expect(form.getByLabel("Casquette")).toHaveValue("famille");
  await form.getByLabel("Titre").fill("Goûter avec Lucie (e2e-14b)");
  await form.getByLabel("Date").fill(addDays(today, 1));
  await form.getByRole("button", { name: "Créer le rendez-vous" }).click();
  await expect(meetings.getByRole("link", { name: "Goûter avec Lucie (e2e-14b)" })).toBeVisible();
  // « Proposer un rendez-vous » (À reprendre, contacts d'un voyage) vise la fenêtre par son ancre.
  await page.goto(`/contacts/${person.id}?onglet=agenda#ajouter-rendez-vous`);
  await expect(page.getByRole("dialog", { name: "Nouveau rendez-vous" })).toBeVisible();
  await closeWindow(page);
  await expectNoA11yViolations(page);

  // Vacances : un rendez-vous de vacances se lit sur Aujourd'hui et mène à Vacances, sans rien d'autre à gérer ici.
  // Journée entière : elle passe en tête de sa colonne dans la semaine, qui ne montre que six rendez-vous par jour.
  const holiday = await createLocalEvent(pool, { title: "Départ en congé (e2e-14b)", startDate: today, allDay: true }, "owner");
  await pool.query(`UPDATE items SET context_id = 'vacances' WHERE id = $1`, [holiday.id]);
  await page.goto("/?moment=soir");
  await page
    .getByRole("region", { name: /Le fil de la journée/ })
    .getByRole("button", { name: /Départ en congé \(e2e-14b\)/ })
    .click();
  const dialog = page.getByRole("dialog", { name: "Départ en congé (e2e-14b)" });
  await expect(dialog.getByRole("link", { name: "Ouvrir dans Vacances" })).toHaveAttribute("href", /^\/voyages/);
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("region", { name: /Les 7 prochains jours/ }).getByRole("link", { name: /Ouvrir dans Vacances : Départ en congé/ }),
  ).toBeVisible();

  // Le foyer se lit dans Maison, et ses jours prévus s'écrivent sur une habitude sans changer sa fréquence.
  const chore = await createLocalEvent(
    pool,
    { title: "Ménage d'essai (e2e-14b)", startDate: addDays(today, 1), startTime: "10:00" },
    "owner",
  );
  await pool.query(`UPDATE items SET context_id = 'foyer' WHERE id = $1`, [chore.id]);
  await page.goto("/maison");
  await expect(page.getByRole("region", { name: /Le foyer/ }).getByRole("link", { name: "Ménage d'essai (e2e-14b)" })).toBeVisible();
  await page.goto("/journal/habitudes");
  // Le formulaire d'ajout s'ouvre en fenêtre depuis « + Ajouter une habitude ».
  const newHabit = await openOnly(page, "Ajouter une habitude");
  await expect(newHabit.getByRole("group", { name: /Jours prévus/ })).toBeVisible();
  await closeWindow(page);
});

test("plan 05 : Réglages › Système compare la version servie et ce navigateur, en lecture seule", async () => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/reglages/systeme");
    const version = page.getByRole("region", { name: /Version servie/ });
    const table = version.getByRole("table", { name: "Version attendue et observée de chaque partie de SYLAS" });
    // Les noms des migrations voyagent avec le serveur autonome : 0049 et suivantes se comparent à la base.
    await expect(table.getByRole("row", { name: /Migrations 0049 et suivantes .* appliquées .* Conforme/ })).toBeVisible();
    await expect(table.getByRole("row", { name: /Migrations de la base .* Conforme/ })).toBeVisible();
    // Hors Docker, la version de l'image n'existe pas : inconnue, jamais présumée bonne.
    await expect(table.getByRole("row", { name: /Image web servie .* Inconnu/ })).toBeVisible();
    await expect(table.getByRole("row", { name: /Budgets/ })).not.toContainText("€");
    const browser = page.getByRole("region", { name: /Ce navigateur/ });
    await expect(browser.getByRole("list", { name: "Ce navigateur" })).toHaveAttribute("aria-busy", "false");
    await expect(browser.getByText("Mode d'affichage")).toBeVisible();
    await expect(browser.getByText("navigateur", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await expectNoA11yViolations(page);
  }
});

test("plan 08 : date en titre, concentration dans l'en-tête, moments et filtres, briefing aux deux tiers et « Prochaine chose » à côté, minuit", async () => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/?moment=matin");
    const ribbon = page.getByRole("region", { name: "Prochaine chose" });
    const focus = page.getByRole("link", { name: "Mode concentration" }).first();
    await expect(ribbon).toBeVisible();
    await expect(ribbon.getByText("Prochaine chose")).toBeVisible();
    // Style Givre (ADR 0057) : la date est le titre visible ; « Aujourd'hui » reste dit aux lecteurs d'écran.
    const title = page.getByRole("heading", { level: 1, name: /^Aujourd'hui, / });
    await expect(title).toBeVisible();
    const t = (await title.boundingBox())!;
    const r = (await ribbon.boundingBox())!;
    const f = (await focus.boundingBox())!;
    // Concentration en blanc, sur une seule ligne, au-dessus de la carte « Prochaine chose ».
    expect(f.height).toBeLessThan(60);
    expect(f.y).toBeLessThan(r.y);
    expect(await focus.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(255, 255, 255)");
    if (width === 1440) {
      // Dans l'en-tête, à droite du titre.
      expect(f.x).toBeGreaterThan(t.x + t.width);
      expect(Math.abs(f.y + f.height / 2 - (t.y + t.height / 2))).toBeLessThan(40);
      // Les trois moments à gauche, les filtres à droite, sur une ligne.
      const moments = (await page.getByRole("group", { name: "Moment de la journée" }).boundingBox())!;
      const hats = (await page.getByRole("group", { name: "Casquette" }).boundingBox())!;
      expect(moments.x).toBeLessThan(hats.x);
      expect(Math.abs(moments.y + moments.height / 2 - (hats.y + hats.height / 2))).toBeLessThan(8);
      // Briefing sur deux tiers, la carte « Prochaine chose » (le seul bloc plein) sur un tiers, même rangée.
      const brief = page.getByRole("region", { name: /^Briefing du / });
      const b = (await brief.boundingBox())!;
      expect(b.width / r.width).toBeGreaterThan(1.8);
      expect(b.width / r.width).toBeLessThan(2.3);
      expect(r.x).toBeGreaterThan(b.x + b.width);
      expect(Math.abs(r.y - b.y)).toBeLessThan(4);
      expect(await ribbon.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain("linear-gradient");
      await expect(brief.getByRole("link", { name: "Parler à SYLAS" })).toBeVisible();
    } else {
      // Le défilement horizontal de la page elle-même : nul. Les coupables sont nommés pour le diagnostic.
      const overflow = await page.evaluate(() => {
        const width = document.documentElement.clientWidth;
        const clipped = (el: Element) => {
          for (let e = el.parentElement; e; e = e.parentElement)
            if (["auto", "scroll", "hidden", "clip"].includes(getComputedStyle(e).overflowX)) return true;
          return false;
        };
        const culprits = [...document.querySelectorAll("body *")]
          .filter((el) => el.getBoundingClientRect().right > width + 1)
          .sort((x, y) => y.getBoundingClientRect().right - x.getBoundingClientRect().right)
          .slice(0, 8)
          .map(
            (el) =>
              `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 30)}#${el.id} ${Math.round(el.getBoundingClientRect().right)}${clipped(el) ? " (coupé)" : ""} ${getComputedStyle(el).position}`,
          );
        return { extra: document.documentElement.scrollWidth - width, culprits };
      });
      expect(overflow.extra, overflow.culprits.join(", ")).toBeLessThanOrEqual(1);
    }
    await expectNoA11yViolations(page);
  }

  // Passé minuit (heure de Bruxelles), la page se relit d'elle-même, une fois, sans recharger.
  // Une fenêtre à part : l'horloge simulée vaut pour tout son contexte, pas pour les parcours suivants.
  await page.setViewportSize({ width: 1440, height: 1000 });
  const night = await page
    .context()
    .browser()!
    .newContext({
      baseURL: E2E_BASE_URL,
      locale: "fr-BE",
      timezoneId: "Europe/Brussels",
      storageState: E2E_OWNER_STATE,
      viewport: { width: 1440, height: 1000 },
    });
  const nightPage = await night.newPage();
  await nightPage.clock.install();
  await nightPage.goto("/?moment=matin");
  // Une marque posée dans la page : un rechargement l'effacerait, une relecture des données la garde.
  await nightPage.evaluate(() => ((window as unknown as { avantMinuit: boolean }).avantMinuit = true));
  const refresh = nightPage.waitForRequest((request) => request.headers()["rsc"] === "1" && new URL(request.url()).pathname === "/");
  const msToMidnight = await nightPage.evaluate(() => {
    const now = new Date();
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Brussels",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .reduce<Record<string, number>>((acc, p) => (p.type === "literal" ? acc : { ...acc, [p.type]: Number(p.value) }), {});
    return ((23 - parts.hour!) * 3600 + (59 - parts.minute!) * 60 + (60 - parts.second!)) * 1000;
  });
  await nightPage.clock.fastForward(msToMidnight + 60_000);
  await refresh;
  expect(await nightPage.evaluate(() => (window as unknown as { avantMinuit?: boolean }).avantMinuit)).toBe(true);
  await night.close();
});

test("plan 09 : capture pleine largeur (tâche, note, rendez-vous), deux colonnes rangées, double validation", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/?moment=journee");
  const box = async (id: string) => (await page.locator(`#${id}`).boundingBox())!;
  const capture = page.getByRole("region", { name: "Capture rapide" });
  const c = (await capture.boundingBox())!;
  // Disposition de la maquette Givre : le fil sur deux tiers ; à droite, À savoir puis habitudes, dans cet ordre.
  const fil = await box("fil");
  const right = ["a-savoir", "habitudes"];
  const boxes = await Promise.all(right.map(box));
  for (const b of boxes) expect(b.x).toBeGreaterThan(fil.x + fil.width);
  for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.y).toBeGreaterThan(boxes[i - 1]!.y);
  expect(fil.width).toBeGreaterThan(boxes[0]!.width * 1.8);
  // Sous les deux colonnes, en pleine largeur et dans l'ordre de la maquette : À traiter, Tâches, Santé et sport.
  const columnsEnd = Math.max(fil.y + fil.height, ...boxes.map((b) => b.y + b.height));
  let previous = columnsEnd - 1;
  for (const id of ["attente", "taches", "sport"]) {
    const b = await box(id);
    expect(Math.abs(b.x - c.x)).toBeLessThan(2);
    expect(Math.abs(b.width - c.width)).toBeLessThan(4);
    expect(b.y).toBeGreaterThan(previous);
    previous = b.y;
  }
  // Ce que la maquette ne montrait pas : À valider et Notifications côte à côte, sous le sport.
  const propositions = await box("propositions");
  const notifications = await box("notifications");
  expect(propositions.y).toBeGreaterThan(previous);
  expect(Math.abs(notifications.y - propositions.y)).toBeLessThan(2);
  expect(notifications.x).toBeGreaterThan(propositions.x + propositions.width);
  // Pleine largeur : la capture, la semaine, les projets et les souvenirs.
  for (const id of ["semaine", "projets", "hall-of-fame"]) expect(Math.abs((await box(id)).width - c.width)).toBeLessThan(4);

  // Une note sur plusieurs lignes : la première est le titre, les autres restent des lignes.
  await capture.getByRole("button", { name: "Note", exact: true }).click();
  await capture.getByLabel("Note rapide").fill("Liste du garage (e2e-09)\nVidange\nPneus d'hiver");
  await capture.getByRole("button", { name: "Noter" }).click();
  await expect(capture.getByRole("status").filter({ hasText: "Note enregistrée." })).toBeVisible();
  const note = await pool.query<{ body_text: string }>(
    `SELECT n.body_text FROM notes n JOIN items i ON i.id = n.item_id WHERE i.title = 'Liste du garage (e2e-09)' AND i.archived_at IS NULL`,
  );
  expect(note.rows.map((r) => r.body_text.trim().split(/\n+/))).toEqual([["Vidange", "Pneus d'hiver"]]);

  // « appeler le garage demain 9 h #auto » : l'aperçu dit ce qu'il a compris, et que #auto n'est pas une casquette.
  await capture.getByRole("button", { name: "Tâche", exact: true }).click();
  const task = capture.getByLabel("Capturer une tâche, une idée, un rendez-vous");
  // Champ vide : pas de rappel de la syntaxe sous le champ (demande du 29/12) ; l'aperçu n'arrive qu'à la saisie.
  await expect(capture.locator("#quick-add-help")).toHaveText("");
  await task.fill("appeler le garage (e2e-09) demain 9 h #auto");
  await expect(capture.getByText(/échéance .* 09:00/)).toBeVisible();
  await expect(capture.getByText("#auto : casquette inconnue, gardé dans le titre")).toBeVisible();
  // Double validation : deux clics, une seule tâche. La page ne bouge pas.
  await capture.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  await capture.getByRole("button", { name: "Ajouter" }).dblclick();
  await expect(capture.getByRole("status").filter({ hasText: "Tâche ajoutée." })).toBeVisible();
  await expect
    .poll(async () => (await pool.query(`SELECT 1 FROM items WHERE kind = 'task' AND title = 'appeler le garage (e2e-09) #auto'`)).rowCount)
    .toBe(1);
  await page.waitForTimeout(500);
  expect((await pool.query(`SELECT 1 FROM items WHERE kind = 'task' AND title = 'appeler le garage (e2e-09) #auto'`)).rowCount).toBe(1);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(8);

  // Un rendez-vous ambigu : « 3/4 » sans heure. L'aperçu le dit, on corrige, on enregistre une fois.
  await capture.getByRole("button", { name: "Rendez-vous", exact: true }).click();
  const appointment = capture.getByRole("form", { name: "Nouveau rendez-vous" });
  await appointment.getByLabel("Rendez-vous").fill("Kiné (e2e-09) 3/4 #perso");
  const doubts = appointment.getByRole("list", { name: "À confirmer" });
  await expect(doubts).toContainText("« 3/4 » lu comme le");
  await expect(doubts).toContainText("Heure à préciser");
  await expect(appointment.getByRole("button", { name: "Ajouter à l'agenda" })).toBeDisabled();
  await expect(appointment.getByText("Précise l'heure, ou coche « Journée entière ».")).toBeVisible();
  await expect(appointment.getByLabel("Titre")).toHaveValue("Kiné (e2e-09)");
  await expect(appointment.getByLabel("Casquette")).toHaveValue("perso");
  await appointment.getByLabel("Heure").fill("17:00");
  await appointment.getByLabel("Durée").selectOption("45");
  await appointment.getByLabel("Casquette").selectOption("tigerstorm");
  await expect(doubts).not.toContainText("Heure à préciser");
  await expectNoA11yViolations(page);
  await appointment.getByRole("button", { name: "Ajouter à l'agenda" }).dblclick();
  await expect(capture.getByRole("status").filter({ hasText: "Rendez-vous ajouté à l'agenda." })).toBeVisible();
  const events = await pool.query<{ context_id: string; minutes: number; start: string }>(
    `SELECT i.context_id, extract(epoch FROM e.ends_at - e.starts_at)::int / 60 AS minutes,
            to_char(e.starts_at AT TIME ZONE 'Europe/Brussels', 'MM-DD HH24:MI') AS start
       FROM items i JOIN calendar_events e ON e.item_id = i.id WHERE i.title = 'Kiné (e2e-09)' AND i.archived_at IS NULL`,
  );
  expect(events.rows).toEqual([{ context_id: "tigerstorm", minutes: 45, start: "04-03 17:00" }]);
  await expect(capture.getByRole("link", { name: "Ouvrir « Kiné (e2e-09) »" })).toBeVisible();

  // Téléphone : la capture et l'aperçu tiennent dans la largeur.
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/?moment=journee");
  await page.getByRole("region", { name: "Capture rapide" }).getByRole("button", { name: "Rendez-vous", exact: true }).click();
  await page.getByRole("form", { name: "Nouveau rendez-vous" }).getByLabel("Rendez-vous").fill("Essai (e2e-09) demain 10h");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-09)%' AND archived_at IS NULL`);
});

test("plan 10 : le fil aligne heure, point, badge et action ; Fait n'ouvre pas la fiche ; passé, réalisé, annulé, imminent", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const now = new Date();
  const hhmm = (d: Date) => localTime(d);
  const sameDay = (d: Date) => localDate(d) === today;
  const pastStart = new Date(now.getTime() - 20 * 60_000);
  const soon = new Date(now.getTime() + 20 * 60_000);
  // Ces lignes ont besoin d'une heure passée et d'une heure à venir dans la même journée.
  test.skip(
    !sameDay(pastStart) || !sameDay(new Date(soon.getTime() + 30 * 60_000)),
    "trop près de minuit pour un passé et un imminent du même jour",
  );
  const done = await createTask(
    pool,
    { title: "Ranger le local (e2e-10)", contextId: "tigerstorm", dueOn: today, dueTime: hhmm(pastStart), estimateMinutes: 10 },
    "owner",
  );
  const visio = await createLocalEvent(
    pool,
    {
      title: "Visio du club (e2e-10)",
      startDate: today,
      startTime: hhmm(soon),
      endTime: hhmm(new Date(soon.getTime() + 30 * 60_000)),
      location: "https://meet.example.test/club",
    },
    "owner",
  );
  const cancelled = await createLocalEvent(
    pool,
    { title: "Point annulé (e2e-10)", startDate: today, startTime: hhmm(soon), endTime: hhmm(new Date(soon.getTime() + 30 * 60_000)) },
    "owner",
  );
  await pool.query(`UPDATE calendar_events SET status = 'cancelled' WHERE item_id = $1`, [cancelled.id]);
  const long = "Réunion très longue (e2e-10) " + "avec un intitulé qui n'en finit pas ".repeat(4);
  await createLocalEvent(pool, { title: long.trim(), startDate: today, allDay: true }, "owner");

  await page.goto("/?moment=journee");
  const feed = page.getByRole("region", { name: /Le fil de la journée/ });
  const row = (title: RegExp) => feed.getByRole("listitem").filter({ has: page.getByRole("button", { name: title }) });
  // Le filet « Maintenant », bleu.
  const nowLine = feed.getByRole("listitem", { name: /^Maintenant, / });
  await expect(nowLine).toBeVisible();
  expect(await nowLine.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe("rgb(29, 78, 216)");
  // Imminent : la visio dans vingt minutes, sur fond lavande, avec son badge et « Rejoindre » à droite.
  const visioRow = row(/Visio du club \(e2e-10\)/);
  // Une seule ligne imminente : la visio, sauf si une autre ligne du jour commence avant elle
  // (le soir, « Relire la convention » à 21 h passe devant une visio de 21 h 17, à raison).
  const imminent = feed.locator("li[data-imminent]");
  await expect(imminent).toHaveCount(1);
  if ((await visioRow.getAttribute("data-imminent")) !== "true") {
    const first = (await imminent.locator(".feed-time").textContent())!.trim();
    expect(first <= hhmm(soon)).toBe(true);
  }
  await expect(visioRow.getByText("Visio", { exact: true })).toBeVisible();
  const join = visioRow.getByRole("link", { name: "Rejoindre : Visio du club (e2e-10)" });
  await expect(join).toHaveAttribute("href", "https://meet.example.test/club");
  await expect(join).toHaveAttribute("target", "_blank");
  // Annulé : barré, avec son badge, sans action.
  const cancelledRow = row(/Point annulé \(e2e-10\)/);
  await expect(cancelledRow.getByText("Annulé", { exact: true })).toBeVisible();
  await expect(cancelledRow.locator("s")).toHaveText("Point annulé (e2e-10)");
  // Simultanéité : les deux rendez-vous du soir qui se chevauchent sont marqués.
  await expect(row(/Match amical \(e2e-14b\)/).getByText("En même temps")).toBeVisible();
  // Passé mais pas fait : grisé, pas barré, et « Fait » à droite.
  const doneRow = row(/Ranger le local \(e2e-10\)/);
  await expect(doneRow).toHaveAttribute("data-past", "true");
  await expect(doneRow.locator("s")).toHaveCount(0);
  // Un clic sur « Fait » coche la tâche sans ouvrir sa fiche.
  await doneRow.getByRole("button", { name: "Fait : Ranger le local (e2e-10)" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () => (await pool.query<{ status: string }>(`SELECT status FROM tasks WHERE item_id = $1`, [done.id])).rows[0]?.status)
    .toBe("done");
  await expect(row(/Ranger le local \(e2e-10\)/)).toHaveAttribute("data-done", "true");
  await expect(row(/Ranger le local \(e2e-10\)/).locator("s")).toHaveText("Ranger le local (e2e-10)");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Le reste de la ligne ouvre bien la fiche.
  await visioRow.getByRole("button", { name: /Visio du club \(e2e-10\)/ }).click();
  await expect(page.getByRole("dialog", { name: "Visio du club (e2e-10)" })).toBeVisible();
  await page.keyboard.press("Escape");
  // Le ruban du haut reste collé en défilant : axe compterait comme masqué ce qui passe dessous.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoA11yViolations(page);

  // Ligne longue, téléphone : rien ne déborde, le badge et l'action restent dans la carte.
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/?moment=journee");
  const longRow = page
    .getByRole("region", { name: /Le fil de la journée/ })
    .getByRole("listitem")
    .filter({ hasText: "Réunion très longue (e2e-10)" });
  const card = (await page.locator("#fil").boundingBox())!;
  const box = (await longRow.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-10)%' AND archived_at IS NULL`);
  void visio;
});

test("plan 11 : Tâches, À traiter et À savoir en rangées compactes ; relance préparée sans envoi ; remarque écartée", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const long =
    `Rappeler le fournisseur des fauteuils au sujet de la commande groupée (e2e-11) ${"et du devis complémentaire ".repeat(5)}`.trim();
  await createTask(pool, { title: "Tâche en retard (e2e-11)", contextId: "tigerstorm", dueOn: addDays(today, -2) }, "owner");
  // En retard : ce groupe-là montre tout (deux ou trois lignes), le libellé long y est donc visible.
  await createTask(pool, { title: long, dueOn: addDays(today, -3) }, "owner");
  await createTask(pool, { title: "Devis du menuisier (e2e-11)", status: "waiting", waitingFor: "Menuiserie Exemple" }, "owner");
  await createTask(pool, { title: "Préparer la réunion (e2e-11)", dueOn: addDays(today, 2) }, "owner");
  // Un seuil : six journées de travailleur social à 1 000 €, soit 86 % d'un plafond de 7 000 € (données fictives).
  const year = today.slice(0, 4);
  const days = [1, 2, 3, 4, 5, 6].map((n) => addDays(today, -n)).filter((d) => d.startsWith(year));
  test.skip(days.length < 6, "trop près du 1er janvier pour six journées de la même année");
  for (const day of days) {
    await pool.query(`INSERT INTO allowances (kind, day, amount_eur, note) VALUES ('social_worker', $1, 1000, 'Seuil (e2e-11)')`, [day]);
  }
  await pool.query(`DELETE FROM remark_dismissals`);
  await page.goto("/?moment=journee");

  // Tâches : en retard, aujourd'hui, en attente ; « À venir » replié mais à un clic.
  const tasks = page.getByRole("region", { name: /^Tâches/ });
  await expect(tasks.getByRole("heading", { name: /^En retard · \d+$/ })).toBeVisible();
  await expect(tasks.getByRole("heading", { name: /^Aujourd'hui · \d+$/ })).toBeVisible();
  const waitingGroup = tasks.getByRole("region", { name: /^En attente d'une réponse/ });
  await expect(waitingGroup.getByRole("link", { name: "Devis du menuisier (e2e-11)" })).toBeVisible();
  await expect(tasks.getByRole("region", { name: /^Aujourd'hui/ }).getByText("Devis du menuisier (e2e-11)")).toHaveCount(0);
  const later = tasks.getByText(/^À venir · \d+/);
  await expect(tasks.getByRole("link", { name: "Préparer la réunion (e2e-11)" })).toBeHidden();
  await later.click();
  await expect(tasks.getByRole("link", { name: "Préparer la réunion (e2e-11)" })).toBeVisible();
  // Un libellé très long passe à la ligne sans sortir de la carte.
  const panel = (await page.locator("#taches").boundingBox())!;
  const longBox = (await tasks.getByRole("listitem").filter({ hasText: "(e2e-11) et du devis" }).boundingBox())!;
  expect(longBox.x + longBox.width).toBeLessThanOrEqual(panel.x + panel.width + 1);
  // Style Givre : le bloc est en pleine largeur dans la colonne principale, ses groupes côte à côte.
  expect(panel.width).toBeGreaterThan(600);
  const columns = await page.locator("#taches .task-groups").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  expect(columns).toBeGreaterThanOrEqual(2);
  // Le « + » discret : la saisie ne s'ouvre qu'à la demande et range la tâche dans « À faire », pas dans « À trier ».
  await expect(tasks.getByLabel("Nouvelle tâche")).toBeHidden();
  const add = tasks.locator(".task-add > summary");
  await expect(add).toHaveText("+Ajouter une tâche");
  await add.click();
  await tasks.getByLabel("Nouvelle tâche").fill("Tâche du plus (e2e-11)");
  await tasks.getByRole("button", { name: "Ajouter" }).click();
  await expect(tasks.getByText("Tâche ajoutée.")).toBeVisible();
  const added = await pool.query<{ status: string }>(
    `SELECT t.status FROM tasks t JOIN items i ON i.id = t.item_id WHERE i.title = 'Tâche du plus (e2e-11)'`,
  );
  expect(added.rows.map((r) => r.status)).toEqual(["todo"]);

  // À traiter : sorte dite, source, source, âge et action alignée ; la relance est préparée, jamais envoyée.
  const waiting = page.getByRole("region", { name: /^À traiter/ });
  const mailRow = waiting.getByRole("list", { name: "Mails" }).getByRole("listitem").first();
  await expect(mailRow.getByText("Mail", { exact: true })).toBeVisible();
  await expect(mailRow.getByRole("link", { name: /^Répondre :/ })).toHaveAttribute("href", /^\/mails\/[0-9a-f-]{36}#reponse$/);
  const taskRow = waiting.getByRole("listitem").filter({ hasText: "Devis du menuisier (e2e-11)" });
  await expect(taskRow.getByText("Tâche", { exact: true })).toBeVisible();
  await expect(taskRow.getByText("Menuiserie Exemple")).toBeVisible();
  await expect(taskRow.getByText("auj.")).toBeVisible();
  const sent: string[] = [];
  const watch = (request: import("@playwright/test").Request) => {
    if (request.method() !== "GET") sent.push(request.url());
  };
  page.on("request", watch);
  await taskRow.getByRole("button", { name: "Relancer : Devis du menuisier (e2e-11)" }).click();
  const draft = page.getByRole("dialog", { name: "Relancer Menuiserie Exemple" });
  await expect(draft.getByLabel("Message")).toHaveValue(/« Devis du menuisier \(e2e-11\) »/);
  await draft.getByRole("button", { name: "Copier le texte" }).click();
  await expect(draft.getByRole("status")).toHaveText(/Texte copié|Copie impossible/);
  await expect(draft.getByRole("link", { name: "Ouvrir la tâche" })).toHaveAttribute("href", /^\/taches\/[0-9a-f-]{36}$/);
  await page.keyboard.press("Escape");
  page.off("request", watch);
  expect(sent.filter((url) => url.includes("/api/"))).toEqual([]);

  // Les compteurs d'À valider et des mails disent ce qu'il y a vraiment.
  const pending = (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ai_proposals WHERE status = 'proposed'`)).rows[0]!.n;
  await expect(page.getByRole("heading", { name: new RegExp(`^À valider ${pending}`), level: 2 })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^À traiter \d+/, level: 2 })).toBeVisible();

  // À savoir : chaque ligne mène à SA source.
  const facts = page.getByRole("region", { name: "Aujourd'hui, à savoir" });
  const threshold = facts.getByRole("link", { name: /^Voir : Travailleur social : 8\d % du plafond/ });
  await expect(threshold).toHaveAttribute("href", "/projets/tigerstorm#defraiements");
  // Un anniversaire ouvre sa fenêtre (plan unique 19), qui mène à la fiche du contact.
  await facts
    .getByRole("button", { name: /^Ouvrir : / })
    .first()
    .click();
  await expect(page.getByRole("dialog").getByRole("link", { name: /^Contact · Fiche de / })).toHaveAttribute(
    "href",
    /^\/contacts\/[0-9a-f-]{36}$/,
  );
  await page.keyboard.press("Escape");

  // SYLAS a remarqué : la bonne remarque disparaît après « Plus tard », les autres restent.
  const remark = page.getByRole("region", { name: "SYLAS a remarqué" });
  await expect(remark.getByRole("link", { name: "Les classer : transactions à classer" })).toHaveAttribute(
    "href",
    "/finances/transactions?vue=a-classer",
  );
  const others = await remark.getByRole("button").count();
  await remark.getByRole("button", { name: "Plus tard : transactions à classer" }).click();
  await expect(page.getByText(/transactions? à classer\.$/)).toHaveCount(0);
  if (others > 1) await expect(remark.getByRole("button")).toHaveCount(others - 1);
  expect((await pool.query(`SELECT remark FROM remark_dismissals`)).rows).toEqual([{ remark: "a-classer" }]);
  // Après une décision, pas de cadre bleu figé sur un bouton cliqué à la souris.
  expect(await page.evaluate(() => getComputedStyle(document.activeElement ?? document.body).outlineStyle)).not.toBe("solid");

  // Droits : une autre origine ne peut pas écarter une remarque, ni une requête sans session.
  const foreign = await page.request.post("/api/aujourdhui/remarques", {
    data: { remark: "seance-allegee" },
    headers: { origin: "https://ailleurs.example.test" },
  });
  expect(foreign.status()).toBe(403);
  const anonymous = await page.context().browser()!.newContext({ baseURL: E2E_BASE_URL });
  expect(
    (await anonymous.request.post("/api/aujourdhui/remarques", { data: { remark: "seance-allegee" } })).status(),
  ).toBeGreaterThanOrEqual(401);
  await anonymous.close();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoA11yViolations(page);

  // Téléphone : les rangées passent à la ligne, rien ne déborde.
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/?moment=journee");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  const card = (await page.locator("#attente").boundingBox())!;
  const row = (await page.locator("#attente li").filter({ hasText: "Devis du menuisier (e2e-11)" }).boundingBox())!;
  expect(row.x + row.width).toBeLessThanOrEqual(card.x + card.width + 1);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });

  await pool.query(`DELETE FROM remark_dismissals`);
  await pool.query(`DELETE FROM allowances WHERE note = 'Seuil (e2e-11)'`);
  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-11)%' AND archived_at IS NULL`);
});

test("plan 12 : Santé générale en 3 × 2 seulement après la reconfirmation ; verrouillée, rien dans le HTML ; refermée en cours de lecture", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
  // Une valeur fictive et reconnaissable (aucun autre test n'envoie de VO2 max) ; une seule mesure,
  // il y a 40 jours : une série incomplète. Le reste vient des envois d'Apple Santé du lot 5.
  const vo2Day = addDays(today, -40);
  await saveDailyMetrics(pool, keyring, [{ kind: "vo2max", day: vo2Day, value: 43.7 }]);
  const secret = ["43,7", "43.7"];
  const sport = page.getByRole("region", { name: /^Santé et sport/ });
  const tiles = sport.getByRole("list", { name: "Santé générale" });
  // Style Givre : le poids idéal (fiche santé, chiffré) se lit à côté du poids, dans « Sport, cette semaine », zone ouverte seulement.
  await saveHealthProfile(pool, keyring, { ...(await getHealthProfile(pool, keyring)), idealWeightKg: 76.5 }, "owner");
  const weekStats = sport.getByRole("region", { name: "Sport, cette semaine" }).locator("dl");

  // Verrouillé (connexion de plus de 30 minutes) : un résumé, « Déverrouiller », et aucune valeur envoyée.
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '40 minutes'`);
  await page.goto("/?moment=journee");
  await expect(sport.getByRole("group", { name: "Vue" }).getByRole("button", { name: "Santé générale" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(sport.getByText("Mesures protégées.")).toBeVisible();
  await expect(sport.getByRole("button", { name: "Déverrouiller" })).toBeVisible();
  await expect(tiles).toHaveCount(0);
  await expect(weekStats.locator("dt")).toHaveText(["Salle", "Course"]);
  const locked = await page.request.get("/?moment=journee");
  expect(locked.headers()["cache-control"]).toMatch(/no-store/);
  // Les horodatages ISO de la page (« 16:42:43.722Z ») contiennent parfois « 43.7 » : on les retire avant de chercher
  // la valeur, sinon le test échoue une seconde sur six cents (vu en CI le 19/12/2026) sans qu'aucune mesure ait fui.
  const lockedHtml = (await locked.text()).replace(/\d{2}:\d{2}:\d{2}\.\d{3}Z/g, "");
  for (const value of secret) expect(lockedHtml).not.toContain(value);
  expect(lockedHtml).not.toMatch(/idéal|76[,.]5/);
  await expectNoA11yViolations(page);

  // Ouvert (reconfirmation de moins de 30 minutes, contrôlée par le serveur) : six tuiles.
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.goto("/?moment=journee");
  await expect(tiles.getByRole("listitem")).toHaveCount(6);
  const vo2 = tiles.getByRole("listitem").filter({ hasText: "VO2 max" });
  await expect(vo2.locator(".health-value")).toHaveText("43,7 ml/kg/min");
  await expect(vo2.getByText(/^Dernière mesure : /)).toBeVisible();
  const weight = tiles.getByRole("listitem").filter({ hasText: "Poids" });
  await expect(weight.locator(".health-value")).toHaveText(/^\d+(,\d)? kg$|^—$/);
  await expect(weekStats.getByText(/^idéal 76,5 kg · [+−] \d+(,\d)? kg$|^poids idéal atteint/)).toBeVisible();
  await sport.getByRole("group", { name: "Période" }).getByRole("button", { name: "Année" }).click();
  await expect(vo2.locator(".health-value")).toHaveText("43,7 ml/kg/min");
  // Jusqu'à la mi-février, la seule mesure (il y a 40 jours) est de l'année d'avant : la tuile dit alors d'où vient la valeur.
  await expect(vo2.getByText(/par rapport à l'année d'avant|Rien à comparer|^Dernière mesure : /)).toBeVisible();
  const open = await (await page.request.get("/?moment=journee")).text();
  expect(open).toContain("43.7");
  const viewed = await pool.query(
    `SELECT 1 FROM audit_log WHERE action = 'health.record_viewed' AND details->>'page' = 'aujourdhui' AND at > now() - interval '1 minute'`,
  );
  expect(viewed.rowCount).toBeGreaterThan(0);
  await expectNoA11yViolations(page);

  // Téléphone : deux colonnes, rien ne déborde.
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/?moment=journee");
  await expect(tiles.getByRole("listitem")).toHaveCount(6);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Refermée pendant la lecture : la zone expire dans quelques secondes, les valeurs disparaissent seules.
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '30 minutes' + interval '6 seconds'`);
  await page.goto("/?moment=journee");
  await expect(tiles.getByRole("listitem")).toHaveCount(6);
  await expect(tiles).toHaveCount(0, { timeout: 15_000 });
  await expect(sport.getByRole("button", { name: "Déverrouiller" })).toBeVisible();
  await expect(sport.locator(".health-value")).toHaveCount(0);
  await expect(weekStats.locator("dt")).toHaveText(["Salle", "Course"]);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoA11yViolations(page);

  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await pool.query(`DELETE FROM health_metrics WHERE kind = 'vo2max' AND day = $1`, [vo2Day]);
});

test("Santé : les six mesures à courbe ouvrent le tableau de bord, zone ouverte", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.goto("/sante");
  const measures = page.getByRole("region", { name: /^Mesures de la semaine/ });
  const tiles = measures.getByRole("list", { name: "Santé générale" }).getByRole("listitem");
  await expect(tiles).toHaveCount(6);
  await expect(tiles.filter({ hasText: "Poids" }).locator(".health-value")).toHaveText(/^\d+(,\d)? kg$|^—$/);
  // Le bloc ouvre la page : avant la fiche.
  const top = (await measures.boundingBox())!;
  const card = (await page.getByRole("region", { name: "Fiche" }).boundingBox())!;
  expect(top.y).toBeLessThan(card.y);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/sante-mesures-1440.png`, fullPage: true });
});

test("plan 13 : l'agenda ouvre une fenêtre à côté du bloc ; blocs de 5, 10 et 15 min ; brouillon sans écriture ; lecture seule ; téléphone", async () => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const sunday = addDays(startOfWeek(today), 6);
  const make = (title: string, date: string, start: string, end: string, calendarId?: string) =>
    createLocalEvent(pool, { title, startDate: date, startTime: start, endTime: end, ...(calendarId ? { calendarId } : {}) }, "owner");
  await make("Appel 5 (e2e-13)", today, "10:00", "10:05");
  await make("Café 10 (e2e-13)", today, "10:10", "10:20");
  await make("Point 15 (e2e-13)", today, "10:30", "10:45");
  await make("Chevauche A (e2e-13)", today, "13:00", "14:00");
  await make("Chevauche B (e2e-13)", today, "13:30", "14:30");
  await make("Tard le dimanche (e2e-13)", sunday, "23:30", "23:45");
  // Un calendrier en lecture seule (abonnement), sur son propre compte pour ne rien retirer à l'agenda de test :
  // créé modifiable, le temps d'y poser un rendez-vous, puis fermé, comme après une synchro.
  await withTransaction(pool, async (client) => {
    await client.query(
      `INSERT INTO connectors (id, kind, label, enabled) VALUES ('e2e-abonnement', 'demo-calendar', 'Abonnement e2e', false)`,
    );
    await syncCalendarList(
      client,
      "e2e-abonnement",
      [{ url: "https://calendrier.example.test/e2e-13/", displayName: "Abonnement e2e-13", color: null, ctag: null }],
      { writable: true, actor: "system" },
    );
  });
  const subscription = (await pool.query<{ id: string }>(`SELECT id FROM calendars WHERE display_name = 'Abonnement e2e-13'`)).rows[0]!.id;
  await pool.query(`UPDATE calendars SET is_default = false WHERE id = $1`, [subscription]);
  await make("Lecture seule (e2e-13)", today, "16:00", "17:00", subscription);
  await pool.query(`UPDATE calendars SET writable = false WHERE id = $1`, [subscription]);
  const count = async () => Number((await pool.query<{ n: string }>(`SELECT count(*) AS n FROM calendar_events`)).rows[0]!.n);

  await page.goto("/agenda");
  const week = page.getByRole("region", { name: "Semaine" });
  // Tous les caractères spéciaux d'une expression régulière sont échappés, barre oblique inverse comprise (alerte CodeQL).
  const block = (title: string) => week.getByRole("link", { name: new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) });
  // Courts : une ligne ; l'heure compacte pour 15 min, le titre seul pour 5 et 10 min.
  for (const [title, size] of [
    ["Appel 5 (e2e-13)", "tiny"],
    ["Café 10 (e2e-13)", "tiny"],
    ["Point 15 (e2e-13)", "short"],
  ] as const) {
    await expect(block(title)).toHaveAttribute("data-size", size);
    expect(await block(title).evaluate((el) => getComputedStyle(el).whiteSpace)).toBe("nowrap");
  }
  await expect(block("Point 15 (e2e-13)").locator(".event-time")).toHaveText("10:30");
  // Chevauchement : deux couloirs côte à côte. L'ordre des couloirs dépend des autres rendez-vous du jour
  // (ceux d'autres tests, posés par rapport à l'heure du passage) : on vérifie qu'ils ne se recouvrent pas.
  const [a, b] = [await block("Chevauche A (e2e-13)").boundingBox(), await block("Chevauche B (e2e-13)").boundingBox()];
  expect(a!.x + a!.width <= b!.x + 1 || b!.x + b!.width <= a!.x + 1).toBe(true);

  // Au clavier : le focus montre le détail complet, Entrée ouvre la fenêtre, Échap la ferme et rend le focus.
  await block("Appel 5 (e2e-13)").scrollIntoViewIfNeeded();
  await block("Appel 5 (e2e-13)").focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(block("Appel 5 (e2e-13)").locator(".event-more")).toBeVisible();
  const scrolled = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("Enter");
  const tiny = page.getByRole("dialog", { name: "Appel 5 (e2e-13)" });
  await expect(tiny).toBeVisible();
  await expect(tiny.getByText(/10:00–10:05/)).toBeVisible();
  await expect(tiny.getByRole("button", { name: "Enregistrer" })).toBeVisible();
  const placed = (await tiny.boundingBox())!;
  const anchor = (await block("Appel 5 (e2e-13)").boundingBox())!;
  // À côté du bloc, jamais dessus : à droite, ou à gauche si la colonne est au bord.
  expect(placed.x >= anchor.x + anchor.width - 1 || placed.x + placed.width <= anchor.x + 1).toBe(true);
  await expectNoA11yViolations(page);
  await page.keyboard.press("Escape");
  await expect(tiny).toHaveCount(0);
  await expect(block("Appel 5 (e2e-13)")).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  await expect(page).toHaveURL(/\/agenda$/);

  // Au bord droit (dimanche, 23 h 30) : la fenêtre passe à gauche et reste entière à l'écran.
  await block("Tard le dimanche (e2e-13)").click();
  const edge = page.getByRole("dialog", { name: "Tard le dimanche (e2e-13)" });
  await expect(edge).toHaveAttribute("data-side", "left");
  // La fiche arrive après l'ouverture et la fenêtre grandit, puis se replace (ResizeObserver) : on attend sa place
  // finale au lieu de la mesurer entre les deux (échec intermittent vu sur GitHub, « 1289 > 900 »).
  await expect
    .poll(async () => {
      const box = (await edge.boundingBox())!;
      return box.x >= 0 && box.y + box.height <= 900;
    })
    .toBe(true);
  await edge.getByRole("button", { name: "Fermer" }).click();

  // Lecture seule : les détails, pas de formulaire.
  await block("Lecture seule (e2e-13)").click();
  const readOnly = page.getByRole("dialog", { name: "Lecture seule (e2e-13)" });
  await expect(readOnly.getByText(/Calendrier en lecture seule/)).toBeVisible();
  await expect(readOnly.getByRole("button", { name: "Enregistrer" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Brouillon : « Nouvel événement » tant que le titre est vide, rien d'écrit avant « Enregistrer ».
  const before = await count();
  await page.getByRole("button", { name: "+ Nouvel événement" }).click();
  const draft = page.getByRole("dialog", { name: "Nouvel événement" });
  await expect(draft).toBeVisible();
  await draft.getByLabel("Titre").fill("Brouillon (e2e-13)");
  await expect(page.getByRole("dialog", { name: "Brouillon (e2e-13)" })).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await count()).toBe(before);
  await page.getByRole("button", { name: "+ Nouvel événement" }).click();
  await expect(page.getByRole("dialog", { name: "Nouvel événement" }).getByLabel("Titre")).toHaveValue("");
  await page.getByRole("dialog", { name: "Nouvel événement" }).getByLabel("Titre").fill("Enregistré (e2e-13)");
  await page.getByRole("dialog", { name: "Enregistré (e2e-13)" }).getByRole("button", { name: "Enregistrer" }).click();
  await keepIfOverlap(page.getByRole("dialog"));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(count).toBe(before + 1);
  await expect(page).toHaveURL(/\/agenda$/);

  // Téléphone : un panneau en bas de l'écran.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/agenda");
  await page
    .getByRole("list", { name: "Semaine, jour par jour" })
    .getByRole("link", { name: /Point 15 \(e2e-13\)/ })
    .click();
  const sheet = page.getByRole("dialog", { name: "Point 15 (e2e-13)" });
  await expect(sheet).toHaveAttribute("data-side", "bottom");
  const bottom = (await sheet.boundingBox())!;
  expect(Math.round(bottom.y + bottom.height)).toBe(844);
  await expect(sheet.getByRole("button", { name: "Enregistrer" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 1000 });

  await pool.query(`UPDATE calendars SET removed_at = now() WHERE id = $1`, [subscription]);
  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-13)%' AND archived_at IS NULL`);
});

test("plan 14 : tracer un créneau ouvre le formulaire prérempli ; déplacer avec aperçu ; série, lecture seule et refus du serveur", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const monday = startOfWeek(today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  // Deux jours voisins sans rendez-vous de test, et jamais aujourd'hui (chargé par les autres tests).
  const index = days.indexOf(today) <= 1 ? 3 : 0;
  const day = days[index]!;
  const next = days[index + 1]!;
  const count = async () => Number((await pool.query<{ n: string }>(`SELECT count(*) AS n FROM calendar_events`)).rows[0]!.n);
  const column = (d: string) => page.locator(".week-col").nth(days.indexOf(d));
  const yAt = async (d: string, minutes: number) => {
    const box = (await column(d).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + ((minutes - 360) / 1080) * box.height };
  };
  const moving = await createLocalEvent(
    pool,
    { title: "Déplacer (e2e-14)", startDate: day, startTime: "18:00", endTime: "19:00" },
    "owner",
  );
  await page.goto("/agenda");
  // La liste des chevauchements peut pousser la grille vers le bas : on l'amène en haut de l'écran.
  await page.locator(".week-body").evaluate((el) => el.scrollIntoView({ block: "start" }));

  // Tracer à la souris de 16 h à 17 h 30 : le formulaire s'ouvre prérempli, rien n'est écrit.
  const before = await count();
  let from = await yAt(day, 16 * 60);
  let to = await yAt(day, 17 * 60 + 30);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await expect(column(day).locator(".slot-draft")).toContainText("16:00–17:30");
  await page.mouse.up();
  const draft = page.getByRole("dialog", { name: "Nouvel événement" });
  await expect(draft).toBeVisible();
  await expect(draft.getByLabel("Début", { exact: true })).toHaveValue(day);
  await expect(draft.getByLabel("Heure de début")).toHaveValue("16:00");
  await expect(draft.getByLabel("Heure de fin")).toHaveValue("17:30");
  expect(await count()).toBe(before);
  await page.keyboard.press("Escape");
  await expect(column(day).locator(".slot-draft")).toHaveCount(0);
  expect(await count()).toBe(before);

  // Échap pendant le tracé annule tout.
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(column(day).locator(".slot-draft")).toHaveCount(0);

  // Au doigt : un appui long, puis glisser ; bouger avant l'appui long, c'est défiler.
  from = await yAt(day, 12 * 60);
  to = await yAt(day, 13 * 60);
  const touch = (type: string, x: number, y: number, target: "column" | "window") =>
    column(day).evaluate(
      (el, [type, x, y, target]) => {
        const init = {
          pointerId: 7,
          pointerType: "touch",
          isPrimary: true,
          clientX: x,
          clientY: y,
          bubbles: true,
          button: 0,
        } as PointerEventInit;
        (target === "column" ? el : window).dispatchEvent(new PointerEvent(type as string, init));
      },
      [type, x, y, target] as const,
    );
  await touch("pointerdown", from.x, from.y, "column");
  await touch("pointermove", from.x, from.y + 30, "window");
  await touch("pointerup", from.x, from.y + 30, "window");
  await expect(column(day).locator(".slot-draft")).toHaveCount(0);
  await touch("pointerdown", from.x, from.y, "column");
  await page.waitForTimeout(500);
  await touch("pointermove", to.x, to.y, "window");
  await touch("pointerup", to.x, to.y, "window");
  const touched = page.getByRole("dialog", { name: "Nouvel événement" });
  await expect(touched.getByLabel("Heure de début")).toHaveValue("12:00");
  await expect(touched.getByLabel("Heure de fin")).toHaveValue("13:00");
  // Enregistré une fois, même cliqué deux fois.
  await touched.getByLabel("Titre").fill("Tracé au doigt (e2e-14)");
  await page.getByRole("dialog", { name: "Tracé au doigt (e2e-14)" }).getByRole("button", { name: "Enregistrer" }).dblclick();
  await keepIfOverlap(page.getByRole("dialog"));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(count).toBe(before + 1);

  // Déplacer : aperçu, deux lignes et les deux heures ; vers le lendemain, une heure plus tard, même durée.
  const block = page.getByRole("link", { name: /Déplacer \(e2e-14\)/ });
  const grab = (await block.boundingBox())!;
  const hour = (await column(day).boundingBox())!.height / 18;
  const nextBox = (await column(next).boundingBox())!;
  const press = { x: grab.x + grab.width / 2, y: grab.y + 10 };
  await page.mouse.move(press.x, press.y);
  await page.mouse.down();
  await page.mouse.move(nextBox.x + nextBox.width / 2, press.y + hour, { steps: 8 });
  await expect(column(next).locator(".slot-move")).toContainText("19:00 → 20:00");
  await expect(column(next).locator(".slot-line")).toHaveCount(2);
  await expect(block).toHaveAttribute("data-moving", "true");
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () => {
      const row = (
        await pool.query<{ starts: string; minutes: number; sync: string }>(
          `SELECT to_char(starts_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD HH24:MI') AS starts,
                  (extract(epoch FROM ends_at - starts_at) / 60)::int AS minutes, sync_state AS sync
             FROM calendar_events WHERE item_id = $1`,
          [moving.id],
        )
      ).rows[0]!;
      return `${row.starts} ${row.minutes} ${row.sync}`;
    })
    .toMatch(new RegExp(`^${next} 19:00 60 pending_(create|update)$`));
  await expect(column(next).getByRole("link", { name: /Déplacer \(e2e-14\)/ })).toBeVisible();

  // Une date d'une série ne bouge pas : la raison s'affiche, rien n'est écrit.
  const series = page.getByRole("link", { name: /Atelier hebdo \(e2e\)/ }).first();
  if (await series.count()) {
    const box = (await series.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + 80, { steps: 5 });
    await page.mouse.up();
    await expect(page.getByText(/SYLAS ne change jamais toute la série sans ton choix/)).toBeVisible();
  }

  // Refus du serveur (calendrier passé en lecture seule entre-temps) : message, et le bloc revient à sa place.
  await withTransaction(pool, async (client) => {
    await client.query(`INSERT INTO connectors (id, kind, label, enabled) VALUES ('e2e-14', 'demo-calendar', 'Agenda e2e-14', false)`);
    await syncCalendarList(
      client,
      "e2e-14",
      [{ url: "https://calendrier.example.test/e2e-14/", displayName: "Agenda e2e-14", color: null, ctag: null }],
      { writable: true, actor: "system" },
    );
  });
  const other = (await pool.query<{ id: string }>(`SELECT id FROM calendars WHERE display_name = 'Agenda e2e-14'`)).rows[0]!.id;
  await pool.query(`UPDATE calendars SET is_default = false WHERE id = $1`, [other]);
  const refused = await createLocalEvent(
    pool,
    { title: "Refusé (e2e-14)", startDate: day, startTime: "09:00", endTime: "09:30", calendarId: other },
    "owner",
  );
  await page.goto("/agenda");
  // La liste des chevauchements peut pousser la grille vers le bas : on l'amène en haut de l'écran.
  await page.locator(".week-body").evaluate((el) => el.scrollIntoView({ block: "start" }));
  await pool.query(`UPDATE calendars SET writable = false WHERE id = $1`, [other]);
  const refusedBlock = page.getByRole("link", { name: /Refusé \(e2e-14\)/ });
  const start = (await refusedBlock.boundingBox())!;
  // Le message s'affiche au-dessus de la grille et la décale : on compare la place DANS la colonne.
  const inColumn = async () => (await refusedBlock.boundingBox())!.y - (await column(day).boundingBox())!.y;
  const placeBefore = await inColumn();
  await page.mouse.move(start.x + start.width / 2, start.y + 6);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2, start.y + 6 + 80, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole("alert").filter({ hasText: "Ce calendrier est en lecture seule dans SYLAS." })).toBeVisible();
  await expect(column(day).locator(".slot-move")).toHaveCount(0);
  expect(await inColumn()).toBeCloseTo(placeBefore, 0);
  const unchanged = await pool.query<{ t: string }>(
    `SELECT to_char(starts_at AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS t FROM calendar_events WHERE item_id = $1`,
    [refused.id],
  );
  expect(unchanged.rows[0]!.t).toBe("09:00");

  // Lecture seule, une fois relue : le geste dit pourquoi le rendez-vous ne bouge pas.
  await page.goto("/agenda");
  // La liste des chevauchements peut pousser la grille vers le bas : on l'amène en haut de l'écran.
  await page.locator(".week-body").evaluate((el) => el.scrollIntoView({ block: "start" }));
  const locked = (await refusedBlock.boundingBox())!;
  await page.mouse.move(locked.x + locked.width / 2, locked.y + 6);
  await page.mouse.down();
  await page.mouse.move(locked.x + locked.width / 2, locked.y + 60, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByText("Calendrier en lecture seule : ce rendez-vous se déplace à sa source.")).toBeVisible();
  // Un simple clic ouvre toujours la fenêtre (sans déplacement).
  await refusedBlock.click();
  await expect(page.getByRole("dialog", { name: "Refusé (e2e-14)" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expectNoA11yViolations(page);

  await pool.query(`UPDATE calendars SET removed_at = now() WHERE id = $1`, [other]);
  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-14)%' AND archived_at IS NULL`);
});

test("plan 15 : chevauchement gardé pour une seule paire, réactivé, réévalué ; trois choix avant d'écrire ; flexible discret", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const monday = startOfWeek(today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const index = days.indexOf(today) <= 2 ? 5 : 1;
  const day = days[index]!;
  const salle = await createLocalEvent(pool, { title: "Salle (e2e-15)", startDate: day, startTime: "18:00", endTime: "19:00" }, "owner");
  await pool.query(`UPDATE items SET context_id = 'sport' WHERE id = $1`, [salle.id]);
  const garage = await createLocalEvent(
    pool,
    { title: "Appel garagiste (e2e-15)", startDate: day, startTime: "18:20", endTime: "18:25" },
    "owner",
  );
  const accepted = async () => Number((await pool.query<{ n: string }>(`SELECT count(*) AS n FROM overlap_acceptances`)).rows[0]!.n);
  const events = async () => Number((await pool.query<{ n: string }>(`SELECT count(*) AS n FROM calendar_events`)).rows[0]!.n);
  const before = await accepted();

  await page.goto("/agenda");
  const list = page.getByRole("region", { name: "Chevauchements de la semaine" });
  const pairRow = list.getByRole("listitem").filter({ hasText: "Appel garagiste (e2e-15)" }).filter({ hasText: "Salle (e2e-15)" });
  // La salle est une activité flexible : un avertissement discret.
  await expect(pairRow.first()).toHaveAttribute("data-flexible", "true");
  await pairRow
    .first()
    .getByRole("button", { name: /^Garder les deux cette fois/ })
    .click();
  await expect.poll(accepted).toBe(before + 1);
  const kept = list.locator("details.overlap-kept");
  await expect(kept.locator("summary")).toContainText("Chevauchements gardés");

  // Nouveau rendez-vous à 18 h 22 : il alerte encore, la paire gardée ne libère pas le créneau.
  const create = async (title: string, start: string, end: string) => {
    await page.getByRole("button", { name: "+ Nouvel événement" }).click();
    const win = page.getByRole("dialog");
    await win.getByLabel("Titre").fill(title);
    await win.getByLabel("Début", { exact: true }).fill(day);
    await win.getByLabel("Heure de début").fill(start);
    await win.getByLabel("Heure de fin").fill(end);
    await win.getByRole("button", { name: "Enregistrer" }).click();
    return win;
  };
  const countBefore = await events();
  let form = await create("Réunion (e2e-15)", "18:22", "18:40");
  const prompt = form.getByRole("group", { name: "Chevauchement" });
  await expect(prompt).toContainText("« Appel garagiste (e2e-15) » (18:20–18:25)");
  // La salle, flexible, ne bloque pas : elle n'est pas dans les trois choix.
  await expect(prompt).not.toContainText("Salle (e2e-15)");
  await expectNoA11yViolations(page);
  // « Annuler » : rien n'est écrit, la fenêtre se ferme.
  await prompt.getByRole("button", { name: "Annuler" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await events()).toBe(countBefore);
  // « Déplacer » : le choix se retire et l'heure de début reprend la main.
  form = await create("Réunion (e2e-15)", "18:22", "18:40");
  await form.getByRole("group", { name: "Chevauchement" }).getByRole("button", { name: "Déplacer" }).click();
  await expect(form.getByLabel("Heure de début")).toBeFocused();
  expect(await events()).toBe(countBefore);
  // « Garder les deux cette fois » : enregistré, et cette paire seulement est gardée.
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await form.getByRole("group", { name: "Chevauchement" }).getByRole("button", { name: "Garder les deux cette fois" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(events).toBe(countBefore + 1);
  await expect.poll(accepted).toBe(before + 2);

  // Réactiver l'alerte d'une paire gardée : elle revient dans la liste.
  await page.goto("/agenda");
  await kept.locator("summary").click();
  const keptRows = kept.getByRole("listitem");
  const keptCount = await keptRows.count();
  await keptRows
    .first()
    .getByRole("button", { name: /^Réactiver l'alerte/ })
    .click();
  await expect.poll(accepted).toBe(before + 2 - 1);
  await expect(kept.getByRole("listitem")).toHaveCount(keptCount - 1);

  // Réévalué : l'appel change d'heure, la paire gardée ne correspond plus et l'alerte revient.
  await runAction(pool, { kind: "owner" }, "calendar.event.update", {
    id: garage.id,
    patch: { allDay: false, startDate: day, startTime: "18:21", endDate: day, endTime: "18:26" },
  });
  await page.goto("/agenda");
  const active = list.locator(":scope > ul").getByRole("listitem");
  await expect(active.filter({ hasText: "Appel garagiste (e2e-15)" }).filter({ hasText: "Salle (e2e-15)" })).toHaveCount(1);

  // Glissé sur l'appel : les trois choix avant d'écrire ; « Annuler » laisse tout en place.
  const free = await createLocalEvent(pool, { title: "Libre (e2e-15)", startDate: day, startTime: "20:00", endTime: "20:30" }, "owner");
  await page.goto("/agenda");
  // La liste des chevauchements peut pousser la grille vers le bas : on l'amène en haut de l'écran.
  await page.locator(".week-body").evaluate((el) => el.scrollIntoView({ block: "start" }));
  const block = page.getByRole("link", { name: /Libre \(e2e-15\)/ });
  const box = (await block.boundingBox())!;
  const hour = (await page.locator(".week-col").nth(index).boundingBox())!.height / 18;
  await page.mouse.move(box.x + box.width / 2, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 5 - hour * 1.65, { steps: 8 });
  await page.mouse.up();
  const dragPrompt = page.getByRole("group", { name: "Chevauchement" });
  await expect(dragPrompt).toContainText("(e2e-15)");
  await dragPrompt.getByRole("button", { name: "Annuler" }).click();
  await expect(dragPrompt).toHaveCount(0);
  const stayed = await pool.query<{ t: string }>(
    `SELECT to_char(starts_at AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS t FROM calendar_events WHERE item_id = $1`,
    [free.id],
  );
  expect(stayed.rows[0]!.t).toBe("20:00");
  await expectNoA11yViolations(page);

  await pool.query(`DELETE FROM overlap_acceptances`);
  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-15)%' AND archived_at IS NULL`);
});

test("plan 16 : la proposition donne un créneau précis avec aperçu ; Déplacer revérifie au clic ; Laisser ignore ou accepte ; lecture seule, série, échec distant", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  // Demain : la proposition ne règle jamais un conflit passé, et le bloc montre les sept jours à partir d'aujourd'hui.
  const day: string | undefined = addDays(today, 1);
  const event = (title: string, start: string, end: string, calendarId?: string) =>
    createLocalEvent(pool, { title, startDate: day!, startTime: start, endTime: end, ...(calendarId ? { calendarId } : {}) }, "owner");
  const startOf = async (id: string) =>
    (
      await pool.query<{ d: string; t: string }>(
        `SELECT to_char(starts_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD') AS d, to_char(starts_at AT TIME ZONE 'Europe/Brussels', 'HH24:MI') AS t
           FROM calendar_events WHERE item_id = $1`,
        [id],
      )
    ).rows[0]!;
  const count = async (table: string) => Number((await pool.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`)).rows[0]!.n);
  const week = page.getByRole("region", { name: /^Les 7 prochains jours/ });
  const proposal = week.getByRole("group", { name: "Proposition de SYLAS" });
  // Le message reste sous la proposition, même quand elle disparaît au rafraîchissement.
  const feedback = week.locator(".week-suggestion-zone > p[role]");
  // La page ne propose que le premier conflit à venir : on ignore ceux des autres tests jusqu'au nôtre.
  const proposalFor = async (title: string) => {
    // Douze ne suffisaient plus un samedi soir : le jour visé est alors le dimanche, où s'accumulent les conflits des autres tests.
    for (let i = 0; i < 30; i++) {
      await page.goto("/");
      await expect(proposal).toBeVisible();
      if ((await proposal.textContent())?.includes(title)) return;
      await proposal.getByRole("button", { name: "Laisser" }).click();
      await proposal.getByRole("button", { name: "Ignorer cette proposition" }).click();
      await expect(feedback).toContainText("Proposition ignorée");
    }
    throw new Error(`aucune proposition pour ${title}`);
  };

  const demo = await event("Démo (e2e-16)", "15:00", "16:00");
  const call = await event("Appel (e2e-16)", "15:30", "16:00");
  await proposalFor("Appel (e2e-16)");
  await expect(proposal).toContainText("« Démo (e2e-16) » et « Appel (e2e-16) » se chevauchent à 15:30.");
  await expect(proposal).toContainText(/Déplacer « Appel \(e2e-16\) » à .*, \d{2}:\d{2} – \d{2}:\d{2}/);
  // Le conflit encadré et dit en toutes lettres ; l'aperçu en pointillés dans la colonne du créneau.
  const conflicted = week.locator("li[data-conflict]").filter({ hasText: "(e2e-16)" });
  await expect(conflicted).toHaveCount(2);
  await expect(conflicted.first()).toContainText("· conflit");
  const preview = week.locator(".week-preview");
  await expect(preview).toContainText("Appel (e2e-16)");
  const slot = async () => {
    const text = (await preview.textContent())!;
    const [, startTime] = /(\d{2}:\d{2}) – (\d{2}:\d{2})/.exec(text)!;
    const date = await week
      .locator(".week-grid > li")
      .filter({ has: page.locator(".week-preview") })
      .getAttribute("data-day");
    return { date: date!, startTime: startTime! };
  };
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoA11yViolations(page);
  // Données fictives des tests seulement : la capture accompagne la revue de l'étape.
  if (process.env.SYLAS_E2E_CAPTURES) await week.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan16-semaine-1440.png` });

  // Échec distant : le serveur ne répond pas, rien ne bouge et l'écran le dit.
  await page.route("**/api/calendar/events/**", (route) =>
    route.request().method() === "PATCH" ? route.fulfill({ status: 502, body: "Bad gateway" }) : route.continue(),
  );
  await proposal.getByRole("button", { name: "Déplacer" }).click();
  await expect(feedback).toContainText("Rien n'a changé.");
  await page.unroute("**/api/calendar/events/**");
  expect((await startOf(call.id)).t).toBe("15:30");

  // Revérification au clic : un rendez-vous est arrivé sur le créneau proposé depuis l'affichage.
  const target = await slot();
  const [h, m] = target.startTime.split(":").map(Number);
  const plus = (minutes: number) =>
    `${String(Math.floor((h! * 60 + m! + minutes) / 60)).padStart(2, "0")}:${String((m! + minutes) % 60).padStart(2, "0")}`;
  const intruder = await createLocalEvent(
    pool,
    { title: "Arrivé entre-temps (e2e-16)", startDate: target.date, startTime: target.startTime, endTime: plus(10) },
    "owner",
  );
  await proposal.getByRole("button", { name: "Déplacer" }).click();
  await expect(feedback).toContainText("Ce créneau n'est plus libre : « Arrivé entre-temps (e2e-16) »");
  expect((await startOf(call.id)).t).toBe("15:30");

  // Déplacer, une fois relu : le rendez-vous part au créneau montré, et le conflit disparaît.
  await proposalFor("Appel (e2e-16)");
  const chosen = await slot();
  expect(chosen).not.toEqual(target);
  await proposal.getByRole("button", { name: "Déplacer" }).click();
  await expect(feedback).toContainText("« Appel (e2e-16) » est déplacé");
  await expect.poll(() => startOf(call.id)).toEqual({ d: chosen.date, t: chosen.startTime });
  await page.goto("/");
  await expect(week.locator("li[data-conflict]").filter({ hasText: "Appel (e2e-16)" })).toHaveCount(0);

  // Laisser › Ignorer : la proposition s'en va, le chevauchement reste signalé.
  await event("Point (e2e-16)", "15:15", "15:45");
  await proposalFor("Point (e2e-16)");
  const dismissedBefore = await count("overlap_suggestion_dismissals");
  const acceptedBefore = await count("overlap_acceptances");
  await proposal.getByRole("button", { name: "Laisser" }).click();
  await expect(proposal.getByRole("button", { name: "Laisser" })).toHaveAttribute("aria-expanded", "true");
  await proposal.getByRole("button", { name: "Ignorer cette proposition" }).click();
  await expect(feedback).toContainText("le chevauchement reste signalé");
  await expect.poll(() => count("overlap_suggestion_dismissals")).toBe(dismissedBefore + 1);
  expect(await count("overlap_acceptances")).toBe(acceptedBefore);
  await page.goto("/");
  await expect(week.locator("li[data-conflict]").filter({ hasText: "Point (e2e-16)" })).toHaveCount(1);
  await expect(proposal.filter({ hasText: "Point (e2e-16)" })).toHaveCount(0);

  // Laisser › Accepter ce chevauchement : il n'est plus signalé du tout.
  await pool.query(`DELETE FROM overlap_suggestion_dismissals WHERE pair_key LIKE $1`, [`%${demo.id}%`]);
  await proposalFor("Point (e2e-16)");
  await proposal.getByRole("button", { name: "Laisser" }).click();
  await proposal.getByRole("button", { name: "Accepter ce chevauchement" }).click();
  await expect(feedback).toContainText("Chevauchement accepté");
  await expect.poll(() => count("overlap_acceptances")).toBe(acceptedBefore + 1);
  await page.goto("/");
  await expect(week.locator("li[data-conflict]").filter({ hasText: "Point (e2e-16)" })).toHaveCount(0);

  // Agenda en lecture seule, puis série récurrente : rien ne se déplace d'ici, et la raison est écrite.
  await withTransaction(pool, async (client) => {
    await client.query(`INSERT INTO connectors (id, kind, label, enabled) VALUES ('e2e-16', 'demo-calendar', 'Agenda e2e-16', false)`);
    await syncCalendarList(
      client,
      "e2e-16",
      [{ url: "https://calendrier.example.test/e2e-16/", displayName: "Agenda e2e-16", color: null, ctag: null }],
      { writable: true, actor: "system" },
    );
  });
  const other = (await pool.query<{ id: string }>(`SELECT id FROM calendars WHERE display_name = 'Agenda e2e-16'`)).rows[0]!.id;
  await pool.query(`UPDATE calendars SET is_default = false WHERE id = $1`, [other]);
  const a = await event("Club (e2e-16 lecture)", "17:00", "18:00", other);
  const b = await event("Visio (e2e-16 lecture)", "17:20", "17:40", other);
  await pool.query(`UPDATE calendars SET writable = false WHERE id = $1`, [other]);
  await proposalFor("(e2e-16 lecture)");
  await expect(proposal).toContainText("Rien à déplacer d'ici : leur calendrier est en lecture seule dans SYLAS.");
  await expect(proposal.getByRole("button", { name: "Déplacer" })).toHaveCount(0);
  await expect(week.locator(".week-preview")).toHaveCount(0);
  await pool.query(`UPDATE calendars SET writable = true WHERE id = $1`, [other]);
  await pool.query(`UPDATE calendar_events SET recurring = true WHERE item_id = ANY($1::uuid[])`, [[a.id, b.id]]);
  await proposalFor("(e2e-16 lecture)");
  await expect(proposal).toContainText("c'est une série récurrente");
  await expect(proposal.getByRole("button", { name: "Déplacer" })).toHaveCount(0);

  // Téléphone : la proposition et ses boutons tiennent dans l'écran, la semaine défile dans son cadre.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await proposal.scrollIntoViewIfNeeded();
  const box = (await proposal.getByRole("button", { name: "Laisser" }).boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(box.height).toBeGreaterThanOrEqual(36);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if (process.env.SYLAS_E2E_CAPTURES) await proposal.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan16-proposition-390.png` });
  await page.setViewportSize({ width: 1440, height: 1000 });

  await pool.query(`UPDATE calendars SET removed_at = now() WHERE id = $1`, [other]);
  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-16%' AND archived_at IS NULL`);
  await pool.query(`DELETE FROM overlap_acceptances WHERE pair_key LIKE $1`, [`%${demo.id}%`]);
  // Les propositions des autres tests, ignorées pour atteindre la nôtre, reviennent.
  await pool.query(`DELETE FROM overlap_suggestion_dismissals`);
  expect(intruder.id).toBeTruthy();
});

test("plan 17 : Hall of Fame en bandeau ; souvenir d'il y a un an souligné d'or ; fiche, ligne ou album ; deux ouvertures sans rechargement ; clavier, toucher, photo absente", async ({
  browser,
}) => {
  test.skip(today.endsWith("-02-29"), "le 29 février n'a pas d'anniversaire exact l'année d'avant");
  await page.setViewportSize({ width: 1440, height: 1000 });
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const memory = await runAction(pool, { kind: "owner" }, "hof.trophy.create", {
    title: "Souvenir d'essai (e2e-17)",
    category: "vie",
    earnedOn: yearAgo,
  });
  const line = await addBucketItem(pool, "Ligne d'essai (e2e-17)", "owner");
  await setBucketDone(pool, line, true, "owner", today);
  // Un voyage avec une photo connue : la route gardée la refuse ici (pas d'Immich), la carte garde un visuel neutre.
  const trip = await createTrip(pool, { title: "Escapade (e2e-17)", startsOn: today, endsOn: today }, "owner", today);
  const asset = "0b5e1c3a-1d2f-4e5a-8b6c-7d8e9f0a1b2c";
  await pool.query(`UPDATE trips SET cover_asset_id = $2 WHERE item_id = $1`, [trip, asset]);
  await pool.query(
    `INSERT INTO trip_photos (trip_id, asset_id, taken_at, local_day, video, favorite) VALUES ($1, $2, now(), $3, false, false)`,
    [trip, asset, today],
  );

  await page.goto("/");
  const band = page.getByRole("region", { name: /^Hall of Fame/ });
  await expect(band).toBeVisible();
  expect(await band.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(17, 24, 39)");
  const cards = band.getByRole("list", { name: "Souvenirs et trophées" }).getByRole("listitem");
  // Le souvenir d'il y a un an en premier, souligné d'or, étiquette dorée et légende blanche.
  const first = cards.first();
  await expect(first).toHaveAttribute("data-anniversary", "exact");
  await expect(first).toContainText("Il y a un an aujourd'hui");
  await expect(first).toContainText("Souvenir d'essai (e2e-17)");
  const firstLink = first.getByRole("link");
  expect(await firstLink.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe("rgb(252, 211, 77)");
  expect(await first.locator(".hall-label").evaluate((el) => getComputedStyle(el).color)).toBe("rgb(252, 211, 77)");
  expect(await first.locator(".hall-title").evaluate((el) => getComputedStyle(el).color)).toBe("rgb(255, 255, 255)");
  // Photo refusée par la route : visuel neutre, jamais d'image cassée.
  const tripCard = cards.filter({ hasText: "Escapade (e2e-17)" });
  // Les photos se chargent à l'approche de l'écran : on amène le bandeau.
  await band.scrollIntoViewIfNeeded();
  await expect(tripCard.locator(".hall-visual[data-failed]")).toContainText("Photo indisponible");
  await expect(tripCard.locator("img")).toHaveCount(0);
  await expect(tripCard).toContainText("1 photo");
  // Sans photo du tout : le visuel neutre, sans message.
  await expect(first.locator(".hall-visual:not([data-failed])")).toHaveCount(1);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await band.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan17-hall-1440.png` });

  // Clavier : le souvenir s'ouvre sur sa fiche précise, encadrée et focalisée ; retour à Aujourd'hui.
  await page.evaluate(() => ((window as unknown as { sansRechargement: boolean }).sansRechargement = true));
  await firstLink.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/hall-of-fame#trophee-${memory.id}$`));
  const target = page.locator(`#trophee-${memory.id}`);
  await expect(target).toHaveAttribute("data-target", "");
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
  await page.goBack();
  await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
  await expect(band).toBeVisible();

  // Seconde ouverture, sans rechargement : la ligne cochée de la bucket list, encadrée à son tour.
  await cards.filter({ hasText: "Ligne d'essai (e2e-17)" }).getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/hall-of-fame/bucket-list#ligne-${line}$`));
  await expect(page.locator(`#ligne-${line}`)).toHaveAttribute("data-target", "");
  expect(await page.evaluate(() => (window as unknown as { sansRechargement?: boolean }).sansRechargement)).toBe(true);
  await page.goBack();

  // Le voyage ouvre son album autorisé (les photos de sa fiche).
  await cards.filter({ hasText: "Escapade (e2e-17)" }).getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/voyages/${trip}#photos$`));
  await expect(page.getByRole("region", { name: /^Photos/ })).toBeInViewport();
  expect(await page.evaluate(() => (window as unknown as { sansRechargement?: boolean }).sansRechargement)).toBe(true);
  await page.goBack();

  // Tout le Hall of Fame.
  await band.getByRole("link", { name: "Tout le Hall of Fame" }).click();
  await expect(page.getByRole("heading", { name: "Hall of Fame", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);

  // Téléphone au doigt : la carte suivante dépasse du bord, la rangée glisse, un toucher ouvre la carte.
  const phone = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const mobile = await phone.newPage();
  await mobile.goto("/");
  const row = mobile.getByRole("list", { name: "Souvenirs et trophées" });
  await row.scrollIntoViewIfNeeded();
  const frame = (await row.boundingBox())!;
  const second = (await row.getByRole("listitem").nth(1).boundingBox())!;
  expect(second.x).toBeLessThan(frame.x + frame.width);
  expect(second.x + second.width).toBeGreaterThan(frame.x + frame.width);
  expect(await mobile.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await row.evaluate((el) => el.scrollBy({ left: 400 }));
  await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  if (process.env.SYLAS_E2E_CAPTURES)
    await mobile
      .getByRole("region", { name: /^Hall of Fame/ })
      .screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan17-hall-390.png` });
  await row.evaluate((el) => el.scrollTo({ left: 0 }));
  await row.getByRole("listitem").first().getByRole("link").tap();
  await expect(mobile).toHaveURL(new RegExp(`/hall-of-fame#trophee-${memory.id}$`));
  await phone.close();

  await runAction(pool, { kind: "owner" }, "hof.trophy.remove", { id: memory.id });
  await pool.query(`UPDATE items SET archived_at = now() WHERE id = ANY($1::uuid[])`, [[line, trip]]);
});

test("plan 18 : une fenêtre unique par l'adresse ; Échap, voile, historique, enchaînée, lien direct ; erreur et reprise, verrouillé, introuvable", async ({
  browser,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const parent = await createTask(pool, { title: "Dossier (e2e-18)", dueOn: addDays(today, 3) }, "owner");
  const child = await createTask(
    pool,
    { title: "Annexe (e2e-18)", parentTaskId: parent.id, dueOn: today, dueTime: "07:05", estimateMinutes: 20 },
    "owner",
  );
  const fiche = page.getByRole("dialog");
  const open = page.locator("dialog[open]");
  const feed = page.getByRole("region", { name: /Le fil de la journée/ });
  const row = feed.locator(".feed-row", { hasText: "Annexe (e2e-18)" });

  await page.goto("/?moment=journee");
  await row.scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => window.scrollY);
  await row.click();
  await expect(page).toHaveURL(new RegExp(`[?&]fiche=tache%3A${child.id}`));
  await expect(fiche).toHaveAccessibleName("Annexe (e2e-18)");
  // Badge en haut à gauche, croix à droite, titre puis date, détails, « Lié dans SYLAS », deux actions.
  await expect(fiche.locator(".fiche-tag")).toHaveText("Tâche");
  await expect(fiche.locator(".fiche-when")).toHaveText("Aujourd'hui, 07:05");
  await expect(fiche.locator(".fiche-facts")).toContainText("20 min");
  const links = fiche.getByRole("navigation", { name: "Lié dans SYLAS" });
  await expect(links.getByRole("link", { name: /Ouvrir la tâche/ })).toHaveAttribute("href", `/taches/${child.id}`);
  await expect(fiche.getByRole("button", { name: "Marquer faite" })).toBeVisible();
  await expect(fiche.getByRole("button", { name: "Reporter à demain" })).toBeVisible();
  await expect(links.getByRole("link", { name: /Travailler dessus/ })).toHaveAttribute("href", `/concentration?tache=${child.id}`);
  const close = fiche.getByRole("button", { name: "Fermer" });
  const [head, cross] = [await fiche.locator(".fiche-tag").boundingBox(), await close.boundingBox()];
  expect(cross!.x).toBeGreaterThan(head!.x + head!.width);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await fiche.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan18-fiche-1440.png` });

  // Échap : fermée, l'adresse revient, le focus retrouve la ligne, la page n'a pas bougé, aucun voile ne reste.
  await page.keyboard.press("Escape");
  await expect(open).toHaveCount(0);
  await expect(page).not.toHaveURL(/fiche=/);
  await expect(row).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  await row.click();
  await expect(fiche).toHaveAccessibleName("Annexe (e2e-18)");

  // Ouverture enchaînée : la tâche parente, puis « précédent » revient sur la première, puis ferme.
  await links.getByRole("button", { name: /Dossier \(e2e-18\)/ }).click();
  await expect(fiche).toHaveAccessibleName("Dossier (e2e-18)");
  await expect(page).toHaveURL(new RegExp(`fiche=tache%3A${parent.id}`));
  await page.goBack();
  await expect(fiche).toHaveAccessibleName("Annexe (e2e-18)");
  await page.goBack();
  await expect(open).toHaveCount(0);
  await expect(page).not.toHaveURL(/fiche=/);

  // Clic sur le voile : fermée, et la page répond aussitôt.
  await row.click();
  await expect(open).toHaveCount(1);
  await page.mouse.click(8, 500);
  await expect(open).toHaveCount(0);
  await row.click();
  await expect(open).toHaveCount(1);
  await close.click();
  await expect(open).toHaveCount(0);

  // Lien direct : la fiche s'ouvre au chargement ; la croix retire le paramètre sans quitter la page.
  await page.goto(`/?fiche=tache:${parent.id}`);
  await expect(fiche).toHaveAccessibleName("Dossier (e2e-18)");
  const length = await page.evaluate(() => history.length);
  await close.click();
  await expect(open).toHaveCount(0);
  await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
  expect(await page.evaluate(() => history.length)).toBe(length);

  // Erreur puis reprise : le contenu du fil reste lisible, « Réessayer » relit la fiche. Le service worker
  // voit passer les lectures : sans lui, Playwright peut simuler la panne.
  const offline = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: "block",
  });
  const cut = await offline.newPage();
  await cut.goto("/?moment=journee");
  await cut.route("**/api/aujourdhui/fiches/**", (route) => route.fulfill({ status: 503, body: "indisponible" }));
  const cutFiche = cut.getByRole("dialog");
  await cut
    .getByRole("region", { name: /Le fil de la journée/ })
    .locator(".feed-row", { hasText: "Annexe (e2e-18)" })
    .click();
  await expect(cutFiche.getByRole("alert")).toContainText("La fiche n'a pas pu être relue.");
  await expect(cutFiche).toHaveAccessibleName("Annexe (e2e-18)");
  await expect(cutFiche.getByRole("button", { name: "Marquer faite" })).toHaveCount(0);
  await cut.unroute("**/api/aujourdhui/fiches/**");
  await cutFiche.getByRole("button", { name: "Réessayer" }).click();
  await expect(cutFiche.getByRole("button", { name: "Marquer faite" })).toBeVisible();
  await expect(cutFiche.getByRole("alert")).toHaveCount(0);
  await offline.close();
  await page.goto("/?moment=journee");
  await row.click();

  // L'action principale écrit, ferme la fiche et rafraîchit le fil.
  await fiche.getByRole("button", { name: "Marquer faite" }).click();
  await expect(open).toHaveCount(0);
  await expect
    .poll(async () => (await pool.query<{ status: string }>(`SELECT status FROM tasks WHERE item_id = $1`, [child.id])).rows[0]?.status)
    .toBe("done");

  // Introuvable, puis verrouillé (module coupé) : la raison est écrite, sans « Réessayer ».
  await page.goto("/?fiche=mail:00000000-0000-4000-8000-000000000018");
  await expect(fiche.getByRole("alert")).toContainText("Cet élément n'existe plus");
  await expect(fiche.getByRole("button", { name: "Réessayer" })).toHaveCount(0);
  await setModuleEnabled(pool, "mails", false, "owner");
  try {
    await page.goto("/?fiche=mail:00000000-0000-4000-8000-000000000018");
    await expect(fiche.getByRole("alert")).toContainText("Verrouillé. Ce module est coupé dans Réglages.");
  } finally {
    await setModuleEnabled(pool, "mails", true, "owner");
  }

  // Téléphone : la fenêtre tient dans l'écran, ses actions comprises.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/?fiche=tache:${parent.id}`);
  const box = (await fiche.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await expect(fiche.getByRole("link", { name: /Ouvrir la tâche/ })).toBeInViewport();
  await expect(fiche.getByRole("button", { name: "Fermer" })).toBeInViewport();
  if (process.env.SYLAS_E2E_CAPTURES) await fiche.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan18-fiche-390.png` });
  await page.setViewportSize({ width: 1440, height: 1000 });

  await pool.query(`UPDATE items SET archived_at = now() WHERE id = ANY($1::uuid[])`, [[parent.id, child.id]]);
});

test("plan 19 : visio, anniversaire et voyage depuis leur source ; complètes puis partielles ; retour sans perte de contexte", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const fiche = page.getByRole("dialog");
  const open = page.locator("dialog[open]");

  // ── Visio, depuis le fil : invités, ordre du jour, rappel, note liée.
  const person = await createPerson(
    pool,
    {
      givenName: "Camille",
      familyName: "Visio (e2e-19)",
      emails: [{ label: "perso", value: "camille.e2e19@example.test" }],
      inICloud: false,
    },
    "owner",
  );
  const visio = await createLocalEvent(
    pool,
    {
      title: "Budget du club (e2e-19)",
      startDate: today,
      startTime: "23:30",
      endTime: "23:50",
      location: "https://visio.example.test/budget-e2e19",
      notes: "Budget 2027 et licences",
    },
    "owner",
  );
  await pool.query(`UPDATE calendar_events SET ics = replace(ics, 'END:VEVENT', $2) WHERE item_id = $1`, [
    visio.id,
    [
      "ATTENDEE:mailto:camille.e2e19@example.test",
      "ATTENDEE:mailto:yan.e2e19@example.test",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "DESCRIPTION:Rappel",
      "TRIGGER:-PT10M",
      "END:VALARM",
      "END:VEVENT",
    ].join("\r\n"),
  ]);
  const note = await createItem(pool, { kind: "note", title: "Notes budget (e2e-19)" }, "owner");
  await linkItems(pool, { fromItemId: note.id, toItemId: visio.id, relation: "prepares" }, "owner");
  const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
  // La clé déjà posée par les parcours d'avant (fausse API Claude) est remise telle quelle à la fin.
  const saved = (
    await pool.query<{ k: string | null; h: string | null }>(`SELECT api_key_encrypted AS k, api_key_hint AS h FROM ai_settings WHERE id`)
  ).rows[0];
  if ((await getAiSettings(pool, {})).keySource !== null) await setApiKey(pool, keyring, null, "owner");

  await page.goto("/?moment=journee");
  const row = page.getByRole("region", { name: /Le fil de la journée/ }).locator(".feed-row", { hasText: "Budget du club (e2e-19)" });
  await row.scrollIntoViewIfNeeded();
  await row.click();
  await expect(fiche).toHaveAccessibleName("Budget du club (e2e-19)");
  await expect(fiche.locator(".fiche-tag")).toHaveText("Visio");
  const facts = fiche.locator(".fiche-facts");
  await expect(facts).toContainText("visio.example.test (https://visio.example.test/budget-e2e19)");
  await expect(facts).toContainText("Camille Visio (e2e-19) + 1 autre invité");
  await expect(facts).toContainText("Budget 2027 et licences");
  await expect(facts).toContainText("10 minutes avant");
  const links = fiche.getByRole("navigation", { name: "Lié dans SYLAS" });
  await expect(links.getByRole("link", { name: /Note · Notes budget \(e2e-19\)/ })).toHaveAttribute("href", `/notes/${note.id}`);
  await expect(links.getByRole("link", { name: /Contact · Camille Visio/ })).toHaveAttribute("href", `/contacts/${person.id}`);
  // Le lien externe : https seulement, nouvel onglet, sans référent.
  const join = fiche.getByRole("link", { name: /Rejoindre la visio/ });
  await expect(join).toHaveAttribute("href", "https://visio.example.test/budget-e2e19");
  await expect(join).toHaveAttribute("rel", "noreferrer noopener");
  await expect(join).toHaveAttribute("target", "_blank");
  // Sans clé Claude : « Préparer avec SYLAS » est omis, et la raison est écrite.
  await expect(fiche.getByRole("link", { name: "Préparer avec SYLAS" })).toHaveCount(0);
  await expect(fiche.locator(".fiche-unavailable")).toContainText("« Préparer avec SYLAS » indisponible : pas encore de clé Claude");
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await fiche.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan19-visio.png` });

  // Avec une clé : la question part dans l'Assistant, prête à relire, sans le titre ni l'ordre du jour ; « précédent » rouvre la fiche.
  await setApiKey(pool, keyring, "sk-ant-e2e-19-00000000000000000000", "owner");
  await page.reload();
  await fiche.getByRole("link", { name: "Préparer avec SYLAS" }).click();
  await expect(page).toHaveURL(/\/assistant\?preparer=/);
  const question = page.getByRole("textbox").first();
  await expect(question).toHaveValue(/^Aide-moi à préparer mon rendez-vous d'aujourd'hui à 23:30/);
  await expect(question).not.toHaveValue(/Budget/);
  await page.goBack();
  await expect(fiche).toHaveAccessibleName("Budget du club (e2e-19)");
  await setApiKey(pool, keyring, null, "owner");

  // Visio partielle : un lien seul, rien d'inventé.
  const bare = await createLocalEvent(
    pool,
    {
      title: "Point rapide (e2e-19)",
      startDate: today,
      startTime: "23:40",
      endTime: "23:45",
      location: "https://visio.example.test/court",
    },
    "owner",
  );
  await page.goto(`/?fiche=evenement:${bare.id}`);
  await expect(fiche.locator(".fiche-facts dt")).toHaveText(["Lien", "Calendrier"]);

  // ── Anniversaire, depuis « À savoir » : complet, puis brouillon, puis rappel noté une seule fois.
  const [month, day] = [Number(today.slice(5, 7)), Number(today.slice(8, 10))];
  const sam = await createPerson(
    pool,
    {
      givenName: "Sam",
      familyName: "Anniv (e2e-19)",
      birthday: { month, day, year: Number(today.slice(0, 4)) - 31 },
      giftIdeas: "Livre de cuisine",
      customFields: [{ label: "Ville", value: "Ixelles" }],
      inICloud: false,
    },
    "owner",
  );
  await page.goto("/");
  const facts2 = page.getByRole("region", { name: "Aujourd'hui, à savoir" });
  await facts2.getByRole("button", { name: /Sam Anniv \(e2e-19\), 31 ans/ }).click();
  await expect(fiche).toHaveAccessibleName("Sam Anniv (e2e-19) a 31 ans");
  await expect(fiche.locator(".fiche-when")).toHaveText("Aujourd'hui");
  await expect(fiche.locator(".fiche-facts")).toContainText("Livre de cuisine");
  await expect(fiche.locator(".fiche-facts")).toContainText("Ixelles");
  await expect(fiche.getByRole("navigation", { name: "Lié dans SYLAS" }).getByRole("link", { name: /Fiche de Sam/ })).toHaveAttribute(
    "href",
    `/contacts/${sam.id}`,
  );
  await fiche.getByRole("button", { name: "Écrire un message" }).click();
  const message = fiche.getByRole("textbox", { name: "Message" });
  await expect(message).toHaveValue(/^Joyeux anniversaire Sam ! 31 ans/);
  await fiche.getByRole("button", { name: "Copier le texte" }).click();
  await expect(fiche.getByText("Texte copié. Rien n'est parti.")).toBeVisible();
  await fiche.getByRole("button", { name: "Retour à la fiche" }).click();
  const tasks = async () =>
    Number(
      (
        await pool.query<{ n: string }>(`SELECT count(*) AS n FROM items WHERE kind = 'task' AND title = $1`, [
          "Souhaiter l'anniversaire de Sam",
        ])
      ).rows[0]!.n,
    );
  const before = await tasks();
  await fiche.getByRole("button", { name: "Rappeler plus tard" }).click();
  await expect(fiche.getByText(/^Rappel noté pour /)).toBeVisible();
  await expect(fiche.getByRole("button", { name: "Rappeler plus tard" })).toHaveCount(0);
  await expect.poll(tasks).toBe(before + 1);
  await page.keyboard.press("Escape");
  await expect(open).toHaveCount(0);

  // Anniversaire partiel : sans année, l'âge n'apparaît nulle part.
  const later = addDays(today, 4);
  const lou = await createPerson(
    pool,
    {
      givenName: "Lou",
      familyName: "Anniv (e2e-19)",
      birthday: { month: Number(later.slice(5, 7)), day: Number(later.slice(8, 10)) },
      inICloud: false,
    },
    "owner",
  );
  await page.goto(`/?fiche=anniversaire:${lou.id}`);
  await expect(fiche).toHaveAccessibleName("Anniversaire de Lou Anniv (e2e-19)");
  await expect(fiche.locator(".fiche-facts")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  const box = (await fiche.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await expect(fiche.getByRole("button", { name: "Écrire un message" })).toBeInViewport();
  if (process.env.SYLAS_E2E_CAPTURES) await fiche.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan19-anniversaire-390.png` });
  await page.setViewportSize({ width: 1440, height: 1000 });

  // ── Voyage, dans Vacances seulement : deux fuseaux, checklist, retour ; billet absent ; Aujourd'hui renvoie vers Vacances.
  const start = addDays(today, 2);
  const trip = await createTrip(
    pool,
    { title: "Lisbonne (e2e-19)", destination: "Lisbonne", startsOn: start, endsOn: addDays(start, 3) },
    "owner",
    today,
  );
  await createTicket(
    pool,
    {
      title: "Vol Bruxelles → Lisbonne (e2e-19)",
      category: "flight",
      city: "Lisbonne",
      countryCode: "pt",
      startsOn: start,
      startsTime: "09:05",
      endsOn: start,
      endsTime: "11:50",
      tripId: trip,
    },
    "owner",
  );
  const empty = await createTrip(
    pool,
    { title: "Escapade sans billet (e2e-19)", startsOn: start, endsOn: addDays(start, 1) },
    "owner",
    today,
  );
  await page.goto("/voyages");
  await page.getByRole("button", { name: "Fiche du départ : Lisbonne (e2e-19)" }).click();
  await expect(fiche).toHaveAccessibleName("Départ : Lisbonne (e2e-19)");
  await expect(fiche.locator(".fiche-facts")).toContainText(
    "départ 09:05 (heure de Bruxelles) → arrivée 10:50 (heure de Lisbonne, 11:50 à Bruxelles)",
  );
  await expect(fiche.locator(".fiche-facts")).toContainText("Pas de mode absence prévu (rien ne se déclenche sans ta validation)");
  if (process.env.SYLAS_E2E_CAPTURES) await fiche.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan19-voyage.png` });
  await fiche.getByRole("link", { name: "Checklist" }).click();
  await expect(page).toHaveURL(new RegExp(`/voyages/${trip}#checklist$`));
  await page.goBack();
  await expect(fiche).toHaveAccessibleName("Départ : Lisbonne (e2e-19)");
  await page.goto(`/voyages/${empty}`);
  await page.getByRole("button", { name: "Fiche du départ" }).click();
  await expect(fiche.locator(".fiche-facts")).toContainText("Aucun billet de transport avec une heure");
  await page.goto(`/?fiche=voyage:${trip}`);
  await expect(fiche.getByText("Cette fiche ne se gère pas d'ici.")).toBeVisible();
  await expect(fiche.getByRole("link", { name: "Ouvrir Vacances" })).toHaveAttribute("href", "/voyages");
  await expect(fiche.getByRole("link", { name: "Checklist" })).toHaveCount(0);
  await expectNoA11yViolations(page);

  await pool.query(`UPDATE ai_settings SET api_key_encrypted = $1, api_key_hint = $2 WHERE id`, [saved?.k ?? null, saved?.h ?? null]);
  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-19)%' AND archived_at IS NULL`);
  await pool.query(`UPDATE items SET archived_at = now() WHERE kind = 'task' AND title = $1`, ["Souhaiter l'anniversaire de Sam"]);
});

test("plan 20 : prise, kiné et séance ; verrou Santé, détail masqué à l'expiration, créneau exact sans double prise", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
  const fiche = page.getByRole("dialog");
  const open = page.locator("dialog[open]");
  const feed = page.getByRole("region", { name: /Le fil de la journée/ });

  // ── Prise, depuis le fil.
  const treatment = await createTreatment(
    pool,
    keyring,
    { kind: "supplement", name: "Magnésium (e2e-20)", details: "pendant le repas", times: ["23:57"], stock: 6 },
    "owner",
    today,
  );
  const intakes = async () =>
    Number(
      (await pool.query<{ n: string }>(`SELECT count(*) AS n FROM health_intakes WHERE treatment_item_id = $1`, [treatment.id])).rows[0]!.n,
    );

  // Verrouillée (connexion de plus de 30 minutes) : des heures et des nombres, jamais un nom.
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '40 minutes'`);
  await page.goto("/?moment=soir");
  const slotRow = feed.locator(".feed-row", { hasText: "Prises de 23 h 57" });
  await slotRow.scrollIntoViewIfNeeded();
  await slotRow.click();
  await expect(fiche).toHaveAccessibleName(/^Prises de 23 h 57/);
  await expect(fiche.locator(".fiche-tag")).toHaveText("Prise");
  await expect(fiche.locator(".fiche-locked")).toContainText("après une reconfirmation de moins de 30 minutes");
  await expect(fiche.getByRole("button", { name: "Déverrouiller" })).toBeVisible();
  await expect(fiche).not.toContainText("Magnésium");
  await expect(fiche.locator(".fiche-facts")).toContainText("Aujourd'hui à 23 h 57");
  await expectNoA11yViolations(page);

  // Reconfirmée, presque à la fin des 30 minutes : le détail s'affiche, puis se masque seul, fenêtre ouverte.
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '30 minutes' + interval '8 seconds'`);
  await page.reload();
  await expect(fiche.locator(".fiche-facts")).toContainText("Magnésium (e2e-20)");
  await expect(fiche.locator(".fiche-facts")).toContainText("pendant le repas");
  if (process.env.SYLAS_E2E_CAPTURES) await fiche.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan20-prise-ouverte.png` });
  await expect(fiche.locator(".fiche-locked")).toContainText("la reconfirmation de 30 minutes a expiré", { timeout: 15_000 });
  await expect(fiche).not.toContainText("Magnésium");
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);

  // « C'est pris » pour CE créneau, un double appui ne note qu'une prise ; ensuite plus rien à noter.
  await page.reload();
  const before = await intakes();
  await fiche.getByRole("button", { name: "C'est pris" }).dblclick();
  await expect(open).toHaveCount(0);
  await expect.poll(intakes).toBe(before + 1);
  const slot = await pool.query<{ t: string }>(
    `SELECT to_char(slot_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD HH24:MI') AS t FROM health_intakes WHERE treatment_item_id = $1`,
    [treatment.id],
  );
  expect(slot.rows[0]!.t).toBe(`${today} 23:57`);
  await page.goto(`/?fiche=prises:${today}T23:57`);
  await expect(fiche.getByRole("button", { name: "C'est pris" })).toHaveCount(0);
  await expect(fiche.locator(".fiche-unavailable")).toContainText("tout ce créneau est déjà noté");

  // ── Kiné : adresse et itinéraire pour tous ; le motif seulement reconfirmé.
  const appointment = await createAppointment(
    pool,
    keyring,
    { date: today, time: "23:20", reason: "Épaule (e2e-20)", notes: "Douleur après le développé", calendarTitle: "Rendez-vous (e2e-20)" },
    "owner",
  );
  const eventId = (await pool.query<{ e: string }>(`SELECT event_item_id AS e FROM health_appointments WHERE item_id = $1`, [appointment]))
    .rows[0]!.e;
  await pool.query(`UPDATE calendar_events SET location = 'Rue de l''Exemple 12, Bruxelles' WHERE item_id = $1`, [eventId]);
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '40 minutes'`);
  await page.goto("/?moment=soir");
  const kine = feed.locator(".feed-row", { hasText: "Rendez-vous (e2e-20)" });
  await kine.scrollIntoViewIfNeeded();
  await kine.click();
  await expect(fiche.locator(".fiche-tag")).toHaveText("Santé");
  await expect(fiche.locator(".fiche-facts")).toContainText("Rue de l'Exemple 12, Bruxelles");
  await expect(fiche).not.toContainText("Épaule");
  await expect(fiche.getByRole("link", { name: /Itinéraire/ })).toHaveAttribute("href", /^https:\/\/maps\.apple\.com\/\?daddr=/);
  await expect(fiche.getByRole("link", { name: "Déplacer" })).toHaveAttribute("href", `/agenda/evenements/${eventId}`);
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.reload();
  await expect(fiche.locator(".fiche-facts")).toContainText("Épaule (e2e-20)");
  await expect(fiche.locator(".fiche-facts")).toContainText("Douleur après le développé");
  if (process.env.SYLAS_E2E_CAPTURES) await fiche.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan20-kine.png` });
  await page.keyboard.press("Escape");
  await expect(open).toHaveCount(0);

  // ── Séance du jour, par son adresse : tous les jours d'entraînement le temps du test, une séance dans la rotation.
  const settings = (await pool.query<{ w: number[] }>(`SELECT training_weekdays AS w FROM sport_settings`)).rows[0];
  await pool.query(`UPDATE sport_settings SET training_weekdays = '{1,2,3,4,5,6,7}'`);
  await runAction(pool, { kind: "owner" }, "sport.routine.create", { name: "Séance (e2e-20)", content: "Tractions, rowing" });
  await page.goto(`/?fiche=seance:${today}`);
  await expect(fiche.locator(".fiche-tag")).toHaveText("Séance");
  await expect(fiche.locator(".fiche-unavailable")).toContainText("« Déplacer » indisponible : la rotation suit tes jours d'entraînement");
  // Faite ou prévue : jamais « Démarrer » pour une séance déjà faite.
  if ((await fiche.getByRole("link", { name: "Démarrer la séance" }).count()) === 0)
    await expect(fiche.locator(".fiche-unavailable")).toContainText("la séance du jour est déjà faite");
  await expect(fiche.getByRole("navigation", { name: "Lié dans SYLAS" }).getByRole("link", { name: /Plan ·/ })).toHaveAttribute(
    "href",
    "/sport/plan#jours",
  );
  await pool.query(`UPDATE sport_settings SET training_weekdays = $1`, [settings?.w ?? []]);
  await pool.query(`UPDATE sport_routines SET archived_at = now() WHERE name = 'Séance (e2e-20)'`);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/?fiche=evenement:${eventId}`);
  const box = (await fiche.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1440, height: 1000 });

  await pool.query(`UPDATE items SET archived_at = now() WHERE id = ANY($1::uuid[])`, [[treatment.id, appointment, eventId]]);
});

test("plan 21 : colis, échéance et dossier depuis leur source ; complets puis partiels ; reçu et payée une seule fois, Reporter", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const fiche = page.getByRole("dialog");
  const open = page.locator("dialog[open]");
  const count = async (sql: string, values: unknown[] = []) => Number((await pool.query<{ n: string }>(sql, values)).rows[0]!.n);
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('e2e-21', 'gmail', 'Gmail e2e-21', false, '{"address":"alex@example.test","provider":"google"}')
     ON CONFLICT (id) DO NOTHING`,
  );
  const mail = async (key: string, subject: string, body: string, type: string, dueOn: string | null) => {
    const item = await createItem(pool, { kind: "mail", title: subject, source: "e2e-21", externalId: key }, "connector:e2e-21");
    await pool.query(
      `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, subject, body_text, attachments, received_at)
       VALUES ($1, 'e2e-21', $2, $2, 'inbox', 'Fournisseur Exemple', 'factures@example.test', $3, $4, '[]', now())`,
      [item.id, key, subject, body],
    );
    await pool.query(
      `INSERT INTO mail_triage (item_id, status, type, urgency, method, due_on, needs_reply) VALUES ($1, 'done', $2, 2, 'ai', $3, false)`,
      [item.id, type, dueOn],
    );
    return item.id;
  };

  // ── Échéance, depuis le fil : montant, compte, communication ; copier, puis « Marquer payée » d'un double clic = une fois.
  const bill = await mail(
    "e2e-21-f",
    "Facture salle (e2e-21)",
    "Montant à payer : 45,00 €\nÀ verser sur BE68 5390 0754 7034\nCommunication : +++123/4567/89002+++",
    "facture",
    today,
  );
  const feed = page.getByRole("region", { name: /Le fil de la journée/ });
  await page.goto("/?moment=journee");
  const billRow = feed.locator(".feed-row", { hasText: "Facture salle (e2e-21)" });
  await billRow.scrollIntoViewIfNeeded();
  await billRow.click();
  await expect(page).toHaveURL(new RegExp(`fiche=echeance%3A${bill}`));
  await expect(fiche).toHaveAccessibleName("Facture salle (e2e-21)");
  await expect(fiche.locator(".fiche-tag")).toHaveText("Échéance");
  const facts = fiche.locator(".fiche-facts");
  await expect(facts).toContainText("45,00");
  await expect(facts).toContainText("BE68 5390 0754 7034");
  await expect(facts).toContainText("+++123/4567/89002+++");
  await expect(fiche.getByRole("navigation", { name: "Lié dans SYLAS" }).getByRole("link", { name: /Mail reçu ·/ })).toHaveAttribute(
    "href",
    `/mails/${bill}`,
  );
  await fiche.getByRole("button", { name: "Copier la communication" }).click();
  await expect(fiche.getByText("Communication copiée : +++123/4567/89002+++")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("+++123/4567/89002+++");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await fiche.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan21-echeance.png` });
  const transactions = await count(`SELECT count(*) AS n FROM finance_transactions`);
  await fiche.getByRole("button", { name: "Marquer payée" }).dblclick();
  await expect(fiche.getByText("Facture notée payée dans SYLAS. Aucun virement n'est parti.")).toBeVisible();
  await expect(fiche.getByRole("button", { name: "Marquer payée" })).toHaveCount(0);
  await expect.poll(() => count(`SELECT count(*) AS n FROM mail_bill_payments WHERE mail_item_id = $1`, [bill])).toBe(1);
  expect(await count(`SELECT count(*) AS n FROM events WHERE type = 'mail.bill_paid' AND item_id = $1`, [bill])).toBe(1);
  expect(await count(`SELECT count(*) AS n FROM finance_transactions`)).toBe(transactions);
  await page.keyboard.press("Escape");
  await expect(open).toHaveCount(0);
  // Rangée : elle quitte le fil du jour.
  await page.reload();
  await expect(feed.locator(".feed-row", { hasText: "Facture salle (e2e-21)" })).toHaveCount(0);

  // Échéance partielle, depuis la liste des factures (hors du fil) ; « précédent » revient à la liste.
  const partial = await mail(
    "e2e-21-p",
    "Facture partielle (e2e-21)",
    "Votre facture est disponible dans votre espace client.",
    "facture",
    addDays(today, 5),
  );
  await page.goto("/mails?vue=factures");
  await page.getByRole("button", { name: /^Échéance .* : Facture partielle \(e2e-21\)$/ }).click();
  await expect(page).toHaveURL(new RegExp(`vue=factures.*fiche=echeance%3A${partial}`));
  await expect(fiche.locator(".fiche-facts")).toContainText("non précisé dans le mail");
  await expect(fiche.locator(".fiche-unavailable")).toContainText(
    "« Copier la communication » indisponible : le mail ne contient pas de communication structurée valide",
  );
  await expect(fiche.getByRole("button", { name: "Marquer payée" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.goBack();
  await expect(open).toHaveCount(0);
  await expect(page).toHaveURL(/\/mails\?vue=factures$/);

  // ── Colis complet, depuis « À savoir » (hors du fil) : suivi externe, puis « Marquer reçu » d'un double clic = une fois.
  const parcelOf = async (key: string, order: string, tracking: string | null, expectedOn: string) => {
    const source = await mail(key, `Commande ${order} (e2e-21)`, "Merci pour votre commande.", "commande", null);
    const parcel = await withTransaction(pool, (client) =>
      upsertParcelFromMail(
        client,
        {
          merchant: "Boutique Exemple",
          orderNumber: order,
          carrier: tracking ? "Transporteur Exemple" : null,
          trackingNumber: tracking ? "EX21" : null,
          trackingUrl: tracking,
          status: "shipped",
          orderedOn: today,
          expectedOn,
          deliveredOn: null,
        },
        { itemId: source, contextId: null, receivedOn: today },
        "owner",
      ),
    );
    return parcel!.itemId;
  };
  const parcel = await parcelOf("e2e-21-c", "E2E-21-C", "https://suivi.example.test/EX21", today);
  const parcelTitle = (await pool.query<{ t: string }>(`SELECT title AS t FROM items WHERE id = $1`, [parcel])).rows[0]!.t;
  await page.goto("/");
  const knows = page.locator(".facts-list");
  const openParcel = knows.getByRole("button", { name: new RegExp(`^Ouvrir : ${parcelTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });
  if ((await openParcel.count()) > 0) await openParcel.click();
  // « À savoir » n'en montre que trois : sinon, la fenêtre s'ouvre par son adresse.
  else await page.goto(`/?fiche=colis:${parcel}`);
  await expect(fiche.locator(".fiche-tag")).toHaveText("Colis");
  await expect(fiche.locator(".fiche-facts")).toContainText("Transporteur Exemple");
  await expect(fiche.locator(".fiche-facts")).toContainText("EX21");
  const follow = fiche.getByRole("link", { name: /Suivre le colis/ });
  await expect(follow).toHaveAttribute("href", "https://suivi.example.test/EX21");
  await expect(follow).toHaveAttribute("target", "_blank");
  await expect(fiche.getByRole("navigation", { name: "Lié dans SYLAS" }).getByRole("link", { name: /Commande E2E-21-C/ })).toBeVisible();
  if (process.env.SYLAS_E2E_CAPTURES) await fiche.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan21-colis.png` });
  const delivered = () =>
    count(`SELECT count(*) AS n FROM events WHERE type = 'parcel.updated' AND item_id = $1 AND payload->>'status' = 'delivered'`, [parcel]);
  await fiche.getByRole("button", { name: "Marquer reçu" }).dblclick();
  await expect(open).toHaveCount(0);
  await expect.poll(delivered).toBe(1);
  await page.goto(`/?fiche=colis:${parcel}`);
  await expect(fiche.locator(".fiche-unavailable")).toContainText("« Marquer reçu » indisponible : déjà reçu le ");
  await expect(fiche.getByRole("button", { name: "Marquer reçu" })).toHaveCount(0);
  expect(await delivered()).toBe(1);
  await page.keyboard.press("Escape");

  // Colis sans suivi, depuis « Colis suivis » des mails : « Marquer reçu » passe en action principale.
  const bare = await parcelOf("e2e-21-s", "E2E-21-S", null, addDays(today, 2));
  const bareTitle = (await pool.query<{ t: string }>(`SELECT title AS t FROM items WHERE id = $1`, [bare])).rows[0]!.t;
  await page.goto("/mails?vue=commandes");
  await page.getByRole("button", { name: `Fenêtre du colis : ${bareTitle}` }).click();
  await expect(fiche.locator(".fiche-unavailable")).toContainText("« Suivre le colis » indisponible : aucun lien de suivi");
  await expect(fiche.locator(".fiche-actions .btn.primary")).toHaveText("Marquer reçu");
  await page.goBack();
  await expect(open).toHaveCount(0);
  await expect(page).toHaveURL(/\/mails\?vue=commandes$/);

  // ── Dossier, depuis une tâche du fil (ouverture enchaînée) : Reporter la bonne tâche, puis Commencer depuis les projets.
  const project = await createProject(
    pool,
    { title: "Subside (e2e-21)", contextId: "tigerstorm", filingOn: addDays(today, 20), requestedEur: 8000 },
    "owner",
  );
  const first = await createTask(
    pool,
    { title: "Rédiger le budget (e2e-21)", projectId: project.id, dueOn: today, dueTime: "07:10" },
    "owner",
  );
  const second = await createTask(pool, { title: "Relire le dossier (e2e-21)", projectId: project.id, dueOn: addDays(today, 3) }, "owner");
  await page.goto("/?moment=journee");
  const taskRow = feed.locator(".feed-row", { hasText: "Rédiger le budget (e2e-21)" });
  await taskRow.scrollIntoViewIfNeeded();
  await taskRow.click();
  await fiche
    .getByRole("navigation", { name: "Lié dans SYLAS" })
    .getByRole("button", { name: /Subside \(e2e-21\)/ })
    .click();
  await expect(page).toHaveURL(new RegExp(`fiche=projet%3A${project.id}`));
  await expect(fiche.locator(".fiche-tag")).toHaveText("Projet");
  await expect(fiche.locator(".fiche-when")).toContainText("dans 20 jours");
  await expect(fiche.locator(".fiche-facts")).toContainText("Tigerstorm");
  await expect(fiche.locator(".fiche-facts")).toContainText("2 sur 2 · Rédiger le budget (e2e-21)");
  await expect(fiche.locator(".fiche-facts")).toContainText(/8\s000,00\s€/);
  await expect(fiche.getByRole("link", { name: "Commencer" })).toHaveAttribute("href", `/concentration?tache=${first.id}`);
  await fiche.getByRole("button", { name: "Reporter" }).click();
  await fiche.getByLabel("Nouvelle date pour « Rédiger le budget (e2e-21) »").fill(addDays(today, 6));
  await fiche.locator("form").getByRole("button", { name: "Reporter" }).click();
  // Ouverte depuis la tâche, la fenêtre du projet se ferme sur la tâche, relue avec sa nouvelle date.
  await expect(fiche).toHaveAccessibleName("Rédiger le budget (e2e-21)");
  await expect(page).toHaveURL(new RegExp(`fiche=tache%3A${first.id}`));
  await expect(fiche.locator(".fiche-when")).not.toContainText("Aujourd'hui");
  await page.keyboard.press("Escape");
  await expect(open).toHaveCount(0);
  await expect
    .poll(async () => (await pool.query<{ d: string }>(`SELECT due_on::text AS d FROM tasks WHERE item_id = $1`, [first.id])).rows[0]!.d)
    .toBe(addDays(today, 6));
  expect((await pool.query<{ d: string }>(`SELECT due_on::text AS d FROM tasks WHERE item_id = $1`, [second.id])).rows[0]!.d).toBe(
    addDays(today, 3),
  );

  await page.goto("/taches/projets");
  await page.getByRole("button", { name: "Fenêtre du projet : Subside (e2e-21)" }).click();
  // La bonne tâche est maintenant la plus proche : « Relire le dossier ».
  const start = fiche.getByRole("link", { name: "Commencer" });
  await expect(start).toHaveAttribute("href", `/concentration?tache=${second.id}`);
  await expectNoA11yViolations(page);
  await start.click();
  await expect(page).toHaveURL(new RegExp(`/concentration\\?tache=${second.id}`));
  // « précédent » : la liste des projets, fenêtre rouverte.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/taches/projets\\?fiche=projet%3A${project.id}`));
  await expect(fiche).toHaveAccessibleName("Subside (e2e-21)");
  await page.keyboard.press("Escape");

  // Dossier partiel, à 390 px : ni date, ni montant, ni tâche ; les deux actions omises avec leur raison.
  const empty = await createProject(pool, { title: "Chariot (e2e-21)" }, "owner");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/taches/projets?fiche=projet:${empty.id}`);
  await expect(fiche.locator(".fiche-when")).toHaveText("Pas de date de dépôt notée");
  await expect(fiche.locator(".fiche-unavailable")).toContainText("« Commencer » indisponible : aucune tâche restante dans ce projet");
  const box = (await fiche.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await expect(fiche.locator(".fiche-unavailable")).toBeInViewport();
  if (process.env.SYLAS_E2E_CAPTURES) await fiche.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan21-projet-390.png` });
  await page.setViewportSize({ width: 1440, height: 1000 });

  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-21)%' AND archived_at IS NULL`);
  await pool.query(`UPDATE items SET archived_at = now() WHERE id = ANY($1::uuid[])`, [[parcel, bare]]);
});

test("plan 22 : tâche, mail et lot à valider depuis leur source ; occurrence reportée seule, tâche liée créée une fois, périmètre avant confirmation, échecs seuls relancés", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const fiche = page.getByRole("dialog");
  const open = page.locator("dialog[open]");
  const links = fiche.getByRole("navigation", { name: "Lié dans SYLAS" });
  const count = async (sql: string, values: unknown[] = []) => Number((await pool.query<{ n: string }>(sql, values)).rows[0]!.n);
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, status, config) VALUES
       ('e2e-22', 'gmail', 'Gmail e2e-22', true, 'ok', '{"address":"alex@example.test","provider":"google"}'),
       ('e2e-22-actual', 'actual-budget', 'Budget e2e-22', true, 'ok', '{"budgetName":"Budget (e2e-22)"}')
     ON CONFLICT (id) DO NOTHING`,
  );
  const mail = async (key: string, subject: string, body: string, options: Record<string, unknown> = {}) => {
    const item = await createItem(
      pool,
      { kind: "mail", title: subject, source: "e2e-22", externalId: key, contextId: (options.contextId as string) ?? null },
      "connector:e2e-22",
    );
    await pool.query(
      `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, subject, body_text, attachments, received_at)
       VALUES ($1, 'e2e-22', $2, $2, 'inbox', 'Camille Exemple', 'camille@example.test', $3, $4, $5, now())`,
      [item.id, key, subject, body, JSON.stringify(options.attachments ?? [])],
    );
    await pool.query(
      `INSERT INTO mail_triage (item_id, status, type, urgency, method, summary, due_on, needs_reply) VALUES ($1, 'done', $2, $3, 'ai', $4, $5, $6)`,
      [
        item.id,
        options.type ?? "action",
        options.urgency ?? 2,
        options.summary ?? null,
        options.dueOn ?? null,
        options.needsReply ?? false,
      ],
    );
    return item.id;
  };

  // ── Tâche répétée, depuis le fil : montant et facture du mail d'origine ; « Reporter à demain » ne déplace que cette fois.
  const bill = await mail("e2e-22-f", "Facture électricité (e2e-22)", "Montant à payer : 98,00 €\nCommunication : +++123/4567/89002+++", {
    type: "facture",
    dueOn: addDays(today, 6),
  });
  const task = await createTask(
    pool,
    { title: "Payer l'électricité (e2e-22)", dueOn: today, dueTime: "07:20", contextId: "perso", recurrence: "FREQ=MONTHLY" },
    "owner",
  );
  await linkItems(pool, { fromItemId: task.id, toItemId: bill, relation: "created_from" }, "owner");
  const feed = page.getByRole("region", { name: /Le fil de la journée/ });
  await page.goto("/?moment=journee");
  const row = feed.locator(".feed-row", { hasText: "Payer l'électricité (e2e-22)" });
  await row.scrollIntoViewIfNeeded();
  await row.click();
  await expect(fiche).toHaveAccessibleName("Payer l'électricité (e2e-22)");
  const facts = fiche.locator(".fiche-facts");
  await expect(facts).toContainText("98,00");
  await expect(facts).toContainText("par toi, depuis le mail « Facture électricité (e2e-22) »");
  await expect(facts).toContainText("chaque mois");
  await expect(fiche.locator(".fiche-actions .btn.primary")).toHaveText("Marquer faite");
  // La facture s'ouvre dans sa fenêtre, « précédent » revient à la tâche.
  await links.getByRole("button", { name: /Facture · Facture électricité/ }).click();
  await expect(fiche.locator(".fiche-tag")).toHaveText("Échéance");
  await page.goBack();
  await expect(fiche).toHaveAccessibleName("Payer l'électricité (e2e-22)");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await fiche.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan22-tache.png` });
  await fiche.getByRole("button", { name: "Reporter à demain" }).click();
  await expect(open).toHaveCount(0);
  await expect
    .poll(
      async () =>
        (
          await pool.query<{ d: string; s: string }>(`SELECT due_on::text AS d, series_due_on::text AS s FROM tasks WHERE item_id = $1`, [
            task.id,
          ])
        ).rows[0],
    )
    .toEqual({ d: addDays(today, 1), s: today });
  await expect(feed.locator(".feed-row", { hasText: "Payer l'électricité (e2e-22)" })).toHaveCount(0);

  // Tâche partielle, depuis « À traiter » (hors du fil) : sans date, sans montant ni répétition.
  await createTask(pool, { title: "Attendre le devis (e2e-22)", status: "waiting", waitingFor: "le plombier" }, "owner");
  await page.goto("/");
  const waiting = page.getByRole("region", { name: /^À traiter/ });
  await waiting.getByRole("button", { name: "Attendre le devis (e2e-22)", exact: true }).click();
  await expect(fiche.locator(".fiche-when")).toHaveText("Sans date");
  await expect(facts).not.toContainText("Répétition");
  await expect(facts).toContainText("le plombier");
  await page.keyboard.press("Escape");
  await expect(open).toHaveCount(0);

  // ── Mail complet, depuis « À traiter » : priorité, pièce jointe, réponse prête, projet ; la tâche liée d'un double clic = une.
  const reply = await mail("e2e-22-m", "Feuille de match à renvoyer (e2e-22)", "Bonjour, la feuille en pièce jointe.", {
    urgency: 4,
    needsReply: true,
    contextId: "tigerstorm",
    dueOn: addDays(today, 2),
    summary: "Renvoyer la feuille de match signée (e2e-22)",
    attachments: [{ id: "pj", filename: "Feuille-de-match.pdf", mimeType: "application/pdf", size: 20480, inline: false }],
  });
  await pool.query(
    `INSERT INTO mail_drafts (mail_item_id, to_addresses, subject, body, ai_generated, message_id_header)
     VALUES ($1, '[{"name":null,"address":"camille@example.test"}]', 'Re: Feuille', 'Voici la feuille signée.', true, '<e2e-22@example.test>')`,
    [reply],
  );
  const sent: string[] = [];
  const watch = (request: import("@playwright/test").Request) => {
    if (request.method() !== "GET" && /\/send|\/archive/.test(request.url())) sent.push(request.url());
  };
  page.on("request", watch);
  await page.reload();
  await waiting.getByRole("button", { name: "Feuille de match à renvoyer (e2e-22)", exact: true }).click();
  await expect(fiche.locator(".fiche-when")).toContainText("critique");
  await expect(facts).toContainText("Feuille-de-match.pdf");
  await expect(facts).toContainText("oui, à relire (préparée par SYLAS)");
  await expect(fiche.getByRole("link", { name: "Relire la réponse" })).toHaveAttribute("href", `/mails/${reply}#reponse`);
  await expect(links.getByRole("link", { name: /Projet · Tigerstorm/ })).toHaveAttribute("href", "/projets/tigerstorm");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await fiche.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan22-mail.png` });
  const created = () => count(`SELECT count(*) AS n FROM item_links WHERE to_item_id = $1 AND relation = 'created_from'`, [reply]);
  await links.getByRole("button", { name: /Créer « Renvoyer la feuille de match signée \(e2e-22\) »/ }).dblclick();
  await expect(links.getByRole("button", { name: /Tâche · Renvoyer la feuille de match signée \(e2e-22\)/ })).toBeVisible();
  await expect(
    fiche.getByText(/^Tâche créée : « Renvoyer la feuille de match signée \(e2e-22\) »\.$|^La tâche existait déjà/),
  ).toBeVisible();
  expect(await created()).toBe(1);
  page.off("request", watch);
  expect(sent).toEqual([]);
  await page.keyboard.press("Escape");

  // Mail partiel, depuis la liste des mails (« Aperçu ») : pièce jointe indisponible, pas de réponse à relire ; « précédent » revient à la liste.
  const info = await mail("e2e-22-p", "Info sans réponse (e2e-22)", "Pour info.", {
    urgency: 3,
    attachments: [{ id: "pj2", filename: "Annexe.pdf", mimeType: "application/pdf", size: 1024, inline: false }],
  });
  await pool.query(`UPDATE mail_messages SET removed_remotely_at = now() WHERE item_id = $1`, [info]);
  await page.goto("/mails");
  // V7 M6 : les gestes rapides d'une ligne apparaissent au survol ou au focus.
  await page.locator(".conv-row").filter({ hasText: "Info sans réponse (e2e-22)" }).hover();
  await page.getByRole("button", { name: "Aperçu : Info sans réponse (e2e-22)" }).click();
  await expect(facts).toContainText("Annexe.pdf · indisponible : supprimée chez le fournisseur");
  await expect(fiche.locator(".fiche-unavailable")).toContainText("« Relire la réponse » indisponible : ce mail n'attend pas de réponse");
  await expect(fiche.getByRole("link", { name: "Ouvrir le mail" })).toHaveAttribute("href", `/mails/${info}`);
  await page.goBack();
  await expect(open).toHaveCount(0);
  await expect(page).toHaveURL(/\/mails$/);

  // ── À valider, depuis la carte « À valider » : le périmètre et l'incertain avant confirmation, puis seuls les échecs relancés.
  await pool.query(
    `INSERT INTO finance_accounts (connector_id, remote_id, name) VALUES ('e2e-22-actual', 'compte', 'Compte (e2e-22)') ON CONFLICT DO NOTHING`,
  );
  await pool.query(
    `INSERT INTO finance_categories (connector_id, remote_id, name, group_name) VALUES ('e2e-22-actual', 'courses', 'Courses', 'Vie'), ('e2e-22-actual', 'transport', 'Transport', 'Vie')
     ON CONFLICT DO NOTHING`,
  );
  const proposal = async (key: string, label: string, cents: number, category: string, confidence: number) => {
    const item = await createItem(
      pool,
      { kind: "transaction", title: label, source: "e2e-22-actual", externalId: key },
      "connector:e2e-22-actual",
    );
    await pool.query(
      `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, fingerprint,
                                         suggestion_status, suggested_category_remote_id, suggestion_confidence, suggested_at)
       VALUES ($1, 'e2e-22-actual', $2, 'compte', $3, $4, $5, $2, 'proposed', $6, $7, now())`,
      [item.id, key, today, cents, label, category, confidence],
    );
    return item.id;
  };
  const sure = await proposal("e2e-22-1", "Supermarché (e2e-22)", -4520, "courses", 0.97);
  const changed = await proposal("e2e-22-2", "Boulangerie (e2e-22)", -420, "courses", 0.95);
  const unsure = await proposal("e2e-22-3", "Paiement Exemple (e2e-22)", -1500, "transport", 0.62);
  await page.goto("/");
  await page
    .getByRole("region", { name: /^À valider/ })
    .getByRole("button", { name: /^Classer \d+ transactions? proposées? par Claude$/ })
    .click();
  await expect(page).toHaveURL(/fiche=valider%3Aclassement/);
  await expect(fiche.locator(".fiche-tag")).toHaveText("À valider");
  await expect(facts).toContainText("Budget (e2e-22)");
  await expect(facts).toContainText("« Paiement Exemple (e2e-22) »");
  await expect(fiche.getByRole("link", { name: "Voir une par une" })).toHaveAttribute("href", "/finances/transactions?vue=a-classer");
  await fiche.getByRole("button", { name: "Tout valider" }).click();
  const scope = fiche.getByRole("group", { name: "Avant de confirmer" });
  await expect(scope).toContainText("à regarder : ");
  await expect(scope).toContainText("« Paiement Exemple (e2e-22) »");
  // Rien n'est parti avant la confirmation.
  const status = async (id: string) =>
    (await pool.query<{ s: string }>(`SELECT suggestion_status AS s FROM finance_transactions WHERE item_id = $1`, [id])).rows[0]!.s;
  expect(await status(sure)).toBe("proposed");
  await page.setViewportSize({ width: 390, height: 844 });
  const box = (await fiche.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  if (process.env.SYLAS_E2E_CAPTURES) await fiche.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan22-valider-390.png` });
  await page.setViewportSize({ width: 1440, height: 1000 });
  // Écartée entre-temps : un échec, pas une panne ; les autres passent.
  await pool.query(`UPDATE finance_transactions SET suggestion_status = 'rejected' WHERE item_id = $1`, [changed]);
  await scope.getByRole("button", { name: /^Valider les \d+$/ }).click();
  await expect(fiche.getByText(/catégories validées ; 1 échec/)).toBeVisible();
  expect([await status(sure), await status(unsure), await status(changed)]).toEqual(["accepted", "accepted", "rejected"]);
  await page.keyboard.press("Escape");

  // Une écriture vers Actual abandonnée : la fenêtre, ouverte depuis Finances, ne relance qu'elle.
  await pool.query(
    `UPDATE finance_category_outbox SET status = 'failed', attempts = 10, last_error = 'Actual injoignable', done_at = now()
      WHERE transaction_item_id = $1 AND status = 'pending'`,
    [unsure],
  );
  await page.goto("/finances");
  await page.getByRole("button", { name: "Valider les propositions de Claude" }).click();
  await expect(facts).toContainText("« Paiement Exemple (e2e-22) » — Actual ne répondait pas");
  await fiche.getByRole("button", { name: "Réessayer les échecs" }).click();
  await expect(fiche.getByText(/écritures? relancées? vers Actual\./)).toBeVisible();
  await expect
    .poll(() => count(`SELECT count(*) AS n FROM finance_category_outbox WHERE transaction_item_id = $1 AND status = 'pending'`, [unsure]))
    .toBe(1);
  expect(
    await count(`SELECT count(*) AS n FROM finance_category_outbox WHERE transaction_item_id = $1 AND status = 'pending'`, [sure]),
  ).toBe(1);
  await page.keyboard.press("Escape");

  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-22)%' AND archived_at IS NULL`);
  // Les comptes d'essai partent avec leurs mails et leurs écritures : rien ne reste en attente pour la suite.
  await pool.query(`DELETE FROM connectors WHERE id IN ('e2e-22', 'e2e-22-actual')`);
});

test("plan 23 : historique mesuré (fait, à moitié, manqué, mesure absente, à venir), trois graphes avec unités ; jauge et saisie sur Aujourd'hui ; Apple Santé après reconfirmation", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const yesterday = addDays(today, -1);
  const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
  await pool.query(`UPDATE habits SET archived_at = now() WHERE name LIKE '%(e2e-23)%' AND archived_at IS NULL`);
  const reading = await createHabit(
    pool,
    { name: "Lecture (e2e-23)", frequency: "daily", measure: { kind: "pages", target: 10 } },
    "owner",
  );
  const screen = await createHabit(
    pool,
    { name: "Écran (e2e-23)", frequency: "daily", measure: { kind: "bedtime", target: "23:00" } },
    "owner",
  );
  const meditation = await createHabit(
    pool,
    { name: "Méditation (e2e-23)", frequency: "daily", measure: { kind: "minutes", target: 5, source: "apple_sante" } },
    "owner",
  );
  // Les nouvelles habitudes passent en tête : l'historique les montre dans ses trois graphes.
  await pool.query(`UPDATE habits SET position = -3 WHERE id = $1`, [reading]);
  await pool.query(`UPDATE habits SET position = -2 WHERE id = $1`, [screen]);
  await pool.query(`UPDATE habits SET position = -1 WHERE id = $1`, [meditation]);
  await setHabitMeasure(pool, reading, { day: today, value: 5 }, "owner", today);
  await setHabitMeasure(pool, reading, { day: yesterday, value: 12 }, "owner", today);
  await setHabitMeasure(pool, reading, { day: addDays(today, -2), value: 0 }, "owner", today);
  await saveDailyMetrics(pool, keyring, [{ kind: "mindful", day: today, value: 6 }]);

  // Aujourd'hui : jauge et quantité par ligne ; le dernier écran se note pour hier soir, à 00 h 15.
  await page.goto("/");
  const habits = page.getByRole("region", { name: /Habitudes du jour/ });
  const readingRow = habits.getByRole("listitem").filter({ hasText: "Lecture (e2e-23)" });
  await expect(readingRow.getByText("5 / 10 pages")).toBeVisible();
  await expect(readingRow.locator("meter")).toHaveAttribute("value", "5");
  const screenRow = habits.getByRole("listitem").filter({ hasText: "Écran (e2e-23)" });
  await expect(screenRow.getByText("Hier soir : pas noté")).toBeVisible();
  await screenRow.getByRole("button", { name: "Noter Écran (e2e-23)" }).click();
  await screenRow.getByLabel("Dernier écran hier soir").fill("00:15");
  await screenRow.getByRole("button", { name: "Enregistrer" }).click();
  await expect(screenRow.getByText("Hier soir : 00 h 15 · trop tard")).toBeVisible();
  // Apple Santé : pas de minutes sur Aujourd'hui.
  await expect(habits.getByRole("listitem").filter({ hasText: "Méditation (e2e-23)" }).locator("meter")).toHaveCount(0);
  if (process.env.SYLAS_E2E_CAPTURES) await habits.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan23-aujourdhui-1440.png` });
  // Le ruban du haut reste collé en défilant : axe compterait comme masqué ce qui passe dessous (« Ouvrir » du hub, en CI).
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoA11yViolations(page);

  // L'historique sans reconfirmation : la méditation est en « mesure absente », ses minutes masquées.
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '40 minutes'`);
  await page.goto("/journal/historique");
  await expect(page.getByRole("heading", { level: 1, name: "Habitudes · les 14 derniers jours" })).toBeVisible();
  const grid = page.getByRole("table", { name: /14 jours/ });
  const row = (name: string) => grid.getByRole("row").filter({ hasText: name });
  const cells = row("Lecture (e2e-23)").getByRole("cell");
  await expect(cells.nth(13)).toHaveAttribute("data-state", "partial");
  await expect(cells.nth(12)).toHaveAttribute("data-state", "done");
  await expect(cells.nth(11)).toHaveAttribute("data-state", "missed");
  await expect(cells.nth(10)).toHaveAttribute("data-state", "absent");
  await expect(cells.nth(13)).toContainText("à moitié");
  await expect(row("Écran (e2e-23)").getByRole("cell").nth(12)).toHaveAttribute("data-state", "missed");
  await expect(row("Méditation (e2e-23)").getByRole("cell").nth(13)).toHaveAttribute("data-state", "absent");
  await expect(grid.getByRole("columnheader", { name: "Série" })).toBeVisible();
  const charts = page.getByRole("list", { name: "Habitudes en graphes, 14 jours" });
  await expect(charts.getByRole("listitem")).toHaveCount(3);
  await expect(charts.getByRole("listitem").nth(0)).toContainText("Lecture (e2e-23) · pages par jour");
  await expect(charts.getByRole("listitem").nth(0)).toContainText("Cible de 10 pages tenue 1 jour sur 3 mesurés");
  await expect(charts.getByRole("listitem").nth(1)).toContainText("heure du dernier écran, par jour");
  await expect(charts.getByRole("listitem").nth(1)).toContainText("00 h 15 en moyenne");
  await expect(charts.getByRole("listitem").nth(1)).toContainText("Avant 23 h 00 : 0 soir sur 1 mesuré");
  await expect(charts.getByRole("listitem").nth(2)).toContainText("Masqué");
  await expect(charts.getByRole("listitem").nth(2).getByRole("button", { name: "Voir les minutes" })).toBeVisible();
  await expect(page.getByText("Mesure absente (rien de noté)").first()).toBeVisible();
  await expectNoA11yViolations(page);

  // Après reconfirmation : la cible configurée (5 min) décide, pas dix.
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.reload();
  await expect(row("Méditation (e2e-23)").getByRole("cell").nth(13)).toHaveAttribute("data-state", "done");
  await expect(charts.getByRole("listitem").nth(2)).toContainText("6 min en moyenne");
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.locator("main").screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan23-historique-1440.png` });

  // Le mois : titre du mois, jours à venir ; l'année : douze mois.
  await page.getByRole("button", { name: "Mois" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName(/^Habitudes · \p{L}+ \d{4}$/u);
  const month = page.getByRole("table", { name: /mois/ });
  const [year, monthNumber] = today.split("-").map(Number) as [number, number];
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const monthRow = month.getByRole("row").filter({ hasText: "Lecture (e2e-23)" });
  await expect(monthRow.locator('td[data-state="upcoming"]')).toHaveCount(daysInMonth - Number(today.slice(8)));
  await expect(month.getByRole("columnheader")).toHaveCount(daysInMonth + 2);
  await page.getByRole("button", { name: "Année" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Habitudes · les 12 derniers mois" })).toBeVisible();
  await expect(page.getByRole("table", { name: /année/ }).getByRole("columnheader")).toHaveCount(14);

  // Téléphone : rien ne déborde.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "14 jours" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan23-historique-390.png`, fullPage: true });
  await page.goto("/");
  await expect(page.getByRole("region", { name: /Habitudes du jour/ }).getByText("5 / 10 pages")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page
      .getByRole("region", { name: /Habitudes du jour/ })
      .screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan23-aujourdhui-390.png` });
  await page.setViewportSize({ width: 1280, height: 720 });

  await pool.query(`UPDATE habits SET archived_at = now() WHERE name LIKE '%(e2e-23)%' AND archived_at IS NULL`);
  await pool.query(`DELETE FROM health_metrics WHERE kind = 'mindful' AND day = $1`, [today]);
});

test("plan 24 : concentration lue depuis une échéance (onglet caché, veille, reprise), pause et + 10 min, zéro sans validation, une seule fin ; badge et dossier, heure de fin, flux différé", async () => {
  await pool.query(`UPDATE focus_sessions SET ended_at = now(), outcome = 'stopped' WHERE ended_at IS NULL`);
  const project = await createProject(pool, { title: "Subsides (e2e-24)", contextId: "tigerstorm", filingOn: addDays(today, 22) }, "owner");
  const task = await createTask(
    pool,
    { title: "Relire l'annexe (e2e-24)", contextId: "tigerstorm", projectId: project.id, estimateMinutes: 25 },
    "owner",
  );
  await createTask(pool, { title: "Vérifier le montant (e2e-24)", parentTaskId: task.id }, "owner");
  const other = await createTask(pool, { title: "Autre chose (e2e-24)" }, "owner");
  await notify(pool, { level: "info", title: "Avant la séance (e2e-24)", source: "e2e-24" });
  // Une page à part, à l'horloge simulée : la veille et l'onglet caché se jouent sans attendre.
  const focus = await page.context().newPage();
  await focus.setViewportSize({ width: 1440, height: 900 });
  await focus.clock.install();
  await focus.goto(`/concentration?tache=${task.id}`);
  const top = focus.locator(".focus-top");
  const bottom = focus.locator(".focus-bottom");
  const clockText = focus.locator(".focus-clock");
  await expect(focus.getByRole("heading", { level: 1, name: "Relire l'annexe (e2e-24)" })).toBeVisible();
  await expect(focus.getByText("Tigerstorm · Subsides (e2e-24)")).toBeVisible();
  await expect(focus.getByRole("link", { name: /^Dépôt du dossier : / })).toBeVisible();
  await expect(top).toContainText("Mode concentration · prêt à commencer");
  // Aucun appareil ne peut sonner ici (pas de clés d'envoi) : rien n'est dit « retenu ».
  await expect(top).not.toContainText("notifications");
  await expect(top).not.toContainText("favoris");
  await expect(bottom).toContainText("En attente :");
  await expect(clockText).toHaveText("25:00");
  if (process.env.SYLAS_E2E_CAPTURES) await focus.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan24-avant-1440.png` });

  await focus.getByRole("button", { name: "Commencer", exact: true }).click();
  await expect(focus.getByText(/^En cours · fin prévue à \d\d:\d\d$/)).toBeVisible();
  await expect(top).toContainText(/Mode concentration · jusqu'à \d+ h/);
  const session = (await pool.query<{ id: string }>(`SELECT id FROM focus_sessions WHERE ended_at IS NULL AND task_id = $1`, [task.id]))
    .rows[0]!;
  await notify(pool, { level: "info", title: "Pendant la séance (e2e-24)", source: "e2e-24" });

  // Onglet caché puis veille de dix minutes : au retour, le minuteur a avancé de dix minutes d'un coup.
  await focus.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await focus.clock.setSystemTime(Date.now() + 10 * 60_000);
  await focus.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(clockText).toHaveText(/^1[45]:\d\d$/);

  // Reprise après rechargement : le serveur fait foi (l'écart d'horloge du navigateur est corrigé).
  await pool.query(`UPDATE focus_sessions SET ends_at = ends_at - interval '10 minutes' WHERE id = $1`, [session.id]);
  await focus.reload();
  await expect(clockText).toHaveText(/^1[45]:\d\d$/);
  await expect(bottom).toContainText(/Pendant la séance : 1 notification · en tout : /);

  // Pause : le temps se fige, même dix minutes plus tard et après rechargement.
  await focus.getByRole("button", { name: "Pause" }).click();
  await expect(focus.getByText(/^En pause · il reste 1[45] min$/)).toBeVisible();
  await expect(top).toContainText("Mode concentration · en pause");
  const frozen = await clockText.textContent();
  await focus.clock.setSystemTime(Date.now() + 20 * 60_000);
  await focus.reload();
  await expect(clockText).toHaveText(frozen!);
  await focus.getByRole("button", { name: "+ 10 min" }).click();
  await expect(focus.getByText(/^En pause · il reste 2[45] min$/)).toBeVisible();
  await expect(focus.locator(".focus-of")).toHaveText("sur 35 minutes");
  await focus.getByRole("button", { name: "Reprendre" }).click();
  await expect(focus.getByRole("button", { name: "Pause" })).toBeVisible();
  await expectNoA11yViolations(focus);
  if (process.env.SYLAS_E2E_CAPTURES) await focus.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan24-seance-1440.png` });

  // Aujourd'hui propose de reprendre la séance ouverte ; une autre tâche signale celle en cours.
  await focus.goto("/");
  await expect(focus.getByRole("link", { name: "Mode concentration · en cours" })).toHaveAttribute("href", "/concentration");
  await focus.goto(`/concentration?tache=${other.id}`);
  await expect(
    focus.getByRole("status").filter({ hasText: "Une séance est déjà en cours sur « Relire l'annexe (e2e-24) »" }),
  ).toBeVisible();
  await focus.goto("/concentration");
  await expect(focus.getByRole("heading", { level: 1, name: "Relire l'annexe (e2e-24)" })).toBeVisible();

  // À zéro : rien n'est coché ni clos, la pause disparaît, « + 10 min » et « Terminé » restent.
  await pool.query(`UPDATE focus_sessions SET ends_at = now() - interval '1 second' WHERE id = $1`, [session.id]);
  await focus.reload();
  await expect(clockText).toHaveText("00:00");
  await expect(focus.getByText(/^Temps écoulé\. Rien n'est coché/)).toBeVisible();
  await expect(focus.getByRole("button", { name: "Pause" })).toHaveCount(0);
  const state = async () =>
    (
      await pool.query<{ status: string; ended: boolean }>(
        `SELECT t.status, s.ended_at IS NOT NULL AS ended FROM tasks t, focus_sessions s WHERE t.item_id = $1 AND s.id = $2`,
        [task.id, session.id],
      )
    ).rows[0];
  expect(await state()).toEqual({ status: "todo", ended: false });

  // Une seule fin, même en double clic : la tâche est cochée, la séance close une fois.
  await focus.getByRole("button", { name: "Terminé" }).dblclick();
  await expect(focus).toHaveURL(`${E2E_BASE_URL}/`);
  expect(await state()).toEqual({ status: "done", ended: true });
  const ended = await pool.query(`SELECT 1 FROM events WHERE type = 'focus.ended' AND payload->>'sessionId' = $1`, [session.id]);
  expect(ended.rowCount).toBe(1);

  // Téléphone : sans séance, le minuteur sous la tâche, rien ne déborde.
  await focus.setViewportSize({ width: 390, height: 844 });
  await focus.goto(`/concentration?tache=${other.id}`);
  await expect(focus.getByRole("button", { name: "Commencer", exact: true })).toBeVisible();
  expect(await focus.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await focus.getByRole("button", { name: "Commencer", exact: true }).click();
  await expect(focus.getByRole("button", { name: "Arrêter la séance" })).toBeVisible();
  if (process.env.SYLAS_E2E_CAPTURES)
    await focus.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan24-seance-390.png`, fullPage: true });
  await focus.getByRole("button", { name: "Arrêter la séance" }).click();
  await expect(focus.getByRole("button", { name: "Commencer", exact: true })).toBeVisible();
  expect((await pool.query(`SELECT status FROM tasks WHERE item_id = $1`, [other.id])).rows[0]).toEqual({ status: "todo" });
  await focus.close();

  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-24)%' AND archived_at IS NULL`);
  await pool.query(`UPDATE notifications SET read_at = now() WHERE source = 'e2e-24' AND read_at IS NULL`);
});

test("plan 26 : page Finances — quatre vues, cartes solde, prévu, entrées, sorties ; six mois réels puis trois prévus ; 30 jours ; filtre de compte ; patrimoine et classement gardés", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const month = `${today.slice(0, 7)}-01`;
  const monthOf = (offset: number) => addMonths(month, offset);
  // Un passage interrompu ne laisse pas de doublons.
  await pool.query(`DELETE FROM connectors WHERE id = 'actual-e2e-26'`);
  await pool.query(`DELETE FROM items WHERE title LIKE '%(e2e-26)' AND kind = 'transaction'`);
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, status, last_sync_at, context_id, config)
     VALUES ('actual-e2e-26', 'actual-budget', 'Prêt (e2e-26)', true, 'ok', now(), 'pret', '{"budgetName":"Prêt (e2e-26)"}')
     ON CONFLICT (id) DO NOTHING`,
  );
  await pool.query(
    `INSERT INTO finance_accounts (connector_id, remote_id, name, off_budget, balance_cents) VALUES ('actual-e2e-26', 'courant', 'Courant (e2e-26)', false, 100000)
     ON CONFLICT DO NOTHING`,
  );
  let k = 0;
  const tx = async (on: string, cents: number, payee: string) => {
    k++;
    const item = (
      await pool.query<{ id: string }>(`INSERT INTO items (kind, title, source) VALUES ('transaction', $1, 'actual') RETURNING id`, [
        `${payee} (e2e-26)`,
      ])
    ).rows[0]!.id;
    await pool.query(
      `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, fingerprint)
       VALUES ($1, 'actual-e2e-26', $2, 'courant', $3, $4, $5, 'f')`,
      [item, `e2e26-${k}`, on, cents, `${payee} (e2e-26)`],
    );
  };
  // Six mois réels, sauf il y a trois mois (mois sans données) ; puis ce mois-ci, et ce qui est daté à l'avance.
  for (const offset of [-5, -4, -2, -1]) {
    await tx(`${monthOf(offset).slice(0, 7)}-05`, 150000, "Versement Prêt");
    await tx(`${monthOf(offset).slice(0, 7)}-12`, -40000, "Hébergement");
  }
  await tx(month, 150000, "Versement Prêt");
  const soon = addDays(today, 3);
  const next = `${monthOf(1).slice(0, 7)}-02`;
  await tx(soon, -5000, "Nom de domaine");
  await tx(next, -12000, "Hébergement");
  await tx(`${monthOf(2).slice(0, 7)}-05`, 150000, "Versement Prêt");
  const restCents = soon < monthOf(1) ? -5000 : 0;

  await page.goto("/finances?comptes=pret");
  await expect(page.getByRole("heading", { level: 1, name: "Finances" })).toBeVisible();
  await expect(page.getByText(/· comptes Prêt, synchronisés/)).toBeVisible();
  const scope = page.getByRole("navigation", { name: "Comptes" });
  await expect(scope.getByRole("link", { name: "Prêt", exact: true })).toHaveAttribute("aria-current", "page");
  const views = page.getByRole("group", { name: "Vue des finances" });
  await expect(views.getByRole("button")).toHaveText(["Vue rapide", "Solde prévu", "Catégories", "Abonnements"]);

  // Quatre cartes, dans l'ordre M7, chacune dite réelle, prévue ou mêlée.
  const cards = page.locator(".fin-cards > div");
  await expect(cards).toHaveCount(4);
  await expect(cards.nth(0)).toContainText(/Solde au .* réel/);
  await expect(cards.nth(0)).toContainText(/1\s000,00\s€/);
  await expect(cards.nth(1)).toContainText(/Prévu au .* prévu/);
  // Avant le 12 du mois, l'hébergement mensuel (détecté comme abonnement, payé le 12) est encore à venir : il compte aussi.
  const subscriptionCents = Number(today.slice(8)) < 12 ? -40000 : 0;
  const endCents = 100000 + restCents + subscriptionCents;
  const endText = `${endCents >= 100000 ? "1\\s" : ""}${String(Math.floor(endCents / 100) % 1000).padStart(endCents >= 100000 ? 3 : 1, "0")},00`;
  await expect(cards.nth(1)).toContainText(new RegExp(`${endText}\\s€`));
  await expect(cards.nth(2)).toContainText("Entrées de");
  await expect(cards.nth(3)).toContainText("Sorties de");

  // Neuf mois : six réels (dont le mois en cours, et un mois sans données), puis trois prévus.
  const table = page.getByRole("table", { name: /Entrées et sorties par mois, comptes Prêt/ });
  await expect(table.getByRole("row")).toHaveCount(10);
  await expect(table.getByRole("rowheader").filter({ hasText: "(en cours)" })).toHaveCount(1);
  await expect(table.getByRole("rowheader").filter({ hasText: "(prévu)" })).toHaveCount(3);
  await expect(table.getByRole("row").filter({ hasText: "pas de données" })).toHaveCount(1);
  await expect(page.getByText("Prévu (teinte claire, pointillé)")).toBeVisible();

  // Dans les 30 jours : le nom de domaine et l'hébergement de début de mois prochain, signés.
  const upcoming = page.getByRole("region", { name: "Dans les 30 prochains jours" });
  await expect(upcoming.getByText("Nom de domaine (e2e-26)")).toBeVisible();
  if (next <= addDays(today, 30)) await expect(upcoming.getByText("Hébergement (e2e-26)")).toBeVisible();
  await expect(upcoming.getByText(/−50,00\s€/)).toBeVisible();
  // Les dépenses du mois se lisent dès la vue rapide : cinq catégories au plus, les mêmes barres que l'onglet Catégories.
  const spending = page.getByRole("region", { name: /^Dépenses de / });
  await expect(spending).toBeVisible();
  const quickBars = await spending.locator(".spend-bars li").count();
  expect(quickBars).toBeLessThanOrEqual(5);
  await expect(spending.getByText(/Dépenses déjà passées|Aucune dépense passée/)).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.locator("main").screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan26-vue-rapide-1440.png` });

  // Les trois autres vues s'ouvrent sans recharger, et ont quelque chose à montrer.
  await views.getByRole("button", { name: "Solde prévu" }).click();
  const curve = page.getByRole("region", { name: /^Solde, de / });
  await expect(curve).toBeVisible();
  await curve.getByText("Voir les valeurs").click();
  await expect(curve.getByRole("table", { name: /Solde jour par jour/ })).toBeVisible();
  await expect(curve.getByRole("cell", { name: "prévu" }).first()).toBeVisible();
  await views.getByRole("button", { name: "Catégories" }).click();
  await expect(page.getByRole("region", { name: /^Dépenses par catégorie/ })).toBeVisible();
  await views.getByRole("button", { name: "Abonnements" }).click();
  await expect(page.getByRole("region", { name: "Abonnements" })).toBeVisible();
  await expectNoA11yViolations(page);

  // Patrimoine, banques et classement restent là, dessous.
  await expect(page.getByRole("region", { name: /Patrimoine net/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Banques" })).toBeVisible();
  await expect(page.getByRole("region", { name: /À classer/ })).toBeVisible();

  // Le filtre de compte : le perso n'a pas les chiffres de Prêt.
  await scope.getByRole("link", { name: "Perso", exact: true }).click();
  await expect(page.getByText(/· comptes Perso, synchronisés/)).toBeVisible();
  // (« À classer », dessous, montre tous les budgets : seule la prévision est filtrée.)
  await expect(page.locator(".fin-forecast").getByText("Nom de domaine (e2e-26)")).toHaveCount(0);

  // Téléphone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/finances?comptes=pret");
  await expect(cards).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan26-vue-rapide-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });

  await pool.query(`DELETE FROM connectors WHERE id = 'actual-e2e-26'`);
  await pool.query(`DELETE FROM items WHERE title LIKE '%(e2e-26)' AND kind = 'transaction'`);
});

test("plan 27 : Finances sur Aujourd'hui — ordre M1, mêmes montants que Finances, catégories en couleur, à venir signé, accès bancaire, casquette, panne", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const month = `${today.slice(0, 7)}-01`;
  await pool.query(`DELETE FROM connectors WHERE id = 'actual-e2e-27'`);
  await pool.query(`DELETE FROM items WHERE title LIKE '%(e2e-27)' AND kind = 'transaction'`);
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, status, last_sync_at, context_id, config)
     VALUES ('actual-e2e-27', 'actual-budget', 'Prêt (e2e-27)', true, 'ok', now(), 'pret', '{"budgetName":"Prêt (e2e-27)"}')`,
  );
  // Un compte relié à la banque, dont l'accès de 180 jours finit dans 23 jours.
  await pool.query(
    `INSERT INTO finance_accounts (connector_id, remote_id, name, off_budget, balance_cents, bank_sync_source, consent_given_on, consent_days)
     VALUES ('actual-e2e-27', 'courant', 'Courant (e2e-27)', false, 200000, 'goCardless', $1::date - 157, 180)`,
    [today],
  );
  await pool.query(
    `INSERT INTO finance_categories (connector_id, remote_id, name, group_name) VALUES
       ('actual-e2e-27', 'hebergement', 'Hébergement', 'Fixe'), ('actual-e2e-27', 'materiel', 'Matériel', 'Variable')`,
  );
  let k = 0;
  const tx = async (on: string, cents: number, payee: string, category: string | null = null) => {
    k++;
    const item = (
      await pool.query<{ id: string }>(`INSERT INTO items (kind, title, source) VALUES ('transaction', $1, 'actual') RETURNING id`, [
        `${payee} (e2e-27)`,
      ])
    ).rows[0]!.id;
    await pool.query(
      `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, category_remote_id, fingerprint)
       VALUES ($1, 'actual-e2e-27', $2, 'courant', $3, $4, $5, $6, 'f')`,
      [item, `e2e27-${k}`, on, cents, `${payee} (e2e-27)`, category],
    );
  };
  await tx(month, 150000, "Versement Prêt");
  await tx(month, -40000, "Hébergement", "hebergement");
  await tx(month, -9000, "Clavier", "materiel");
  await tx(addDays(today, 3), -5000, "Nom de domaine");
  await tx(addDays(today, 5), 20000, "Remboursement");

  // La casquette Prêt montre le périmètre Prêt, dès l'ouverture.
  await page.goto("/?moment=journee&casquette=pret");
  const panel = page.getByRole("region", { name: /^Finances ·/ });
  await expect(panel).toHaveCount(1);
  await expect(panel.getByText(/^Prêt · budget Prêt \(e2e-27\) · lu /)).toBeVisible();
  const cards = panel.locator(".today-fin-cards > div");
  await expect(cards).toHaveCount(4);
  expect(await cards.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key))).toEqual([
    "balance",
    "income",
    "spent",
    "endOfMonth",
  ]);
  await expect(cards.nth(0)).toContainText("Solde aujourd'hui");
  await expect(cards.nth(1)).toContainText("Entrées du mois");
  await expect(cards.nth(2)).toContainText("Sorties du mois");
  await expect(cards.nth(3)).toContainText(/Prévu au /);
  // Entrées vertes, sorties ambre, prévu bleu, solde neutre.
  const colors = await cards.locator(".fin-value").evaluateAll((els) => els.map((e) => getComputedStyle(e).color));
  expect(colors.slice(1)).toEqual(["rgb(4, 120, 87)", "rgb(180, 83, 9)", "rgb(29, 78, 216)"]);
  const values = Object.fromEntries(
    await cards.evaluateAll((els) =>
      els.map((e) => [(e as HTMLElement).dataset.key!, (e.querySelector(".fin-value")!.textContent ?? "").replace(/[+−\s]/g, "")]),
    ),
  );

  // Barres de couleurs différentes, montants écrits.
  const bars = panel.locator(".spend-bars li");
  await expect(bars.filter({ hasText: "Hébergement" })).toContainText(/400,00\s€/);
  const barColors = await panel.locator(".spend-track > span").evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor));
  expect(new Set(barColors).size).toBe(barColors.length);
  // À venir, daté et signé ; l'accès bancaire à renouveler.
  const upcoming = panel.locator(".fin-upcoming");
  await expect(upcoming.getByText("Nom de domaine (e2e-27)")).toBeVisible();
  await expect(upcoming.getByText(/−50,00\s€/)).toBeVisible();
  await expect(upcoming.getByText(/\+200,00\s€/)).toBeVisible();
  await expect(
    panel.getByText(/Connexion à la banque \(Courant \(e2e-27\)\) : à renouveler dans 23 jours \(tous les 180 jours\)/),
  ).toBeVisible();
  // Gardés : le reste du mois en détail, le lien de classement, et « Ouvrir Finances » vers le même périmètre.
  await expect(panel.getByText(/reste du mois à ce jour \+1\s010,00\s€/)).toBeVisible();
  await expect(panel.getByRole("link", { name: /à classer$/ })).toHaveAttribute("href", "/finances/transactions?vue=a-classer");
  await expect(panel.getByRole("link", { name: "Ouvrir Finances" })).toHaveAttribute("href", "/finances?comptes=pret");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await panel.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan27-aujourdhui-1440.png` });

  // La page Finances, même jour, même périmètre : les mêmes montants.
  await page.goto("/finances?comptes=pret");
  for (const key of ["balance", "income", "spent", "endOfMonth"]) {
    const text = (await page.locator(`.fin-cards > div[data-key="${key}"] .fin-value`).textContent()) ?? "";
    expect(text.replace(/[+−\s]/g, ""), key).toBe(values[key]);
  }

  // Sans filtre : le premier périmètre (Perso) ; le bloc Prêt est caché, rien n'est relu.
  await page.goto("/?moment=journee");
  const hats = page.getByRole("group", { name: "Casquette" });
  await expect(page.getByRole("region", { name: /^Finances ·/ })).toHaveCount(1);
  await expect(page.getByRole("region", { name: /^Finances ·/ }).getByText(/^Prêt · /)).toHaveCount(0);
  await hats.getByRole("button", { name: "Prêt" }).click();
  await expect(page.getByRole("region", { name: /^Finances ·/ }).getByText(/^Prêt · budget Prêt \(e2e-27\) · lu /)).toBeVisible();
  // Une casquette sans budget le dit, au lieu de montrer les chiffres d'une autre.
  const withBudget = (
    await pool.query<{ context_id: string }>(
      `SELECT DISTINCT context_id FROM connectors WHERE kind = 'actual-budget' AND enabled AND context_id IS NOT NULL`,
    )
  ).rows.map((r) => r.context_id);
  const without = (
    await pool.query<{ label: string }>(
      `SELECT label FROM contexts WHERE parent_id IS NULL AND archived_at IS NULL AND id <> 'homestead' AND NOT (id = ANY($1::text[])) ORDER BY label LIMIT 1`,
      [withBudget],
    )
  ).rows[0]?.label;
  if (without) {
    await hats.getByRole("button", { name: without, exact: true }).click();
    const none = page.getByRole("region", { name: /^Finances ·/ });
    await expect(none.getByText("Pas de budget pour cette casquette")).toBeVisible();
    await expect(none.locator(".today-fin-cards")).toHaveCount(0);
  }

  // Budget en panne : les derniers chiffres, et l'avertissement.
  await pool.query(`UPDATE connectors SET status = 'error' WHERE id = 'actual-e2e-27'`);
  await page.goto("/?moment=journee&casquette=pret");
  await expect(page.getByRole("region", { name: /^Finances ·/ }).getByText(/Le budget « Prêt \(e2e-27\) » est en panne/)).toBeVisible();

  // Téléphone : rien ne déborde.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?moment=journee&casquette=pret");
  await expect(page.getByRole("region", { name: /^Finances ·/ }).locator(".today-fin-cards > div")).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page
      .getByRole("region", { name: /^Finances ·/ })
      .screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan27-aujourdhui-390.png` });
  await page.setViewportSize({ width: 1280, height: 720 });

  await pool.query(`DELETE FROM connectors WHERE id = 'actual-e2e-27'`);
  await pool.query(`DELETE FROM items WHERE title LIKE '%(e2e-27)' AND kind = 'transaction'`);
});

test("plan 28 : Projets — filtres et tri dans l'adresse, favoris, prochaine action et rendez-vous, qui on attend, liés, source des chiffres, détail sans perdre les filtres", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await pool.query(`DELETE FROM project_settings WHERE context_id IN ('pret', 'tigerstorm', 'volte')`);
  await createTask(pool, { title: "Envoyer la facture (e2e-28)", contextId: "volte", dueOn: addDays(today, 1) }, "owner");
  await createTask(
    pool,
    { title: "Attendre le devis (e2e-28)", contextId: "volte", status: "waiting", waitingFor: "le graphiste" },
    "owner",
  );

  await page.goto("/hub");
  const panel = page.getByRole("region", { name: /^Projets/ });
  const filters = panel.getByRole("navigation", { name: "Projets à montrer" });
  await expect(filters.getByRole("link", { name: "Actifs" })).toHaveAttribute("aria-current", "page");
  await expect(panel.getByRole("link", { name: "Tâches › Projets" })).toBeVisible();
  const volte = panel.locator(".projects > li").filter({ has: page.getByRole("link", { name: "Volte", exact: true }) });
  await expect(volte.getByText("Prochaine action")).toBeVisible();
  await expect(volte.getByRole("link", { name: /^Envoyer la facture \(e2e-28\) · / })).toBeVisible();
  await expect(volte.getByRole("link", { name: "le graphiste · Attendre le devis (e2e-28)" })).toBeVisible();
  await expect(volte.getByRole("link", { name: /mails? à traiter$/ })).toHaveAttribute("href", "/mails?vue=tout&casquette=volte");
  await expect(volte.getByRole("link", { name: /documents?$/ })).toHaveAttribute("href", "/documents?contexte=volte");
  // Sans application branchée, la carte le dit une fois (sous-titre, plan 29), sans ligne « Chiffres » en double.
  await expect(volte.getByText("Sans application branchée", { exact: true })).toBeVisible();
  await expect(volte.locator(".pilot dt", { hasText: "Chiffres" })).toHaveCount(0);
  const parasport = panel.locator(".projects > li").filter({ has: page.getByRole("link", { name: "Parasport Manager", exact: true }) });
  await expect(parasport.locator(".pilot").getByText(/^Powerchair Manager(, lus | en erreur| à réautoriser)/)).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await panel.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan28-projets-1440.png` });

  // Tri par activité, puis filtre : les deux restent dans l'adresse.
  await panel.getByRole("link", { name: "Activité récente" }).click();
  await expect(page).toHaveURL(/\/hub\?ordre=activite$/);
  await filters.getByRole("link", { name: "Tous" }).click();
  await expect(page).toHaveURL(/projets=tous/);
  await expect(page).toHaveURL(/ordre=activite/);

  // Le détail d'un projet s'ouvre en fenêtre ; on le met en favori et en attente ; on ferme : filtres gardés.
  await volte.getByRole("link", { name: "Volte", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Volte" })).toBeVisible();
  await dialog.getByRole("button", { name: "☆ Mettre en favori" }).click();
  await expect(dialog.getByRole("button", { name: "★ Favori" })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByLabel("Statut du projet").selectOption("waiting");
  await expect(dialog.getByText("Statut enregistré.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/projets=tous/);
  await expect(page).toHaveURL(/ordre=activite/);
  expect((await pool.query(`SELECT status, favorite FROM project_settings WHERE context_id = 'volte'`)).rows[0]).toEqual({
    status: "waiting",
    favorite: true,
  });

  // Actifs : Volte n'y est plus ; En attente : il y est, étoilé, en tête.
  await page.goto("/hub");
  await expect(panel.getByRole("link", { name: "Volte", exact: true })).toHaveCount(0);
  await filters.getByRole("link", { name: "En attente" }).click();
  await expect(panel.locator(".projects > li").first()).toContainText("Volte");
  await expect(panel.locator(".projects > li").first().getByText("(favori)")).toBeAttached();
  await expect(panel.locator(".projects > li").first().getByText("En attente", { exact: true })).toBeVisible();
  // Aujourd'hui ne montre que les projets actifs.
  await page.goto("/?moment=journee");
  await expect(page.getByRole("region", { name: /^Projets/ }).getByRole("link", { name: "Volte", exact: true })).toHaveCount(0);

  // Téléphone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/hub?projets=tous");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1280, height: 720 });

  await pool.query(`DELETE FROM project_settings WHERE context_id = 'volte'`);
  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-28)' AND archived_at IS NULL`);
});

test("plan 29 : cartes Mes projets — en-tête seul pour ouvrir, chiffres avec courbe et écart sur 7 jours, 1 mois, 1 an, première visite puis retour, deux actions chacune indépendante", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await pool.query(`UPDATE project_settings SET seen_at = NULL`);
  // L'application branchée à Parasport Manager (lot 2) et son premier indicateur : un an d'historique fictif.
  const app = (
    await pool.query<{ id: string; app: string; key: string }>(
      `SELECT c.id, c.config->>'appId' AS app, m.key FROM connectors c JOIN hub_metrics m ON m.connector_id = c.id
        WHERE c.kind = 'sylas-contract' ORDER BY m.position, m.key LIMIT 1`,
    )
  ).rows[0]!;
  await pool.query(
    `INSERT INTO hub_metric_snapshots (connector_id, key, day, value)
     SELECT $1, $2, ($3::date - n), 30 + (400 - n) / 40 FROM generate_series(1, 400) AS n
     ON CONFLICT DO NOTHING`,
    [app.id, app.key, today],
  );

  await page.goto("/hub");
  const panel = page.getByRole("region", { name: /^Projets/ });
  const card = (label: string) => panel.locator(".projects > li").filter({ has: page.getByRole("link", { name: label, exact: true }) });
  const parasport = card("Parasport Manager");
  const tigerstorm = card("Tigerstorm");
  const volte = card("Volte");

  // Initiale colorée, sous-titre, trois chiffres au plus avec courbe et écart (1 mois par défaut), première visite.
  await expect(parasport.locator(".pc-initial")).toHaveText("P");
  await expect(parasport.getByText("Powerchair Manager", { exact: true })).toBeVisible();
  expect(await parasport.locator(".pc-figures > div").count()).toBeLessThanOrEqual(3);
  const first = parasport.locator(".pc-figures > div").first();
  await expect(first.locator(".pc-trend:visible")).toHaveCount(1);
  await expect(first.locator(".pc-trend:visible")).toContainText(/^\+\d+ \(\+\d+ %\) sur 1 mois$/);
  await expect(first.locator(".pc-trend:visible svg")).toBeVisible();
  const periods = parasport.getByRole("group", { name: "Période des chiffres de Parasport Manager" });
  await periods.getByRole("button", { name: "7 jours" }).click();
  await expect(periods.getByRole("button", { name: "7 jours" })).toHaveAttribute("aria-pressed", "true");
  await expect(first.locator(".pc-trend:visible")).toContainText(/sur 7 jours$/);
  await periods.getByRole("button", { name: "1 an" }).click();
  await expect(first.locator(".pc-trend:visible")).toContainText(/sur 1 an$/);
  await expect(page).toHaveURL(/\/hub$/);
  await expect(parasport.getByText(/^Première visite/)).toBeVisible();

  // Projet sans application et sans chiffre : le sous-titre le dit, ni courbe ni choix de période.
  await expect(volte.getByText("Sans application branchée", { exact: true })).toBeVisible();
  await expect(volte.locator(".pc-figures")).toHaveCount(0);
  await expect(volte.getByRole("group", { name: /^Période/ })).toHaveCount(0);

  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await panel.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan29-projets-1440.png` });

  // Un clic dans la carte hors de l'en-tête n'ouvre rien.
  await parasport.locator(".pc-since").click();
  await expect(page).toHaveURL(/\/hub$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Les actions, chacune seule : Tigerstorm ouvre sa fenêtre sur le formulaire du défraiement, puis ses mails.
  const actions = tigerstorm.locator(".pc-actions");
  await expect(actions.getByRole("link")).toHaveCount(2);
  await actions.getByRole("link", { name: "Noter un défraiement" }).click();
  const dialog = page.getByRole("dialog", { name: "Tigerstorm" });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/projets\/tigerstorm\?action=defraiement$/);
  await expect(dialog.locator("#pw-action-defraiement")).toHaveAttribute("open", "");
  await expect(dialog.getByRole("button", { name: "Noter la journée" })).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/hub$/);
  await actions.getByRole("link", { name: "Mails du projet" }).click();
  await expect(page).toHaveURL(/\/mails\?vue=tout&casquette=tigerstorm$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/hub$/);
  // Prêt : le versement ; Parasport Manager : les demandes et tâches de son application.
  await card("Prêt").locator(".pc-actions").getByRole("link", { name: "Noter un versement" }).click();
  await expect(page.getByRole("dialog", { name: "Prêt" }).locator("#pw-action-versement")).toHaveAttribute("open", "");
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/hub$/);
  await parasport
    .locator(".pc-actions")
    .getByRole("link", { name: /^Demandes et tâches/ })
    .click();
  await expect(page).toHaveURL(new RegExp(`/hub\\?app=${app.app}$`));

  // Ouvrir le projet (son nom) note la visite ; au retour, la carte dit ce qui a changé depuis.
  await page.goto("/hub");
  const seen = page.waitForResponse((r) => r.url().endsWith("/api/projets/powerchair-manager/vu") && r.request().method() === "POST");
  await parasport.getByRole("link", { name: "Parasport Manager", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Parasport Manager" })).toBeVisible();
  expect((await seen).ok()).toBe(true);
  await page.keyboard.press("Escape");
  // Échap revient en arrière : on attend la fin de ce retour avant de recharger (sinon le rechargement l'interrompt).
  await expect(page).toHaveURL(/\/hub$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await expect(parasport.getByText(/^Rien de neuf depuis ta dernière visite \(à l'instant\)\.$/)).toBeVisible();
  await createTask(pool, { title: "Préparer la démo (e2e-29)", contextId: "powerchair-manager" }, "owner");
  await page.reload();
  await expect(parasport.getByText(/^Depuis ta dernière visite \(à l'instant\) : 1 tâche ajoutée\.$/)).toBeVisible();
  expect((await pool.query(`SELECT count(*)::int AS n FROM events WHERE type = 'project.seen'`)).rows[0].n).toBeGreaterThanOrEqual(1);

  // Aujourd'hui : les mêmes cartes, avec leurs actions.
  await page.goto("/?moment=journee");
  const today29 = page.getByRole("region", { name: /^Projets/ });
  await expect(today29.getByRole("link", { name: "Noter un défraiement" })).toBeVisible();

  // Téléphone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/hub");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await card("Parasport Manager").screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan29-projets-390.png` });
  await page.setViewportSize({ width: 1280, height: 720 });

  await pool.query(`DELETE FROM hub_metric_snapshots WHERE connector_id = $1 AND key = $2 AND day < $3`, [app.id, app.key, today]);
  await pool.query(`UPDATE project_settings SET seen_at = NULL`);
  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-29)' AND archived_at IS NULL`);
});

test("plan 30 : fenêtre commune — en-tête teinté et croix, Quoi / Échéance / Source / État, quatre indicateurs, notes repliées, page directe, téléphone", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const list = await createProject(pool, { title: "Lancement (e2e-30)", contextId: "volte" }, "owner");
  for (const [title, dueOn] of [
    ["Payer l'hébergement (e2e-30)", addDays(today, -2)],
    ["Envoyer la maquette (e2e-30)", today],
    ["Relire le contrat (e2e-30)", addDays(today, 3)],
    ["Préparer la version 2 (e2e-30)", addDays(today, 40)],
  ] as const) {
    await createTask(pool, { title, contextId: "volte", dueOn, projectId: list.id }, "owner");
  }
  await createTask(
    pool,
    { title: "Recevoir le devis (e2e-30)", contextId: "volte", status: "waiting", waitingFor: "le comptable" },
    "owner",
  );

  // Un projet générique (Volte), ouvert depuis /hub.
  await page.goto("/hub");
  await page
    .getByRole("region", { name: /^Projets/ })
    .getByRole("link", { name: "Volte", exact: true })
    .click();
  const volte = page.getByRole("dialog", { name: "Volte" });
  await expect(volte).toBeVisible();
  await expect(page.locator("dialog.sheet.project")).toHaveCount(1);
  await expect(volte.locator(".pw-sub")).toHaveText("Aucune application branchée");
  await expect(volte.getByRole("button", { name: "Fermer" })).toBeFocused();
  // Le tableau : quatre colonnes, l'état en mots, la source mène à la liste de tâches.
  const table = volte.getByRole("table");
  await expect(table.getByRole("columnheader")).toHaveText(["Quoi", "Échéance", "Source", "État"]);
  const row = (title: string) => table.getByRole("row").filter({ hasText: title });
  await expect(row("Payer l'hébergement (e2e-30)").getByRole("cell").last()).toHaveText("En retard");
  await expect(row("Envoyer la maquette (e2e-30)").getByRole("cell").last()).toHaveText("Aujourd'hui");
  await expect(row("Relire le contrat (e2e-30)").getByRole("cell").last()).toHaveText("Dans 3 jours");
  await expect(row("Préparer la version 2 (e2e-30)").getByRole("cell").last()).toHaveText("Planifié");
  await expect(row("Recevoir le devis (e2e-30)").getByRole("cell").last()).toHaveText("On attend le comptable");
  await expect(row("Payer l'hébergement (e2e-30)").getByRole("link", { name: "Tâche · Lancement (e2e-30)" })).toHaveAttribute(
    "href",
    `/taches/projets/${list.id}`,
  );
  // Quatre indicateurs (sans application : ce que SYLAS compte), puis les notes, repliées.
  const kpis = volte.getByRole("region", { name: "Indicateurs" });
  await expect(kpis.locator(".pw-kpis > li")).toHaveCount(4);
  await expect(kpis.locator(".pw-kpis > li").filter({ hasText: "En retard" }).locator("strong")).toHaveText("1");
  await expect(kpis.getByRole("group", { name: "Évolution sur" })).toHaveCount(0);
  const notes = volte.locator("details.pw-fold");
  await expect(notes).not.toHaveAttribute("open", "");
  expect(await volte.evaluate((d) => d.querySelector("#pw-kpis")!.compareDocumentPosition(d.querySelector("#pw-notes")!))).toBe(
    4 /* Node.DOCUMENT_POSITION_FOLLOWING */,
  );
  await expectNoA11yViolations(page);
  await volte.getByRole("button", { name: "Fermer" }).click();
  await expect(page).toHaveURL(/\/hub$/);

  // Le club (Tigerstorm) : son profil et ses liens.
  await page
    .getByRole("region", { name: /^Projets/ })
    .getByRole("link", { name: "Tigerstorm", exact: true })
    .click();
  const club = page.getByRole("dialog", { name: "Tigerstorm" });
  await expect(club.locator(".pw-sub")).toHaveText(/^Club · /);
  await expect(club.getByRole("link", { name: "Mails du projet" })).toHaveAttribute("href", "/mails?vue=tout&casquette=tigerstorm");
  // Plan 31 : pour le club, la case dit « Prochain match » quand un match est à l'agenda.
  await expect(club.getByText(/^Prochain (match|rendez-vous)$/)).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan30-tigerstorm-1440.png` });
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/hub$/);

  // Une application branchée, en page directe : ses indicateurs avec la période de l'adresse, ses demandes.
  await page.goto("/projets/powerchair-manager?periode=1a");
  await expect(page.getByRole("heading", { name: "Parasport Manager", level: 1 })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Évolution sur" }).getByRole("button", { name: "1 an" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByText("selon Powerchair Manager").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Demandes Powerchair Manager" })).toBeVisible();
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan30-parasport-page-1440.png`, fullPage: true });

  // Téléphone : la fenêtre tient dans l'écran, chaque ligne du tableau garde ses intitulés.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/hub");
  await page
    .getByRole("region", { name: /^Projets/ })
    .getByRole("link", { name: "Volte", exact: true })
    .click();
  await expect(volte).toBeVisible();
  expect(await page.locator("dialog[open]").evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
  await expect(row("Payer l'hébergement (e2e-30)").getByText("En retard")).toBeVisible();
  expect(
    await row("Payer l'hébergement (e2e-30)")
      .getByRole("cell")
      .nth(3)
      .evaluate((td) => getComputedStyle(td, "::before").content),
  ).toContain("État");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan30-volte-390.png` });
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/hub$/);
  await page.setViewportSize({ width: 1280, height: 720 });
  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-30)' AND archived_at IS NULL`);
});

test("plan 30 : dix cycles ouvrir, fermer, précédent, rouvrir — clavier et toucher, depuis /hub et Aujourd'hui, sans calque résiduel", async ({
  browser,
}) => {
  const free = async (p: Page) => {
    await expect(p.getByRole("dialog")).toHaveCount(0);
    expect(await p.evaluate(() => document.querySelectorAll("dialog[open], [inert]").length)).toBe(0);
  };
  const link = (p: Page) => p.getByRole("region", { name: /^Projets/ }).getByRole("link", { name: "Tigerstorm", exact: true });
  for (const path of ["/hub", "/?moment=journee"]) {
    await page.goto(path);
    for (let n = 1; n <= 10; n++) {
      const close = (["croix", "Échap", "précédent"] as const)[n % 3]!;
      await link(page).focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Tigerstorm" });
      await expect(dialog, `${path} cycle ${n}`).toBeVisible();
      await expect(page).toHaveURL(/\/projets\/tigerstorm$/);
      if (close === "croix") await dialog.getByRole("button", { name: "Fermer" }).press("Enter");
      if (close === "Échap") await page.keyboard.press("Escape");
      if (close === "précédent") await page.goBack();
      await expect(page).not.toHaveURL(/\/projets\//);
      await free(page);
      await expect(link(page)).toBeFocused();
    }
  }
  const phone = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const touch = await phone.newPage();
    for (const path of ["/hub", "/?moment=journee"]) {
      await touch.goto(path);
      for (let n = 1; n <= 10; n++) {
        await link(touch).scrollIntoViewIfNeeded();
        await link(touch).tap();
        const dialog = touch.getByRole("dialog", { name: "Tigerstorm" });
        await expect(dialog, `${path} toucher ${n}`).toBeVisible();
        if (n % 2) await dialog.getByRole("button", { name: "Fermer" }).tap();
        else await touch.goBack();
        await expect(touch).not.toHaveURL(/\/projets\//);
        await free(touch);
      }
    }
  } finally {
    await phone.close();
  }
});

test("plan 31 : Tigerstorm — saison et année civile, classement et prochain match, ligne du club depuis Parasport Manager, description, seuils réglables, plafond absent puis ressaisi, historique par année", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const year = Number(today.slice(0, 4));
  const season = seasonOf(today).label;
  // Les plafonds de la migration sont ceux de 2026. Une autre année, le parcours part des mêmes montants recopiés sur
  // l'année en cours : sans eux, pas de jauge ni de seuils à régler (vu le 1er janvier 2027).
  await pool.query(
    `INSERT INTO allowance_caps (year, kind, yearly_cap_eur, daily_cap_eur, source)
     SELECT $1, kind, yearly_cap_eur, daily_cap_eur, source FROM allowance_caps
      WHERE year = (SELECT max(year) FROM allowance_caps) AND NOT EXISTS (SELECT 1 FROM allowance_caps WHERE year = $1)`,
    [year],
  );
  await page.goto("/projets/tigerstorm");
  const header = page.locator(".pw-head");
  await expect(header.getByText(`Championnat · saison ${season}`)).toBeVisible();
  await expect(header.getByText("pas encore envoyé")).toBeVisible();
  await expect(header.getByText(/^Prochain (match|rendez-vous)$/)).toBeVisible();
  const clubRow = page.getByRole("region", { name: `Le club · saison ${season}` });
  await expect(clubRow.locator(".pw-kpis > li")).toHaveCount(4);
  await expect(clubRow.getByText("pas encore envoyé")).toHaveCount(4);
  await expect(clubRow.getByText(/viendront de Parasport Manager/)).toBeVisible();

  // Parasport Manager envoie les chiffres du club (indicateurs fictifs) : classement et ligne du club.
  const app = (await pool.query<{ id: string }>(`SELECT id FROM connectors WHERE kind = 'sylas-contract' LIMIT 1`)).rows[0]!;
  await pool.query(
    `INSERT INTO hub_metrics (connector_id, key, label, value, unit, period, trend, position)
     VALUES ($1, 'club.players', 'Joueurs actifs', 14, NULL, 'saison', NULL, 90), ($1, 'club.coaches', 'Coachs actifs', 4, NULL, NULL, NULL, 91),
            ($1, 'club.matches', 'Matchs joués', 9, NULL, 'saison', NULL, 92), ($1, 'club.attendance', 'Présence aux entraînements', 82, '%', '30 jours', NULL, 93),
            ($1, 'club.ranking', 'Classement', 3, NULL, NULL, NULL, 94), ($1, 'club.ranking_teams', 'Équipes', 8, NULL, NULL, NULL, 95)`,
    [app.id],
  );
  // Une année précédente de défraiements (fictive), pour l'historique par année.
  await pool.query(`INSERT INTO allowances (kind, day, amount_eur, note) VALUES ('volunteer_coach', $1, 44.02, 'Ancienne (e2e-31)')`, [
    `${year - 1}-06-15`,
  ]);
  await page.reload();
  await expect(header.getByText("3e sur 8")).toBeVisible();
  await expect(clubRow.locator(".pw-kpis > li").filter({ hasText: "Joueurs actifs" }).locator("strong")).toHaveText("14");
  await expect(clubRow.locator(".pw-kpis > li").filter({ hasText: "Présence" }).locator("strong")).toHaveText("82 %");
  await expect(clubRow.getByText(/^selon Powerchair Manager/).first()).toBeVisible();

  // La description, écrite par Alex.
  await header.getByRole("button", { name: "Ajouter une description" }).click();
  await header.getByLabel("Description (160 caractères au plus)").fill("ASBL d'exemple · sport adapté (e2e-31)");
  await header.getByRole("button", { name: "Enregistrer" }).click();
  await expect(header.getByText("ASBL d'exemple · sport adapté (e2e-31)")).toBeVisible();
  await page.reload();
  await expect(header.getByText("ASBL d'exemple · sport adapté (e2e-31)")).toBeVisible();

  // Défraiements : année civile, deux seuils par jauge, historique par année.
  const allowances = page.getByRole("region", { name: new RegExp(`^Mes défraiements ${year} · année civile$`) });
  const coach = allowances.locator(".pw-card").filter({ hasText: "Défraiement de coach (volontaire)" });
  await expect(coach.locator(".pw-bar > i")).toHaveCount(2);
  await expect(coach.getByText(/^Alertes à 80 % et 95 %/)).toBeVisible();
  await expect(coach.locator(".pw-years li")).toHaveCount(2);
  await expect(coach.locator(".pw-years")).toContainText(String(year - 1));
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan31-tigerstorm-1440.png`, fullPage: true });

  // Seuils réglables : 50 % et 70 % sur le plafond du coach.
  const original = (
    await pool.query<{ source: string }>(`SELECT source FROM allowance_caps WHERE year = $1 AND kind = 'volunteer_coach'`, [year])
  ).rows[0]!;
  await coach.getByText(`Corriger le plafond et les alertes ${year}`).click();
  const capForm = coach.getByRole("form", { name: `Plafond ${year} : Défraiement de coach (volontaire)` });
  await capForm.getByLabel("Source").fill(original.source);
  await capForm.getByLabel("Première alerte (%)").fill("50");
  await capForm.getByLabel("Seconde alerte (%)").fill("70");
  await capForm.getByRole("button", { name: "Enregistrer le plafond" }).click();
  await expect(coach.getByText(/^Alertes à 50 % et 70 %/)).toBeVisible();
  expect(
    (
      await pool.query(
        `SELECT warn_ratio::float AS w, critical_ratio::float AS c FROM allowance_caps WHERE year = $1 AND kind = 'volunteer_coach'`,
        [year],
      )
    ).rows[0],
  ).toEqual({ w: 0.5, c: 0.7 });

  // Plafond absent (un nouveau 1er janvier) : la fenêtre le dit, rien n'est compté ; on le ressaisit.
  const social = (
    await pool.query(`SELECT yearly_cap_eur::float AS cap, source FROM allowance_caps WHERE year = $1 AND kind = 'social_worker'`, [year])
  ).rows[0] as { cap: number; source: string };
  await pool.query(`DELETE FROM allowance_caps WHERE year = $1 AND kind = 'social_worker'`, [year]);
  await page.reload();
  const missing = allowances.locator(".pw-card").filter({ hasText: "Travailleur social" });
  await expect(missing.getByText(`Le plafond ${year} n'est pas encore saisi`, { exact: false })).toBeVisible();
  await expect(missing.locator(".pw-bar")).toHaveCount(0);
  const again = missing.getByRole("form", { name: `Plafond ${year} : Travailleur social` });
  await again.getByLabel(`Plafond ${year} (€)`).fill(String(social.cap));
  await again.getByLabel("Source").fill(social.source);
  await again.getByRole("button", { name: "Enregistrer le plafond" }).click();
  await expect(allowances.locator(".pw-card").filter({ hasText: "Travailleur social" }).locator(".pw-bar")).toHaveCount(1);

  // Téléphone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.locator(".pw-head").screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan31-entete-390.png` });
  await page.setViewportSize({ width: 1280, height: 720 });

  await pool.query(`UPDATE allowance_caps SET warn_ratio = 0.8, critical_ratio = 0.95 WHERE year = $1`, [year]);
  await pool.query(`DELETE FROM hub_metrics WHERE key LIKE 'club.%'`);
  await pool.query(`DELETE FROM allowances WHERE note = 'Ancienne (e2e-31)'`);
  await pool.query(`UPDATE project_settings SET description = NULL WHERE context_id = 'tigerstorm'`);
});

test("plan 32 : finances du club — compte du club et saison, origines, subside en deux tranches rapproché sans doublon, promesse sans montant, compte perso écarté, sources", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const season = seasonOf(today);
  const day = (n: number) => addDays(season.start, n);
  const section = () => page.getByRole("region", { name: `Finances du club · saison ${season.label}` });

  // Sans compte du club : la fenêtre le dit, sans chiffre.
  await page.goto("/projets/tigerstorm");
  await expect(section().getByText("compte du club pas encore relié").first()).toBeVisible();
  await expect(section().getByText(/Le compte du club n'est pas encore relié/)).toBeVisible();

  // Un compte du club (budget d'Actual sous la casquette Tigerstorm) et un compte perso, fictifs.
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, context_id, config)
     VALUES ('actual-club-e2e32', 'actual-budget', 'Budget du club (e2e-32)', false, 'tigerstorm', '{"budgetName":"Compte du club (e2e-32)"}'),
            ('actual-perso-e2e32', 'actual-budget', 'Budget perso (e2e-32)', false, 'perso', '{"budgetName":"Perso (e2e-32)"}')`,
  );
  await pool.query(
    `INSERT INTO finance_accounts (connector_id, remote_id, name) VALUES ('actual-club-e2e32', 'club', 'Compte du club'), ('actual-perso-e2e32', 'perso', 'Compte perso')`,
  );
  await pool.query(
    `INSERT INTO finance_categories (connector_id, remote_id, name, group_name, is_income)
     VALUES ('actual-club-e2e32', 'subsides', 'Subsides', 'Rentrées', true), ('actual-club-e2e32', 'sponsors', 'Sponsors', 'Rentrées', true),
            ('actual-club-e2e32', 'salle', 'Salle', 'Club', false)`,
  );
  const tx = async (key: string, connector: string, on: string, cents: number, payee: string, category: string | null) => {
    const id = (
      await pool.query<{ id: string }>(
        `INSERT INTO items (kind, title, source, context_id) VALUES ('transaction', $1, 'actual', $2) RETURNING id`,
        [payee, connector.includes("club") ? "tigerstorm" : "perso"],
      )
    ).rows[0]!.id;
    await pool.query(
      `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, category_remote_id, fingerprint)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $3)`,
      [id, connector, key, connector.includes("club") ? "club" : "perso", on, cents, payee, category],
    );
    return id;
  };
  await tx("e32-1", "actual-club-e2e32", day(10), 300000, "Organisme public (e2e-32)", "subsides");
  await tx("e32-2", "actual-club-e2e32", day(12), 250000, "Sponsor fictif (e2e-32)", "sponsors");
  await tx("e32-3", "actual-club-e2e32", day(14), -45000, "Salle fictive (e2e-32)", "salle");
  await tx("e32-4", "actual-perso-e2e32", day(15), 250000, "Virement perso (e2e-32)", null);

  await page.reload();
  const money = section().locator(".pw-money > li");
  await expect(money.filter({ hasText: "Revenus" }).locator("strong")).toHaveText(/^5\s?500,00\s€$/);
  await expect(money.filter({ hasText: "Dépenses" }).locator("strong")).toHaveText(/^450,00\s€$/);
  await expect(section().locator(".pw-origins > li")).toHaveCount(2);
  await expect(section().locator(".pw-origins > li").first()).toContainText("Subsides");

  // Un subside de 6 000 € en deux tranches, puis une promesse de sponsor sans montant.
  await section().getByText("Ajouter un subside").click();
  const add = section().getByRole("form", { name: "Ajouter un subside" });
  await add.getByLabel("Organisme").fill("Subside (e2e-32)");
  await add.getByLabel("Montant (€)").fill("6000");
  await add.getByLabel("Rapport à rendre le").fill(day(130));
  await add.getByRole("button", { name: "Ajouter le subside" }).click();
  const subsidy = section().locator(".pw-funding > li").filter({ hasText: "Subside (e2e-32)" });
  await expect(subsidy).toBeVisible();
  await subsidy.locator("summary").click();
  for (const [due, amount] of [
    [day(5), "3000"],
    [day(160), "3000"],
  ] as const) {
    const tranche = subsidy.getByRole("form", { name: "Ajouter une tranche : Subside (e2e-32)" });
    await tranche.getByLabel("Tranche attendue le").fill(due);
    await tranche.getByLabel("Montant de la tranche (€)").fill(amount);
    await tranche.getByRole("button", { name: "Ajouter la tranche" }).click();
    await expect(subsidy.getByText("Tranche ajoutée.").first()).toBeVisible();
  }
  await expect(subsidy.locator(".facts-list").first().locator("li")).toHaveCount(2);

  // Rapprochement : le compte perso n'est pas proposé ; une rentrée rapprochée ne l'est plus ensuite.
  const link = subsidy.getByRole("form", { name: "Rapprocher un versement : Subside (e2e-32)" });
  const options = await link.getByRole("combobox").locator("option").allInnerTexts();
  expect(options.join("|")).toContain("Organisme public (e2e-32)");
  expect(options.join("|")).not.toContain("Virement perso (e2e-32)");
  const target = options.find((o) => o.includes("Organisme public (e2e-32)"))!;
  await link.getByRole("combobox").selectOption({ label: target });
  await link.getByRole("button", { name: "Rapprocher" }).click();
  await expect(subsidy.getByText(/encaissé 3\s?000,00\s€ · reste 3\s?000,00\s€/)).toBeVisible();
  await expect(subsidy.locator(".pw-state", { hasText: "Reçue" })).toHaveCount(1);
  await expect(subsidy.locator(".pw-state", { hasText: "Attendue" })).toHaveCount(1);
  const after = await subsidy.getByRole("form", { name: "Rapprocher un versement : Subside (e2e-32)" }).locator("option").allInnerTexts();
  expect(after.join("|")).not.toContain("Organisme public (e2e-32)");
  // Les revenus de la saison ne doublent pas.
  await expect(money.filter({ hasText: "Revenus" }).locator("strong")).toHaveText(/^5\s?500,00\s€$/);

  await section().getByText("Ajouter un sponsor").click();
  const sponsor = section().getByRole("form", { name: "Ajouter un sponsor" });
  await sponsor.getByLabel("Sponsor", { exact: true }).fill("Sponsor promis (e2e-32)");
  await sponsor.getByLabel("Où en est-on").selectOption("promised");
  await sponsor.getByRole("button", { name: "Ajouter le sponsor" }).click();
  const promised = section().locator(".pw-funding > li").filter({ hasText: "Sponsor promis (e2e-32)" });
  await expect(promised.locator("summary")).toContainText("montant à venir");
  await expect(promised.locator("summary")).toContainText("promis");
  await expect(money.filter({ hasText: "Sponsors accordés" })).toContainText(/promesses? sans montant/);
  await expect(section().getByText(/^Sources : revenus, dépenses et versements du compte « Compte du club \(e2e-32\) »/)).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await section().screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan32-finances-1440.png` });

  // Téléphone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await section().screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan32-finances-390.png` });
  await page.setViewportSize({ width: 1280, height: 720 });

  await pool.query(`UPDATE project_funding SET archived_at = now() WHERE name LIKE '%(e2e-32)' AND archived_at IS NULL`);
  await pool.query(`DELETE FROM connectors WHERE id IN ('actual-club-e2e32', 'actual-perso-e2e32')`);
  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-32)' AND archived_at IS NULL`);
});

test("plan 33 : Prêt — en-tête (domaine, hub, version), quatre métriques, revenus par trimestre sommés, année ≠ période, propriétaires, demandes d'aide, rappels et GitHub liés, panne du hub, sans fusion", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const year = Number(today.slice(0, 4));
  const head = page.locator(".pw-head");
  const kpis = page.getByRole("region", { name: "Indicateurs" });
  const tile = (key: string) => kpis.locator(`[data-metric="${key}"]`);
  const revenue = page.getByRole("region", { name: `Revenus de la société, par trimestre · ${year}` });
  const owners = page.getByRole("region", { name: "Propriétaires de lieux" });
  const support = page.getByRole("region", { name: "Demandes d'aide" });
  const todo = page.getByRole("region", { name: "À faire, rappels et renouvellements" });

  // Rien de branché : quatre cases vides qui disent pourquoi, aucun chiffre inventé.
  await page.goto("/projets/pret");
  await expect(head.getByText(/pas encore branchée au méga hub/)).toBeVisible();
  await expect(kpis.locator(".pw-kpis > li")).toHaveCount(4);
  await expect(kpis.locator(".pw-kpis > li strong")).toHaveText(["—", "—", "—", "—"]);
  await expect(tile("revenue.year")).toContainText("aucun budget d'Actual rangé sous ce projet");
  await expect(revenue.getByText(/aucun budget d'Actual n'est rangé sous ce projet/)).toBeVisible();
  await expect(owners.getByText(/pas branchée au méga hub/)).toBeVisible();
  await expect(support.getByText(/pas branchée au méga hub/)).toBeVisible();
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan33-vide-1440.png`, fullPage: true });

  // Prêt branchée au méga hub (fictif), ses indicateurs et un an d'historique des unités clientes.
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, status, last_success_at, context_id, config)
     VALUES ('hub-e2e33', 'sylas-contract', 'Prêt', true, 'ok', now(), 'pret', '{"appId":"pret","appUrl":"https://app-pret.example.test"}'),
            ('actual-e2e33', 'actual-budget', 'Société (e2e-33)', false, 'ok', now(), 'pret', '{"budgetName":"Société (e2e-33)"}'),
            ('github-e2e33', 'github', 'GitHub (e2e-33)', false, 'ok', now(), NULL, '{"repos":["exemple/pret-e2e33"]}')`,
  );
  await pool.query(
    `INSERT INTO hub_metrics (connector_id, key, label, value, unit, period, trend, position)
     VALUES ('hub-e2e33', 'units.active', 'Unités clientes', 42, NULL, NULL, NULL, 1), ('hub-e2e33', 'owners.registered', 'Propriétaires inscrits', 27, NULL, NULL, NULL, 2),
            ('hub-e2e33', 'owners.with_venue', 'Avec un lieu publié', 21, NULL, NULL, NULL, 3), ('hub-e2e33', 'venues.published', 'Lieux publiés', 24, NULL, NULL, NULL, 4),
            ('hub-e2e33', 'bookings.month', 'Réservations de lieux', 31, NULL, 'ce mois-ci', NULL, 5),
            ('hub-e2e33', 'commissions.month', 'Commission encaissée', 280, '€', 'ce mois-ci', NULL, 6)`,
  );
  await pool.query(
    `INSERT INTO hub_metric_snapshots (connector_id, key, day, value)
     SELECT 'hub-e2e33', 'units.active', ($1::date - n), 30 + (400 - n) / 40 FROM generate_series(1, 400) AS n`,
    [today],
  );
  // Le budget de la société : abonnements, commissions et une dépense (jamais un revenu) ; un an plus tôt pour comparer.
  await pool.query(
    `INSERT INTO finance_accounts (connector_id, remote_id, name) VALUES ('actual-e2e33', 'societe', 'Compte de la société')`,
  );
  await pool.query(
    `INSERT INTO finance_categories (connector_id, remote_id, name, group_name, is_income)
     VALUES ('actual-e2e33', 'abos', 'Abonnements', 'Rentrées', true), ('actual-e2e33', 'com', 'Commissions de location', 'Rentrées', true)`,
  );
  const tx = async (key: string, on: string, cents: number, category: string) => {
    const id = (
      await pool.query<{ id: string }>(
        `INSERT INTO items (kind, title, source, context_id) VALUES ('transaction', $1, 'actual', 'pret') RETURNING id`,
        [`Rentrée ${key} (e2e-33)`],
      )
    ).rows[0]!.id;
    await pool.query(
      `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, category_remote_id, fingerprint)
       VALUES ($1, 'actual-e2e33', $2, 'societe', $3, $4, 'Client fictif (e2e-33)', $5, $2)`,
      [id, key, on, cents, category],
    );
  };
  await tx("a1", `${year}-01-01`, 210000, "abos");
  await tx("c1", `${year}-01-01`, 30000, "com");
  await tx("a2", today, 90000, "abos");
  await tx("c2", today, 15000, "com");
  await tx("out", today, -40000, "abos");
  await tx("old", `${year - 1}-01-01`, 100000, "abos");
  // Deux demandes d'aide : une urgente arrivée par mail, une question dans l'application.
  const request = async (title: string, origin: "app" | "mail", priority: string, hoursAgo: number) => {
    const id = (
      await pool.query<{ id: string }>(
        `INSERT INTO items (kind, title, source, context_id) VALUES ('app_request', $1, 'hub', 'pret') RETURNING id`,
        [title],
      )
    ).rows[0]!.id;
    await pool.query(
      `INSERT INTO hub_requests (item_id, origin, connector_id, remote_id, app, status, priority, received_at)
       VALUES ($1, $2, $3, $4, 'pret', 'new', $5, now() - make_interval(hours => $6))`,
      [id, origin, origin === "app" ? "hub-e2e33" : null, origin === "app" ? title : null, priority, hoursAgo],
    );
  };
  await request("Accès bloqué : code refusé (e2e-33)", "mail", "urgent", 9);
  await request("Comment importer les membres ? (e2e-33)", "app", "normal", 3);
  // Le renouvellement du domaine : une tâche née d'une échéance récurrente.
  const renew = await createTask(
    pool,
    { title: "Renouveler le nom de domaine (e2e-33)", contextId: "pret", dueOn: addDays(today, 60) },
    "owner",
  );
  const deadline = (
    await pool.query<{ id: string }>(
      `INSERT INTO recurring_deadlines (title, context_id, first_due_on, recurrence) VALUES ('Nom de domaine (e2e-33)', 'pret', $1, 'FREQ=YEARLY') RETURNING id`,
      [addDays(today, 60)],
    )
  ).rows[0]!.id;
  await pool.query(`INSERT INTO recurring_deadline_tasks (deadline_id, due_on, task_item_id) VALUES ($1, $2, $3)`, [
    deadline,
    addDays(today, 60),
    renew.id,
  ]);
  // Ce que le connecteur GitHub a lu du dépôt (fictif).
  await pool.query(
    `INSERT INTO github_activity (connector_id, repo, kind, remote_id, title, url, state, occurred_at) VALUES
     ('github-e2e33', 'exemple/pret-e2e33', 'pull_request', '9', '#9 Statistiques v9 (e2e-33)', 'https://github.com/exemple/pret-e2e33/pull/9', 'open', now() - interval '1 hour'),
     ('github-e2e33', 'exemple/pret-e2e33', 'workflow_failure', 'r1', 'CI en échec (e2e-33)', 'https://github.com/exemple/pret-e2e33/actions/runs/1', NULL, now() - interval '2 hours'),
     ('github-e2e33', 'exemple/pret-e2e33', 'release', 'v9', 'v9', 'https://github.com/exemple/pret-e2e33/releases/v9', NULL, now() - interval '2 days')`,
  );

  await page.reload();
  // Le dépôt se choisit dans la fenêtre ; il n'est pas encore suivi.
  const repoForm = page.getByRole("form", { name: "Dépôt GitHub du projet" });
  await repoForm.getByLabel("Dépôt suivi (propriétaire/nom)").fill("exemple/pret-e2e33");
  await repoForm.getByRole("button", { name: "Enregistrer" }).click();
  await expect(repoForm.getByText(/Dépôt enregistré/)).toBeVisible();
  await page.reload();

  // En-tête : domaine, lecture du hub, dernière version publiée.
  await expect(head.locator(".pw-sub")).toHaveText(
    /^Société · app-pret\.example\.test · lue par le hub à l'instant · dernière version publiée il y a 2 j$/,
  );
  // Quatre métriques ; revenus de l'année (3 450 €) comparés à la même période de l'année d'avant.
  await expect(tile("units.active").locator("strong")).toHaveText("42");
  await expect(tile("owners.registered").locator("strong")).toHaveText("27");
  await expect(tile("bookings.month").locator("strong")).toHaveText("31");
  await expect(tile("revenue.year").locator("strong")).toHaveText(/^3\s?450\s€$/);
  await expect(tile("revenue.year")).toContainText(`+245 % sur la même période de ${year - 1}`);
  // Année ≠ période : changer la période change l'écart des unités, pas celui des revenus.
  const switcher = kpis.getByRole("group", { name: "Évolution sur" });
  await switcher.getByRole("button", { name: "1 an" }).click();
  await expect(tile("units.active").locator("[data-when='1a']")).toBeVisible();
  await expect(tile("units.active").locator("[data-when='1m']")).toBeHidden();
  await expect(tile("revenue.year")).toContainText(`+245 % sur la même période de ${year - 1}`);
  await expect(tile("revenue.year")).toContainText("ne suit pas la période choisie");
  await switcher.getByRole("button", { name: "1 mois" }).click();

  // Chaque trimestre : total = somme des segments ; abonnements et commissions séparés.
  await revenue.getByText("Voir en tableau").click();
  const rows = revenue.getByRole("table").locator("tbody tr");
  await expect(rows).toHaveCount(4);
  const num = (s: string) => Number(s.replace(/[^\d,-]/g, "").replace(",", "."));
  let yearTotal = 0;
  for (let i = 0; i < 4; i++) {
    const cells = await rows.nth(i).locator("td").allInnerTexts();
    if (cells.length < 4) continue; // trimestre à venir
    const [subs, com, other, total] = cells.map(num);
    expect(subs! + com! + other!).toBe(total);
    yearTotal += total!;
  }
  expect(yearTotal).toBe(3450);
  await expect(revenue.getByRole("img", { name: /Revenus \d{4} par trimestre/ })).toBeVisible();
  await expect(revenue.locator(".pw-legend")).toContainText("Abonnements");
  await expect(revenue.locator(".pw-legend")).toContainText("Commissions de location");

  // Propriétaires de lieux et demandes d'aide (délai et arrivée).
  await expect(owners.locator("dd")).toHaveText(["27", "21", "24", "31", /^280\s€$/]);
  await expect(support.getByText(/^2 ouvertes · la plus ancienne attend depuis 9 h$/)).toBeVisible();
  await expect(support.locator(".pw-help > li").first()).toContainText("Accès bloqué : code refusé (e2e-33)");
  await expect(support.locator(".pw-help > li").first()).toContainText("Urgent");
  await expect(support.locator(".pw-help > li").first()).toContainText("par mail");

  // À faire : la demande urgente, le rappel lié à sa règle, la pull request et l'échec liés à GitHub.
  const row = (title: string) => todo.locator("tbody tr").filter({ hasText: title });
  await expect(row("Accès bloqué : code refusé (e2e-33)")).toContainText("Demande d'aide · mail");
  await expect(row("Accès bloqué : code refusé (e2e-33)").locator(".pw-state")).toHaveText("Urgent");
  await expect(row("Renouveler le nom de domaine (e2e-33)").getByRole("link", { name: "Rappel · échéance récurrente" })).toHaveAttribute(
    "href",
    "/reglages/taches",
  );
  const pull = row("#9 Statistiques v9 (e2e-33)");
  await expect(pull.locator(".pw-state")).toHaveText("En revue");
  await expect(pull.getByRole("link", { name: /#9 Statistiques v9 \(e2e-33\)/ })).toHaveAttribute(
    "href",
    "https://github.com/exemple/pret-e2e33/pull/9",
  );
  await expect(pull.getByRole("link", { name: /GitHub · exemple\/pret-e2e33/ })).toHaveAttribute("target", "_blank");
  await expect(row("CI en échec (e2e-33)").locator(".pw-state")).toHaveText("Échec");
  // SYLAS ne fusionne rien : aucun bouton de fusion, nulle part dans la fenêtre.
  await expect(page.getByRole("button", { name: /fusionn|merge/i })).toHaveCount(0);
  await expect(page.locator(".project-window").getByText(/SYLAS ne fusionne rien/)).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan33-pret-1440.png`, fullPage: true });

  // Panne du hub : la fenêtre le dit et garde les chiffres de la dernière lecture réussie.
  await pool.query(`UPDATE connectors SET status = 'error', last_success_at = now() - interval '3 hours' WHERE id = 'hub-e2e33'`);
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: /dernière lecture de Prêt par le méga hub a échoué/ })).toBeVisible();
  await expect(head.locator(".pw-sub")).toContainText("lecture du hub en panne (dernière réussie il y a 3 h)");
  await expect(tile("units.active").locator("strong")).toHaveText("42");
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan33-panne-1440.png` });

  // Téléphone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan33-pret-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });

  await pool.query(`DELETE FROM connectors WHERE id IN ('hub-e2e33', 'actual-e2e33', 'github-e2e33')`);
  await pool.query(`DELETE FROM recurring_deadlines WHERE title LIKE '%(e2e-33)'`);
  await pool.query(`UPDATE project_settings SET github_repo = NULL WHERE context_id = 'pret'`);
  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-33)' AND archived_at IS NULL`);
});

test("plan 34 : Prêt — versements à toi par exercice, brut / retenu / net, repère validé avant la jauge, exercice précédent, correction, rapprochement avec le compte perso, données incomplètes, accès refusé", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const year = Number(today.slice(0, 4));
  const cap = paramsOf("royalties.cap", year)[0] ?? null;
  const previousCap = paramsOf("royalties.cap", year - 1)[0] ?? null;
  // Les versements des tests précédents (lot 14B) ne doivent pas se mêler aux chiffres attendus ici.
  await pool.query(`DELETE FROM income_payouts WHERE context_id = 'pret' AND note LIKE '%(e2e-%'`);
  // Un compte perso et le compte de la société (fictifs) : seul le premier sert au rapprochement.
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, status, last_success_at, context_id, config)
     VALUES ('actual-e2e34', 'actual-budget', 'Perso (e2e-34)', false, 'ok', now(), 'perso', '{"budgetName":"Perso (e2e-34)"}'),
            ('actual-e2e34s', 'actual-budget', 'Société (e2e-34)', false, 'ok', now(), 'pret', '{"budgetName":"Société (e2e-34)"}')`,
  );
  await pool.query(
    `INSERT INTO finance_accounts (connector_id, remote_id, name) VALUES ('actual-e2e34', 'courant', 'Compte courant (e2e-34)'),
                                                                        ('actual-e2e34s', 'societe', 'Compte de la société (e2e-34)')`,
  );
  const tx = async (connector: string, account: string, key: string, on: string, cents: number) => {
    const id = (
      await pool.query<{ id: string }>(
        `INSERT INTO items (kind, title, source, context_id) VALUES ('transaction', $1, 'actual', $2) RETURNING id`,
        [`Rentrée ${key} (e2e-34)`, connector === "actual-e2e34" ? "perso" : "pret"],
      )
    ).rows[0]!.id;
    await pool.query(
      `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, fingerprint)
       VALUES ($1, $2, $3, $4, $5, $6, 'Société fictive (e2e-34)', $3)`,
      [id, connector, key, account, on, cents],
    );
  };
  await tx("actual-e2e34", "courant", "net", `${year}-01-03`, 255000);
  await tx("actual-e2e34", "courant", "autre", `${year}-01-04`, 120000);
  await tx("actual-e2e34s", "societe", "societe", `${year}-01-03`, 1000000);
  await pool.query(
    `INSERT INTO income_payouts (context_id, kind, paid_on, gross_eur, withholding_rate, note)
     VALUES ('pret', 'royalties', $1, 3000, 0.15, 'Droits (e2e-34)'), ('pret', 'dividend', $2, 1000, NULL, 'Dividende (e2e-34)'),
            ('pret', 'royalties', $3, 1200, 0.15, 'Ancien (e2e-34)')`,
    [`${year}-01-02`, `${year}-01-02`, `${year - 1}-05-02`],
  );
  await pool.query(`DELETE FROM tax_parameter_validations`);

  await page.goto("/projets/pret");
  const mine = page.getByRole("region", { name: "Ce que Prêt me rapporte" });
  const current = mine.locator(`[data-exercice="${year}"]`);
  const money = (n: number) => new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR", maximumFractionDigits: 2 }).format(n);
  // Une ligne par son en-tête : les menus « Nature » des formulaires repliés portent tous les libellés.
  // Ouvrir « Corriger ou rapprocher » sans le refermer : il reste ouvert après un enregistrement.
  const openFix = async (li: ReturnType<typeof item>) => {
    const details = li.locator("details.pw-payout-fix");
    if ((await details.getAttribute("open")) === null) await details.locator("summary").click();
  };
  const item = (label: string) => current.locator(".pw-payouts > li").filter({ has: page.locator(".pw-payout-head", { hasText: label }) });
  const previous = mine.locator(`[data-exercice="${year - 1}"]`);
  // Brut et retenu connus ; le net reste incomplet tant qu'un précompte manque.
  await expect(current.locator(".pw-mine-total")).toContainText(
    /4\s000,00\s€ bruts · 450,00\s€ retenus · net incomplet : 1 versement sans précompte connu/,
  );
  await expect(current.locator(".pw-mine-total")).toContainText("0 sur 2 rapprochés");
  // Les versements à toi ne se mêlent pas aux revenus de la société.
  await expect(mine.getByText(/ne comptent pas dans les revenus de la société/)).toBeVisible();

  const royalties = current.getByRole("article", { name: "Droits d'auteur sur le logiciel" });
  const guidance = current.locator(".pw-guidance");
  if (cap) {
    // Le plafond relevé n'entre dans la jauge qu'une fois validé.
    await expect(royalties.getByRole("progressbar")).toHaveCount(0);
    await expect(royalties.getByText(/Jauge affichée une fois le plafond \d{4} validé/)).toBeVisible();
    const capRow = guidance.locator(".pw-params > li").filter({ hasText: cap.label }).first();
    await expect(capRow.getByText("à valider")).toBeVisible();
    await expect(capRow.getByRole("link", { name: /Securex/ })).toHaveAttribute("target", "_blank");
    if (process.env.SYLAS_E2E_CAPTURES)
      await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan34-a-valider-1440.png`, fullPage: true });
    await capRow.getByRole("button", { name: `Valider : ${cap.label}` }).click();
    await expect(capRow.getByText(/^validé le /)).toBeVisible();
    const bar = royalties.getByRole("progressbar", { name: `Part du plafond ${year} des droits d'auteur` });
    await expect(bar).toHaveAttribute("aria-valuenow", String(Math.round((3000 / cap.value) * 100)));
  } else {
    await expect(royalties.getByText(`Plafond ${year} non relevé : pas de jauge.`)).toBeVisible();
  }
  // Un régime incertain est signalé (VVPR-bis, s'il est relevé pour l'année).
  if (paramsOf("dividend.vvprbis", year).length) await expect(guidance.getByText("régime incertain").first()).toBeVisible();

  // Exercice précédent : ses versements et ses propres repères, sans repère inventé.
  await mine
    .getByRole("group", { name: "Exercice" })
    .getByRole("button", { name: String(year - 1) })
    .click();
  await expect(previous).toBeVisible();
  await expect(current).toBeHidden();
  await expect(previous.locator(".pw-mine-total")).toContainText(/1\s200,00\s€ bruts · 180,00\s€ retenus · 1\s020,00\s€ nets/);
  if (previousCap)
    await expect(previous.getByRole("article", { name: "Droits d'auteur sur le logiciel" })).toContainText(
      `Plafond annuel ${year - 1}${money(previousCap.value)}`,
    );
  const prevDividend = previous.getByRole("article", { name: "Dividendes" });
  if (!paramsOf("dividend.withholding", year - 1).length)
    await expect(prevDividend.getByText(`non relevé pour ${year - 1}`).first()).toBeVisible();
  await mine
    .getByRole("group", { name: "Exercice" })
    .getByRole("button", { name: String(year) })
    .click();

  // Correction : le précompte du dividende enfin connu ; le net devient complet.
  const dividendItem = item("Dividende");
  await openFix(dividendItem);
  const fix = dividendItem.getByRole("form", { name: /^Corriger le versement du / });
  await fix.getByLabel("Précompte retenu (%)").fill("30");
  await fix.getByRole("button", { name: "Enregistrer la correction" }).click();
  await expect(current.locator(".pw-mine-total")).toContainText(/4\s000,00\s€ bruts · 750,00\s€ retenus · 3\s250,00\s€ nets/);
  await expect(item("Dividende")).toContainText("corrigé");

  // Rapprochement : seules les rentrées du compte perso sont proposées, jamais celles de la société.
  const royaltyItem = item("Droits d'auteur");
  await openFix(royaltyItem);
  const link = royaltyItem.getByRole("form", { name: /^Rapprocher : versement du / });
  const options = await link.locator("option").allInnerTexts();
  expect(options.some((o) => o.includes("Compte de la société"))).toBe(false);
  expect(options.filter((o) => o.includes("Compte courant (e2e-34)"))).toHaveLength(2);
  await link.getByLabel("Rentrée du compte personnel").selectOption({ label: options.find((o) => /2\s550,00\s€/.test(o))! });
  await link.getByRole("button", { name: "Rapprocher" }).click();
  const linked = item("Droits d'auteur");
  await expect(linked.getByText("rapproché", { exact: true })).toBeVisible();
  await expect(linked.locator(".pw-gap")).toHaveCount(0);
  // Une rentrée qui ne correspond pas au net attendu : l'écart est dit.
  const dividendAgain = item("Dividende");
  await openFix(dividendAgain);
  const link2 = dividendAgain.getByRole("form", { name: /^Rapprocher : versement du / });
  const options2 = await link2.locator("option").allInnerTexts();
  await link2.getByLabel("Rentrée du compte personnel").selectOption({ label: options2.find((o) => /1\s200,00\s€.*\(e2e-34\)/.test(o))! });
  await link2.getByRole("button", { name: "Rapprocher" }).click();
  await expect(item("Dividende").locator(".pw-gap")).toContainText(/écart de 500,00\s€/);
  await expect(current.locator(".pw-mine-total")).toContainText("tous rapprochés");
  await expect(mine.getByRole("table")).toBeVisible(); // historique sur deux exercices
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan34-pret-1440.png`, fullPage: true });

  // Accès refusé : sans session, et depuis une autre origine même avec la session.
  const anonymous = await apiRequest.newContext({ baseURL: E2E_BASE_URL, extraHTTPHeaders: { origin: E2E_BASE_URL } });
  const body = { contextId: "pret", kind: "royalties", paidOn: today, grossEur: 1, withholdingRate: null };
  expect((await anonymous.post("/api/business/payouts", { data: body })).status()).toBe(401);
  expect(
    (await anonymous.post("/api/business/reperes-fiscaux", { data: { key: "royalties.cap", incomeYear: year, validated: true } })).status(),
  ).toBe(401);
  await anonymous.dispose();
  const foreign = await page.request.post("/api/business/payouts", { data: body, headers: { origin: "https://ailleurs.example.test" } });
  expect(foreign.status()).toBe(403);
  expect((await pool.query(`SELECT 1 FROM income_payouts WHERE gross_eur = 1`)).rowCount).toBe(0);

  // Téléphone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan34-pret-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });

  await pool.query(`DELETE FROM income_payouts WHERE note LIKE '%(e2e-34)'`);
  await pool.query(`DELETE FROM tax_parameter_validations`);
  await pool.query(`DELETE FROM connectors WHERE id IN ('actual-e2e34', 'actual-e2e34s')`);
  await pool.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-34)' AND archived_at IS NULL`);
});
