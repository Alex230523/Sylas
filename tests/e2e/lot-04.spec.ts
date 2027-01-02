import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { addDays, localDate } from "../../src/lib/time";
import { formatDay } from "../../src/components/format";
import { actualConnectorId } from "../../src/connectors/finance-accounts";
import { classifyPending } from "../../src/domains/finances/classify";
import { createLoan, createProperty, removeProperty } from "../../src/domains/finances/properties";
import { pullBudget } from "../../src/domains/finances/sync";
import {
  E2E_ACTUAL_BUDGETS,
  E2E_BASE_URL,
  E2E_ENCRYPTION_KEYS,
  E2E_FAKE_ACTUAL_URL,
  E2E_FAKE_AI_URL,
  E2E_OWNER_STATE,
} from "../support/e2e-settings";
import { addMonths } from "../../src/domains/finances/format";
import { FAKE_ACTUAL_PASSWORD, FakeActualBudget } from "../support/fake-actual";
import { FakeAnthropicRemote, reply } from "../support/fake-anthropic";
import { expectNoA11yViolations } from "./a11y";

/**
 * Parcours du lot 4 (finances), dans l'ordre où Alex le vivra : brancher
 * Actual Budget (le mot de passe essayé, les budgets choisis avec leur
 * entité), la première lecture, le classement par Claude (un posé seul, un
 * proposé, un laissé à Alex), puis les écrans : à classer, fiche, avance,
 * revue du mois et cockpit.
 *
 * Le web ne parle à Actual que par son API HTTP (faux serveur des tests de
 * bout en bout). La lecture du budget et le classement sont le travail du
 * worker : le test les joue lui-même, avec le vrai code (pullBudget,
 * classifyPending), contre un budget en mémoire et la fausse API Claude.
 */
const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
const ai = new FakeAnthropicRemote(E2E_FAKE_AI_URL);
const today = localDate();
const connectorId = actualConnectorId(E2E_ACTUAL_BUDGETS.perso.groupId);

test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const budget = new FakeActualBudget();

async function itemOf(remoteId: string): Promise<string> {
  return (
    await pool.query<{ item_id: string }>(`SELECT item_id FROM finance_transactions WHERE connector_id = $1 AND remote_id = $2`, [
      connectorId,
      remoteId,
    ])
  ).rows[0]!.item_id;
}

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  budget
    .account({ id: "courant", name: "Compte courant", balance: 250_000, bankSyncSource: "enablebanking", bankSyncStatus: "ok" })
    .account({ id: "epargne", name: "Épargne", offBudget: true, balance: 1_000_000 })
    .category("cat-courses", "Courses", "Quotidien")
    .category("cat-meubles", "Meubles", "Maison")
    .category("cat-loisirs", "Loisirs", "Plaisirs")
    .category("cat-salaire", "Salaire", "Revenus", true);
  const t = (id: string, daysAgo: number, amount: number, payee: string, categoryId: string | null = null) =>
    budget.transaction({
      id,
      accountId: "courant",
      date: addDays(today, -daysAgo),
      amount,
      payee,
      importedPayee: payee.toUpperCase(),
      categoryId,
    });
  t("t-delhaize", 1, -4250, "Delhaize");
  t("t-ikea", 2, -62_000, "IKEA");
  t("t-pharmacie", 3, -1990, "Pharmacie du coin");
  for (const days of [100, 70, 40, 10]) t(`t-musique-${days}`, days, -1099, "Musique en ligne", "cat-loisirs");
  t("t-salaire", 5, 260_000, "Employeur Exemple", "cat-salaire");
  budget.months.set(today.slice(0, 7), [{ categoryId: "cat-courses", budgeted: 30_000, spent: -34_000, balance: -4000 }]);
  // Deux mois plus tôt : l'historique du budget le reçoit à la première lecture.
  budget.months.set(addMonths(`${today.slice(0, 7)}-01`, -2).slice(0, 7), [
    { categoryId: "cat-courses", budgeted: 30_000, spent: -21_000, balance: 9000 },
  ]);
});

test.afterAll(async () => {
  await pool?.end();
  await page?.context().close();
});

