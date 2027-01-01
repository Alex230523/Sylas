import { expect, test, type Page } from "@playwright/test";
import { createItem } from "../../src/lib/items/items";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { pageReady } from "../support/page-ready";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 05A : les Mails en trois colonnes (M5), la liste par conversation et le fil à
 * droite (M6), la lecture synchronisée (M7). Un faux compte, des mails fictifs (example.test) ; rien ne part
 * chez un fournisseur : les opérations restent dans la boîte d'envoi, qu'on lit en base.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const ids: Record<string, string> = {};
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-mails-${name}.png` }) : Promise.resolve();

async function mail(
  key: string,
  input: { thread?: string; subject: string; minutes: number; read?: boolean; from?: string; type?: string },
) {
  const item = await createItem(
    pool,
    { kind: "mail", title: input.subject, summary: `Résumé fictif ${key}`, source: "e2e-05a", externalId: key },
    "connector:e2e-05a",
  );
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, to_addresses, subject, snippet,
                                body_text, attachments, received_at, is_read)
     VALUES ($1, 'e2e-05a', $2, $3, 'inbox', $4, $5, '[{"name":"Alex","address":"alex@example.test"}]', $6, $7, $8, '[]',
             now() - make_interval(mins => $9), $10)`,
    [
      item.id,
      key,
      input.thread ?? null,
      input.from?.split("@")[0] ?? "Lina Essai",
      input.from ?? "lina.essai@example.test",
      input.subject,
      `Extrait fictif ${key}`,
      `Texte fictif du message ${key}.\n\nBonne journée.`,
      input.minutes,
      input.read ?? false,
    ],
  );
  await pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, summary, needs_reply) VALUES ($1, 'done', $2, 2, 'rules', $3, true)`,
    [item.id, input.type ?? "action", `Résumé fictif ${key}`],
  );
  ids[key] = item.id;
}

const state = async (key: string) =>
  (
    await pool.query<{ is_read: boolean; is_starred: boolean }>(`SELECT is_read, is_starred FROM mail_messages WHERE item_id = $1`, [
      ids[key],
    ])
  ).rows[0]!;
const queued = async (key: string) =>
  (
    await pool.query<{ operation: string }>(
      `SELECT operation FROM mail_outbox WHERE mail_item_id = $1 AND status = 'pending' ORDER BY id`,
      [ids[key]],
    )
  ).rows.map((r) => r.operation);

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
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('e2e-05a', 'gmail', 'Gmail e2e-05a', false, '{"address":"alex@example.test","provider":"google"}')
     ON CONFLICT (id) DO NOTHING`,
  );
  await mail("t1-a", { thread: "fil-05a", subject: "Salle du tournoi (e2e-05a)", minutes: 90, read: true });
  await mail("t1-b", { thread: "fil-05a", subject: "Re: Salle du tournoi (e2e-05a)", minutes: 60 });
  await mail("t1-c", { thread: "fil-05a", subject: "Re: Salle du tournoi (e2e-05a)", minutes: 30 });
  await mail("seul", { subject: "Question seule (e2e-05a)", minutes: 10 });
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM mail_outbox WHERE connector_id = 'e2e-05a'`);
  await pool?.query(`UPDATE items SET archived_at = now() WHERE id = ANY($1)`, [Object.values(ids)]);
  await pool?.end();
  await page?.context().close();
});

const row = (subject: string) => page.locator(".conv-row").filter({ hasText: subject });

test("trois colonnes : menu des vues, liste par conversation, aucune conversation ouverte d'office", async () => {
  await page.goto("/mails?compte=e2e-05a");
  const nav = page.getByRole("navigation", { name: "Vues des mails" });
  for (const name of [
    "Important",
    "Boîte de réception",
    "À traiter",
    "Envoyés",
    "Brouillons",
    "Archives",
    "Indésirables",
    "Corbeille",
    "Tous les mails",
  ])
    await expect(nav.getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
  await expect(nav.locator("summary").filter({ hasText: "Catégories" })).toBeVisible();
  await expect(nav.locator("summary").filter({ hasText: "Gestion personnelle" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Lecture" })).toContainText("Sélectionne une conversation.");
  // Une ligne par fil : les trois mails du tournoi tiennent sur une ligne, avec leur nombre.
  await expect(row("Salle du tournoi (e2e-05a)")).toHaveCount(1);
  await expect(row("Salle du tournoi (e2e-05a)").getByLabel("3 messages")).toBeVisible();
  // L'extrait par défaut ; le résumé de l'IA à la demande.
  await expect(row("Question seule (e2e-05a)")).toContainText("Extrait fictif seul");
  await page.getByRole("link", { name: /^Extrait — passer au résumé IA$/ }).click();
  await expect(row("Question seule (e2e-05a)")).toContainText("Résumé fictif seul");
  await expect(state("seul")).resolves.toMatchObject({ is_read: false });
  await expectNoA11yViolations(page);
  await capture("liste");
});

test("les gestes d'une ligne n'ouvrent pas le fil et ne le marquent pas lu", async () => {
  await page.goto("/mails?compte=e2e-05a");
  const line = row("Question seule (e2e-05a)");
  await line.hover();
  await line.getByRole("button", { name: "Marquer important : Question seule (e2e-05a)" }).click();
  await expect.poll(async () => (await state("seul")).is_starred).toBe(true);
  expect(await queued("seul")).toEqual(["star"]);
  await expect(page).toHaveURL(/\/mails\?compte=e2e-05a$/);
  expect((await state("seul")).is_read).toBe(false);
  await page
    .getByRole("navigation", { name: "Vues des mails" })
    .getByRole("link", { name: /^Important/ })
    .click();
  await expect(row("Question seule (e2e-05a)")).toHaveCount(1);
  await expect(row("Salle du tournoi (e2e-05a)")).toHaveCount(0);
});

test("ouvrir un fil : du plus ancien au plus récent, non-lus dépliés, lus seulement une fois affichés", async () => {
  await page.goto("/mails?compte=e2e-05a");
  await row("Salle du tournoi (e2e-05a)").getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`fil=${ids["t1-c"]}`));
  const reader = page.getByRole("region", { name: "Lecture" });
  await expect(reader.getByRole("heading", { name: "Re: Salle du tournoi (e2e-05a)", level: 2 })).toBeVisible();
  const messages = reader.locator(".thread-message");
  await expect(messages).toHaveCount(3);
  await expect(messages.nth(0).getByRole("button", { name: /déplier ce message/ })).toBeVisible();
  await expect(messages.nth(1)).toContainText("Texte fictif du message t1-b");
  await expect(reader.getByRole("note")).toHaveText("Nouveaux messages");
  // Affichés et visibles : ils deviennent lus, et l'opération part en file pour le fournisseur.
  await expect.poll(async () => (await state("t1-b")).is_read, { timeout: 10_000 }).toBe(true);
  await expect.poll(async () => (await state("t1-c")).is_read, { timeout: 10_000 }).toBe(true);
  expect(await queued("t1-b")).toEqual(["mark_read"]);
  await expect(messages.nth(1)).toContainText("Synchronisation en attente");
  await expectNoA11yViolations(page);
  await capture("fil");

  // « Non lu » le garde non lu, même affiché : le marquage attend la prochaine ouverture volontaire.
  await messages.nth(1).getByRole("button", { name: "Non lu" }).click();
  await expect.poll(async () => (await state("t1-b")).is_read).toBe(false);
  expect(await queued("t1-b")).toEqual([]);
  await page.waitForTimeout(2000);
  expect((await state("t1-b")).is_read).toBe(false);
  await expect(messages.nth(1)).toContainText("laissé non lu jusqu'à la prochaine ouverture");
});

test("« Non lus » garde le fil consulté ; l'aperçu ne marque rien ; les anciennes adresses répondent", async () => {
  await page.goto(`/mails?compte=e2e-05a&segment=non-lus&fil=${ids["t1-c"]}`);
  await expect(row("Salle du tournoi (e2e-05a)")).toHaveCount(1);
  await page.goto("/mails?compte=e2e-05a&segment=non-lus");
  await expect(row("Question seule (e2e-05a)")).toHaveCount(1);

  await row("Question seule (e2e-05a)").hover();
  await page.getByRole("button", { name: "Aperçu : Question seule (e2e-05a)" }).click();
  await expect(page.locator("dialog[open]")).toBeVisible();
  await page.waitForTimeout(2000);
  expect((await state("seul")).is_read).toBe(false);
  await page.keyboard.press("Escape");

  const legacy = await page.goto("/mails?vue=factures");
  expect(legacy?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: /^Factures/, level: 2 })).toBeVisible();
  await page.goto(`/mails/${ids.seul}`);
  await expect(page.getByRole("heading", { name: "Question seule (e2e-05a)", level: 1 })).toBeVisible();
  // Ouvert seul, il est lu une fois affiché.
  await expect.poll(async () => (await state("seul")).is_read, { timeout: 10_000 }).toBe(true);
});

test("classer dans une catégorie : une vue, sans rien déplacer", async () => {
  await page.goto(`/mails?compte=e2e-05a&fil=${ids.seul}`);
  const reader = page.getByRole("region", { name: "Lecture" });
  await reader.locator("summary").filter({ hasText: "Catégories" }).click();
  await reader.getByRole("checkbox", { name: "Administratif" }).check();
  await reader.getByRole("button", { name: "Enregistrer les catégories" }).click();
  await expect(reader.getByText("Catégories enregistrées.")).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Vues des mails" });
  await nav.locator("summary").filter({ hasText: "Gestion personnelle" }).click();
  await nav.getByRole("link", { name: "Administratif" }).click();
  await expect(row("Question seule (e2e-05a)")).toHaveCount(1);
  // Toujours dans la boîte de réception : la catégorie est une vue.
  await page.goto("/mails?vue=boite&compte=e2e-05a");
  await expect(row("Question seule (e2e-05a)")).toHaveCount(1);
});

test("sur téléphone, le fil prend l'écran et « Liste » y ramène", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/mails?compte=e2e-05a&fil=${ids["t1-c"]}`);
  await expect(page.getByRole("navigation", { name: "Vues des mails" })).toBeHidden();
  await page.getByRole("link", { name: "Liste", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Vues des mails" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
});

