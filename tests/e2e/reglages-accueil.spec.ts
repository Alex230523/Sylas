import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/** L'accueil des Réglages (01/01/2027) : sept groupes, une recherche sur place, chaque page toujours atteignable. */
test.describe.configure({ mode: "serial" });

let page: Page;
const folder = process.env.SYLAS_E2E_CAPTURES;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1280, height: 900 },
  });
  page = await context.newPage();
});

test.afterAll(async () => {
  await page?.context().close();
});

test("réglages : sept groupes, la recherche filtre, une ligne mène à sa page", async () => {
  await page.goto("/reglages");
  await expect(page.getByRole("heading", { name: "Réglages", level: 1 })).toBeVisible();
  const groups = ["Moi", "Comptes et services", "IA et agents", "Modules", "Raccourcis et appareils", "Partage", "Données et système"];
  for (const name of groups) await expect(page.getByRole("region", { name: new RegExp(`^${name}`) })).toBeVisible();
  // Un service jamais branché le dit sur sa ligne.
  await expect(page.getByRole("main").getByRole("link", { name: /^Photos et carte/ })).toContainText("Pas branché");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/reglages-accueil.png`, fullPage: true });

  const search = page.getByRole("searchbox", { name: "Chercher un réglage" });
  const main = page.getByRole("main");
  await search.fill("strava");
  await expect(main.getByRole("link", { name: /^Sport/ })).toBeVisible();
  await expect(main.getByText("1 réglage trouvé")).toBeVisible();
  await expect(main.getByRole("link", { name: /^Mails/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: /^Moi/ })).toHaveCount(0);
  await search.fill("securite");
  await expect(main.getByRole("link", { name: /^Sécurité/ })).toBeVisible();
  await search.fill("zzz introuvable");
  await expect(page.getByText("Aucun réglage ne correspond à « zzz introuvable ».")).toBeVisible();
  await search.fill("");
  await expect(page.getByRole("region", { name: /^Moi/ })).toBeVisible();

  await main.getByRole("link", { name: /^Raccourcis iOS/ }).click();
  await expect(page.getByRole("heading", { name: "Raccourcis iOS", level: 1 })).toBeVisible();

  // Le fil commun d'une page de réglage : retour, groupe, et l'écran qu'elle règle.
  const trail = page.getByRole("navigation", { name: "Fil des réglages" });
  await expect(trail.getByRole("link", { name: "Réglages" })).toBeVisible();
  await expect(trail).toContainText("Raccourcis et appareils");
  await page.goto("/reglages/mails");
  await expect(trail.getByRole("link", { name: "Ouvrir Mails" })).toHaveAttribute("href", "/mails");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/reglages-fil.png` });
  await trail.getByRole("link", { name: "Réglages" }).click();
  await expect(page.getByRole("heading", { name: "Réglages", level: 1 })).toBeVisible();
  await expect(trail).toHaveCount(0);
  // Les quatre étages (règle 7) : Système garde son état en haut et replie le reste ; Mails ouvre « Avancé » de
  // lui-même tant qu'aucune application n'est enregistrée, puisque rien ne se branche sans elle.
  await page.goto("/reglages/systeme");
  await expect(page.getByRole("group", { name: /^1 · État/ })).toBeVisible();
  await expect(page.getByRole("region", { name: /Version servie/ })).toBeVisible();
  const advanced = page.locator("details.settings-advanced");
  await expect(advanced.locator("summary")).toContainText("4 · Avancé");
  if ((await advanced.getAttribute("open")) === null) await advanced.locator("summary").click();
  await expect(page.getByRole("region", { name: /Feuille de route/ })).toBeVisible();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/reglages-systeme-etages.png`, fullPage: true });
  await page.goto("/reglages/mails");
  for (const stage of ["1 · État", "2 · Branchements", "3 · Comportement"])
    await expect(page.getByRole("group", { name: new RegExp(`^${stage}`) })).toBeVisible();
  // Ouvert d'office tant qu'aucune application n'est enregistrée ; un autre parcours a pu en enregistrer une.
  if ((await advanced.getAttribute("open")) === null) await advanced.locator("summary").click();
  await expect(page.getByRole("region", { name: /Application Google/ })).toBeVisible();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/reglages-mails-etages.png`, fullPage: true });
  // Un lien qui vise un panneau replié le déplie, sur tous les navigateurs.
  await advanced.locator("summary").click();
  await expect(page.locator("#anciens")).toBeHidden();
  await page.evaluate(() => {
    window.location.hash = "#anciens";
  });
  await expect(page.locator("#anciens")).toBeVisible();
  // … et à l'arrivée sur la page aussi, même quand l'étage est fermé d'office.
  await page.goto("/reglages/messages#conversations");
  await expect(page.getByRole("region", { name: "Conversations relevées" })).toBeVisible();

  // Les pages plus courtes suivent les mêmes étages ; aucune n'affiche un étage vide.
  const staged = ["agenda", "agents", "budget", "carte", "contacts", "documents", "finances", "hub", "ia", "imports"];
  staged.push("maison", "notes", "notifications", "photos", "proches", "sport", "streameo", "taches", "raccourcis");
  for (const name of staged) {
    await page.goto(`/reglages/${name}`);
    const stages = page.locator(".settings-stage");
    await expect(stages.first(), name).toBeVisible();
    for (const stage of await stages.all()) expect(await stage.locator(".panel").count(), name).toBeGreaterThan(0);
  }
  // Raccourcis : les jetons d'abord, le mode d'emploi de chaque raccourci replié et ouvert par le lien qui le vise.
  await expect(page.getByRole("region", { name: "Jetons de capture" })).toBeVisible();
  await expect(page.locator("#range-ce-ticket")).toBeHidden();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/reglages-raccourcis-etages.png`, fullPage: true });
  await page.goto("/reglages/raccourcis#range-ce-ticket");
  await expect(page.getByRole("region", { name: "« Range ce ticket »" })).toBeVisible();
  await page.goto("/reglages/budget");
  await expect(page.getByRole("group", { name: /^1 · État/ }).getByRole("region", { name: /Ce mois-ci/ })).toBeVisible();
  await expect(page.getByRole("region", { name: /Prix des modèles/ })).toBeHidden();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/reglages-budget-etages.png`, fullPage: true });
  await page.goto("/reglages/raccourcis");

  // La palette ⌘K tient ses réglages du registre : par le nom, ou par un mot-clé (après les éléments trouvés).
  await page.getByRole("button", { name: /Demande à SYLAS/ }).click();
  const palette = page.getByRole("combobox", { name: /Rechercher dans SYLAS/ });
  await palette.fill("proches");
  await expect(page.getByRole("option", { name: /Réglages › Proches/ })).toBeVisible();
  await palette.fill("strava");
  await expect(page.getByRole("option", { name: /Réglages › Sport/ })).toBeVisible();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/reglages-palette.png` });
  await page.getByRole("option", { name: /Réglages › Sport/ }).click();
  await expect(page).toHaveURL(/\/reglages\/sport$/);
  // Chaque module mène à sa page de réglage (règle 10) : Tâches et Notes n'avaient aucun lien.
  for (const [module, settings] of [
    ["/taches", "/reglages/taches"],
    ["/notes", "/reglages/notes"],
    ["/streameo", "/reglages/streameo"],
    ["/voyages", "/reglages/photos"],
  ] as const) {
    await page.goto(module);
    await expect(main.getByRole("link", { name: "Réglages", exact: true })).toHaveAttribute("href", settings);
  }
  if (folder) await page.screenshot({ path: `${folder}/reglages-bouton-module.png` });
  await page.goto("/reglages/raccourcis");

  // Règle 8 : un bloc de réglage montre, et la saisie s'ouvre dans une fenêtre. Agenda, puis « Relier » de Mails.
  await page.goto("/reglages/agenda");
  const apple = page.getByRole("region", { name: /^Apple Calendar/ });
  await expect(apple.getByLabel("Identifiant Apple")).toHaveCount(0);
  await apple.getByRole("button", { name: /^(Connecter Apple Calendar|Remplacer les identifiants)$/ }).click();
  const appleSheet = page.getByRole("dialog", { name: "Apple Calendar (iCloud)" });
  await expect(appleSheet.getByLabel("Identifiant Apple")).toBeVisible();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/reglages-agenda-fenetre.png` });
  await appleSheet.getByRole("button", { name: "Fermer" }).click();
  const club = page.getByRole("region", { name: /^Parasport Manager/ });
  await club.getByRole("button", { name: /^(S'abonner|Remplacer le lien)$/ }).click();
  const clubSheet = page.getByRole("dialog", { name: "Parasport Manager" });
  await expect(clubSheet.getByLabel("Lien d'abonnement (.ics)")).toBeVisible();
  await clubSheet.getByRole("button", { name: "Fermer" }).click();
  if (folder) await page.screenshot({ path: `${folder}/reglages-agenda.png`, fullPage: true });
  await page.goto("/reglages/contacts");
  const icloud = page.getByRole("region", { name: /^Contacts iCloud/ });
  await expect(icloud.getByText(/Mot de passe d'application :/)).toHaveCount(0);
  await icloud.getByRole("button", { name: /^(Brancher les contacts iCloud|Remplacer les identifiants)$/ }).click();
  const icloudSheet = page.getByRole("dialog", { name: "Contacts iCloud" });
  await expect(icloudSheet.getByText(/Mot de passe d'application :/)).toBeVisible();
  await expectNoA11yViolations(page);
  await icloudSheet.getByRole("button", { name: "Fermer" }).click();
  if (folder) await page.screenshot({ path: `${folder}/reglages-contacts.png`, fullPage: true });
  await page.goto("/reglages/mails");
  const senders = page.getByRole("region", { name: /^Expéditeurs reliés/ });
  await senders.getByRole("button", { name: "Relier un expéditeur" }).click();
  const link = page.getByRole("dialog", { name: "Relier un expéditeur" });
  await link.getByLabel("Adresse ou domaine").fill("@club-reglages.example.test");
  await link.getByRole("button", { name: "Relier", exact: true }).click();
  await expect(link).toBeHidden();
  await expect(senders.getByRole("status").filter({ hasText: "Expéditeur relié." })).toBeVisible();
  await expect(senders.getByText("@club-reglages.example.test")).toBeVisible();
  await senders.getByRole("button", { name: "Délier @club-reglages.example.test" }).click();
  await expect(senders.getByText("@club-reglages.example.test")).toHaveCount(0);
  await page.goto("/reglages/raccourcis");

  // De retour : la page ouverte est proposée en tête, et les lignes sans connecteur disent aussi leur état.
  await page.goto("/reglages");
  const recent = page.getByRole("navigation", { name: "Ouverts récemment" });
  await expect(recent.getByRole("link", { name: "Raccourcis iOS" })).toBeVisible();
  await expect(main.getByRole("link", { name: /^Budget/ })).toContainText("ce mois");
  await expect(main.getByRole("link", { name: /^Modules/ })).toContainText("allumés");
  await expect(main.getByRole("link", { name: /^Liens de la wishlist/ })).toContainText(/lien/i);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/reglages-etats.png`, fullPage: true });
});