test("réglages : Actual branché en deux temps, mot de passe essayé, budgets choisis avec leur entité", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.goto("/reglages/finances");
  await expect(page.getByRole("heading", { name: "Finances", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);

  // Le branchement s'ouvre dans une fenêtre, qui reste ouverte entre ses deux temps (règle 8 des Réglages).
  await page
    .getByRole("region", { name: /^Actual Budget/ })
    .getByRole("button", { name: "Brancher Actual" })
    .click();
  await expect(page.getByRole("dialog", { name: "Brancher Actual Budget" })).toBeVisible();
  await page.getByLabel("Adresse d'Actual sur le NAS").fill(E2E_FAKE_ACTUAL_URL);
  // Le panneau « Mot de passe d'Actual » porte le même nom que le champ : viser le champ par son rôle.
  const password = page.getByRole("textbox", { name: "Mot de passe d'Actual", exact: true });
  await password.fill("pas-le-bon");
  await page.getByRole("button", { name: "Essayer et voir les budgets" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "mot de passe refusé par Actual" })).toBeVisible();

  await password.fill(FAKE_ACTUAL_PASSWORD);
  await page.getByRole("button", { name: "Essayer et voir les budgets" }).click();
  const perso = page.getByRole("group", { name: E2E_ACTUAL_BUDGETS.perso.name });
  const tigerstorm = page.getByRole("group", { name: E2E_ACTUAL_BUDGETS.tigerstorm.name });
  await expect(perso).toBeVisible();
  // L'entité est devinée d'après le nom ; un budget chiffré demande son mot de passe de chiffrement.
  await expect(perso.getByLabel("Entité")).toHaveValue("perso");
  await expect(tigerstorm.getByLabel("Mot de passe de chiffrement")).toBeVisible();
  await expectNoA11yViolations(page);
  await tigerstorm.getByLabel("Suivre ce budget").uncheck();
  await page.getByRole("button", { name: "Suivre ces budgets" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Budgets suivis" })).toBeVisible();

  const connector = (await pool.query(`SELECT kind, context_id, enabled FROM connectors WHERE id = $1`, [connectorId])).rows[0];
  expect(connector).toEqual({ kind: "actual-budget", context_id: "perso", enabled: true });
  expect((await pool.query(`SELECT count(*)::int AS n FROM connectors WHERE kind = 'actual-budget'`)).rows[0].n).toBe(1);
});

test("lecture et classement : le worker range le budget, Claude pose, propose ou laisse à Alex", async () => {
  // Travail du worker : la lecture du budget…
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await budget
      .remote()
      .withBudget(E2E_ACTUAL_BUDGETS.perso.groupId, (session) =>
        pullBudget(client, session, { connectorId, contextId: "perso", actor: `connector:${connectorId}` }),
      );
    await client.query(`UPDATE connectors SET status = 'ok', last_sync_at = now(), last_success_at = now() WHERE id = $1`, [connectorId]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  // … puis le classement : t1 Delhaize (sûr), t2 IKEA (sûr mais au-dessus du plafond), t3 pharmacie (ne sait pas).
  await ai.queue(
    reply.json({
      results: [
        { ref: "t1", category: "c1", confidence: 0.97 },
        { ref: "t2", category: "c2", confidence: 0.95 },
        { ref: "t3", category: "", confidence: 0.2 },
      ],
    }),
  );
  const run = await classifyPending(pool, { keyring, env: { SYLAS_ANTHROPIC_BASE_URL: E2E_FAKE_AI_URL } });
  expect(run).toMatchObject({ applied: 1, proposed: 1, unsure: 1, failed: 0 });

  await page.goto("/finances");
  await expect(page.getByRole("heading", { name: "Finances", level: 1 })).toBeVisible();
  const worth = page.getByRole("region", { name: /Patrimoine net/ });
  await expect(worth.getByText(/12\s500,00\s€/).first()).toBeVisible();
  await expect(worth.getByRole("group", { name: /Patrimoine net en fin de mois/ })).toBeVisible();
  const toClassify = page.getByRole("region", { name: /À classer/ });
  await expect(toClassify.getByText("Claude propose")).toBeVisible();
  const courses = page.getByRole("region", { name: /Douze derniers mois/ }).getByRole("row", { name: /^Courses/ });
  await expect(courses).toContainText(/210\s€/);
  await expect(courses).toContainText(/340\s€ \/ 300\s€ \(dépassé\)/);
  await expectNoA11yViolations(page);

  // La proposition de Claude, acceptée d'un clic ; la pharmacie, classée à la main.
  await toClassify.getByRole("button", { name: "Accepter « Maison › Meubles »" }).click();
  await expect(toClassify.getByRole("link", { name: "IKEA" })).toBeHidden();
  await toClassify.getByLabel("Catégorie de « Pharmacie du coin »").selectOption({ label: "Courses" });
  await toClassify.getByRole("button", { name: "Classer" }).click();
  await expect(toClassify.getByText("Tout est classé.")).toBeVisible();
  const outbox = (await pool.query(`SELECT reason, status FROM finance_category_outbox WHERE connector_id = $1 ORDER BY id`, [connectorId]))
    .rows;
  expect(outbox).toEqual([
    { reason: "claude", status: "pending" },
    { reason: "alex", status: "pending" },
    { reason: "alex", status: "pending" },
  ]);
});

test("transactions : annuler un classement de Claude, la fiche, une avance pour Tigerstorm", async () => {
  await page.goto("/finances/transactions?vue=claude");
  await expect(page.getByRole("heading", { name: "Transactions", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Annuler le classement de « Delhaize »" }).click();
  await expect(page.getByText("Aucune transaction pour ces filtres.")).toBeVisible();
  await page.goto("/finances/transactions?vue=a-classer");
  await expect(page.getByRole("link", { name: "Delhaize" })).toBeVisible();
  await expectNoA11yViolations(page);

  const ikea = await itemOf("t-ikea");
  // La recherche (⌘K) ouvre un élément par sa fiche générique : une transaction s'ouvre sur la sienne.
  await page.goto(`/elements/${ikea}`);
  await expect(page).toHaveURL(new RegExp(`/finances/transactions/${ikea}$`));
  await expect(page.getByRole("heading", { name: "IKEA", level: 1 })).toBeVisible();
  await expect(page.getByText("Maison › Meubles", { exact: false }).first()).toBeVisible();
  const advance = page.getByRole("region", { name: /Avance à rembourser/ });
  await advance.getByLabel("Avancée pour").selectOption({ label: "Tigerstorm" });
  await advance.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Avance notée" })).toBeVisible();
  const refund = /Se faire rembourser 620,00\s€ par Tigerstorm/;
  await expect(advance.getByRole("link", { name: refund })).toBeVisible();
  // La tâche est aussi liée à la transaction (« Suit »).
  await expect(page.getByRole("region", { name: /Liens/ }).getByRole("link", { name: refund })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("revue du mois, cockpit et réglages du lot 4", async () => {
  await page.goto(`/finances/revue?mois=${today.slice(0, 7)}`);
  await expect(page.getByRole("heading", { name: /Revue de/, level: 1 })).toBeVisible();
  const subscriptions = page.getByRole("region", { name: /Paiements réguliers/ });
  await expect(subscriptions.getByText("Musique en ligne")).toBeVisible();
  await expect(page.getByRole("region", { name: /Dépassements/ }).getByText("Quotidien › Courses")).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto("/");
  await expect(page.getByRole("region", { name: /Finances/ }).getByText(E2E_ACTUAL_BUDGETS.perso.name)).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto("/reglages/finances");
  await expect(
    page
      .getByRole("region", { name: /Accès bancaires/ })
      .getByText("Compte courant")
      .first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Noter l'accès : Compte courant" }).click();
  const access = page.getByRole("dialog", { name: "Accès bancaire : Compte courant" });
  await access.getByLabel("Accès donné le (Compte courant)").fill(addDays(today, -80));
  await access.getByRole("button", { name: "Noter pour Compte courant" }).click();
  await expect(access).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "14 jours avant la fin" })).toBeVisible();
  await expect(page.getByText(`Accès valable jusqu'au ${formatDay(addDays(today, 10))}`)).toBeVisible();
  await expectNoA11yViolations(page);
});

test("patrimoine net : un bien possédé s'ajoute aux comptes, valeur moins capital restant dû (ADR 0069)", async () => {
  // Bien et prêt fictifs, posés puis retirés ici : les autres parcours gardent leur patrimoine.
  const propertyId = await createProperty(
    pool,
    { name: "Appartement fictif (patrimoine)", stage: "actif", price: 200000, value: 240000 },
    "owner",
  );
  try {
    await createLoan(pool, propertyId, { principal: 150000, ratePct: 3, months: 240 }, "owner");
    await page.goto("/finances");
    const worth = page.getByRole("region", { name: /Patrimoine net/ });
    // Sans date de première mensualité, tout le capital est dû : 240 000 − 150 000.
    await expect(worth.locator("#patrimoine-total")).toContainText("dont immobilier 90 000,00 €");
    await expect(worth.getByRole("link", { name: "1 bien" })).toBeVisible();
    await expect(worth.getByText(/^Comptes : /)).toBeVisible();
    await expect(worth.getByRole("group", { name: /Patrimoine net en fin de mois/ })).toBeVisible();
    await expectNoA11yViolations(page);
  } finally {
    await removeProperty(pool, propertyId, "owner");
  }
  await page.reload();
  await expect(page.locator("#patrimoine-total")).toHaveCount(0);
});