test("un geste de la liste se voit avant la réponse du serveur ; un refus le défait", async ({ browser }) => {
  await mail("vite", { subject: "Réponse immédiate (e2e-05a)", minutes: 5 });
  // Service worker coupé : une fois aux commandes, il ferait passer les requêtes retenues hors de l'interception.
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: "block",
  });
  const fast = await context.newPage();
  await fast.goto("/mails?compte=e2e-05a&vue=boite");
  await pageReady(fast);
  const line = fast.locator(".conv-row").filter({ hasText: "Réponse immédiate (e2e-05a)" });
  await expect(line).toHaveCount(1);
  let release: () => void = () => undefined;
  let refuse = false;
  let asked = 0;
  const hold = () => new Promise<void>((resolve) => (release = resolve));
  let held = hold();
  await fast.route("**/api/mails/gerer", async (route) => {
    asked += 1;
    await held;
    if (refuse) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "CONFLICT" }) });
    await route.continue();
  });
  const settle = async () => {
    const answered = fast.waitForResponse((response) => response.url().endsWith("/api/mails/gerer"));
    release();
    await answered;
    held = hold();
  };

  // Lu : le repère « non lu » part au clic, alors que rien n'est encore enregistré.
  await line.hover();
  await line.getByRole("button", { name: "Marquer lu : Réponse immédiate (e2e-05a)" }).click();
  await expect(line.getByRole("button", { name: "Marquer non lu : Réponse immédiate (e2e-05a)" })).toBeVisible();
  await expect.poll(() => asked).toBe(1);
  expect((await state("vite")).is_read).toBe(false);
  await settle();
  await expect.poll(async () => (await state("vite")).is_read).toBe(true);

  // Important, refusé par le serveur : l'étoile s'allume au clic, puis revient, avec le message.
  refuse = true;
  await line.hover();
  await line.getByRole("button", { name: "Marquer important : Réponse immédiate (e2e-05a)" }).click();
  await expect(line.getByRole("button", { name: "Retirer d'Important : Réponse immédiate (e2e-05a)" })).toBeVisible();
  await settle();
  await expect(line.getByRole("button", { name: "Marquer important : Réponse immédiate (e2e-05a)" })).toBeVisible();
  await expect(fast.getByRole("alert").filter({ hasText: "impossible dans l'état actuel" })).toBeVisible();
  expect((await state("vite")).is_starred).toBe(false);
  refuse = false;

  // Dans le fil ouvert : « Important » s'allume au clic.
  await line.getByRole("link").first().click();
  const bar = fast.getByRole("group", { name: "Actions du fil" });
  await bar.getByRole("button", { name: "☆ Important" }).click();
  await expect(bar.getByRole("button", { name: "★ Important" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => asked).toBe(3);
  expect((await state("vite")).is_starred).toBe(false);
  await settle();
  await expect.poll(async () => (await state("vite")).is_starred).toBe(true);

  // Archiver dans la boîte : la ligne part au clic.
  await line.hover();
  await line.getByRole("button", { name: "Archiver : Réponse immédiate (e2e-05a)" }).click();
  await expect(line).toHaveCount(0);
  await expect.poll(() => asked).toBe(4);
  await settle();
  await fast.unrouteAll({ behavior: "wait" });
  await fast.reload();
  await expect(fast.getByRole("navigation", { name: "Vues des mails" })).toBeVisible();
  await expect(line).toHaveCount(0);

  // Depuis le fil ouvert : « Archiver » fait partir la ligne de la liste au clic ; un refus la ramène.
  await mail("vite-fil", { subject: "Archivé du fil (e2e-05a)", minutes: 4 });
  await fast.goto("/mails?compte=e2e-05a&vue=boite");
  await pageReady(fast);
  const second = fast.locator(".conv-row").filter({ hasText: "Archivé du fil (e2e-05a)" });
  await second.getByRole("link").first().click();
  await expect(bar.getByRole("button", { name: "Archiver" })).toBeVisible();
  await fast.waitForLoadState("networkidle");
  let again: () => void = () => undefined;
  let gate = new Promise<void>((resolve) => (again = resolve));
  let refused = true;
  await fast.route("**/api/mails/gerer", async (route) => {
    await gate;
    if (refused) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "CONFLICT" }) });
    await route.continue();
  });
  await bar.getByRole("button", { name: "Archiver" }).click();
  await expect(second).toBeHidden();
  again();
  await expect(second).toBeVisible();
  await expect(fast.getByRole("alert").filter({ hasText: "impossible dans l'état actuel" })).toBeVisible();
  gate = new Promise<void>((resolve) => (again = resolve));
  refused = false;
  await bar.getByRole("button", { name: "Archiver" }).click();
  await expect(second).toBeHidden();
  again();
  await expect(second).toHaveCount(0);
  await fast.unrouteAll({ behavior: "wait" });
  await context.close();
});
