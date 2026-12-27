import { expect, test, type Page } from "@playwright/test";
import { createItem } from "../../src/lib/items/items";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Vieux mails (demande d'Alex du 27/12/2026) : la limite d'âge dans « À traiter » d'Aujourd'hui, son réglage,
 * le ménage et son annulation. Mails fictifs.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const ids: string[] = [];
const account = "e2e-anciens";
const OLD = "Vieux spam urgent (anciens)";
const RECENT = "Devis à valider (anciens)";
const todo = () => page.locator("#attente");
const panel = () => page.locator("#anciens");
const handled = async (id: string) =>
  (await pool.query<{ h: boolean }>(`SELECT handled_at IS NOT NULL AS h FROM mail_messages WHERE item_id = $1`, [id])).rows[0]!.h;

async function mail(key: string, subject: string, days: number) {
  const item = await createItem(pool, { kind: "mail", title: subject, source: account, externalId: key }, `connector:${account}`);
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, subject, snippet, body_text, attachments, received_at, is_read)
     VALUES ($1, $2, $3, 'inbox', 'Noa Essai', 'noa@example.test', $4, 'Extrait fictif', 'Texte fictif.', '[]', now() - make_interval(days => $5, mins => 5), true)`,
    [item.id, account, key, subject, days],
  );
  await pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, needs_reply) VALUES ($1, 'done', 'action', 4, 'rules', true)`,
    [item.id],
  );
  ids.push(item.id);
  return item.id;
}
let oldId = "";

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
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ($1, 'gmail', 'Gmail e2e-anciens', false, '{"address":"alex@example.test","provider":"google"}')
     ON CONFLICT (id) DO NOTHING`,
    [account],
  );
  oldId = await mail("vieux", OLD, 651);
  await mail("recent", RECENT, 2);
});

test.afterAll(async () => {
  // Les autres parcours comptent les mails et lisent les réglages : on ne leur laisse rien.
  await pool?.query(
    `UPDATE mail_messages SET handled_at = NULL WHERE handled_at IN (SELECT handled_at FROM mail_old_cleanups WHERE undone_at IS NULL)`,
  );
  await pool?.query(`DELETE FROM mail_old_cleanups`);
  await pool?.query(`DELETE FROM mail_age_settings`);
  await pool?.query(`UPDATE items SET archived_at = now() WHERE id = ANY($1)`, [ids]);
  await pool?.end();
  await page?.context().close();
});

test("Aujourd'hui : un mail de 651 jours n'est plus proposé, et la page dit qu'il en reste d'anciens", async () => {
  await page.goto("/");
  await expect(todo().getByText(RECENT)).toBeVisible();
  await expect(todo().getByText(OLD)).toHaveCount(0);
  const older = todo().locator("[data-older-mails]");
  await expect(older).toContainText("de plus de 250 jours");
  await expect(older).toContainText(/n'est pas montré|ne sont pas montrés/);
  await expect(older.getByRole("link", { name: /Régler ou faire le ménage/ })).toHaveAttribute("href", "/reglages/mails#anciens");
  await expectNoA11yViolations(page);
});

test("Réglages › Mails : la limite se règle, et un vieux mail revient quand elle est plus longue", async () => {
  await page.goto("/reglages/mails#anciens");
  const form = page.getByRole("form", { name: "Limite d'âge des mails" });
  await expect(form.getByLabel("Ne plus proposer un mail après (jours)")).toHaveValue("250");
  await expect(panel()).toContainText("plus de 250 jours");
  await expectNoA11yViolations(page);
  await form.getByLabel("Ne plus proposer un mail après (jours)").fill("700");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await expect(panel().getByText("Limite enregistrée.")).toBeVisible();
  await expect.poll(async () => (await pool.query(`SELECT max_age_days FROM mail_age_settings`)).rows[0]?.max_age_days).toBe(700);
  await page.goto("/");
  await expect(todo().getByText(OLD)).toBeVisible();

  await page.goto("/reglages/mails#anciens");
  await form.getByLabel("Ne plus proposer un mail après (jours)").fill("250");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await expect(panel().getByText("Limite enregistrée.")).toBeVisible();
  await expect.poll(async () => (await pool.query(`SELECT max_age_days FROM mail_age_settings`)).rows[0]?.max_age_days).toBe(250);
});

test("ménage : les vieux mails passent « traités » après confirmation, puis le ménage s'annule", async () => {
  await page.goto("/reglages/mails#anciens");
  const count = Number(await panel().locator("[data-old-mails]").getAttribute("data-old-mails"));
  expect(count).toBeGreaterThanOrEqual(1);
  // Refuser la confirmation ne fait rien.
  page.once("dialog", (dialog) => void dialog.dismiss());
  await panel()
    .getByRole("button", { name: /^Marquer traités/ })
    .click();
  expect(await handled(oldId)).toBe(false);

  page.once("dialog", (dialog) => {
    expect(dialog.message()).toContain("Rien ne bouge chez Gmail ni Outlook");
    void dialog.accept();
  });
  await panel()
    .getByRole("button", { name: /^Marquer traités/ })
    .click();
  await expect(panel()).toContainText("Aucun mail à traiter n'a plus de 250 jours.");
  await expect(panel()).toContainText("Dernier ménage :");
  await expect.poll(() => handled(oldId)).toBe(true);
  // Le mail reste dans sa boîte : seul « traité » a changé.
  expect((await pool.query(`SELECT folder FROM mail_messages WHERE item_id = $1`, [oldId])).rows[0]).toEqual({ folder: "inbox" });
  await page.goto("/");
  await expect(todo().locator("[data-older-mails]")).toHaveCount(0);
  await expect(todo().getByText(RECENT)).toBeVisible();

  await page.goto("/reglages/mails#anciens");
  await panel().getByRole("button", { name: "Annuler ce ménage" }).click();
  await expect(panel()).toContainText("plus de 250 jours (le plus ancien");
  await expect.poll(() => handled(oldId)).toBe(false);
  await expect(panel().getByRole("button", { name: "Annuler ce ménage" })).toHaveCount(0);
});
