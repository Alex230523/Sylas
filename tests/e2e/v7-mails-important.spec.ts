import { expect, test, type Page } from "@playwright/test";
import { createItem } from "../../src/lib/items/items";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/** Communication V7, étape 11B : suggestions « Important » (motif, Valider, Ignorer, Annuler). Données fictives. */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const ids: string[] = [];
const account = "e2e-11b";
const box = () => page.getByRole("region", { name: "Suggestions Important" });
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES
    ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-important-${name}.png` })
    : Promise.resolve();

async function mail(key: string, subject: string, urgency: number) {
  const item = await createItem(pool, { kind: "mail", title: subject, source: account, externalId: key }, `connector:${account}`);
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, subject, snippet, body_text, attachments, received_at, is_read)
     VALUES ($1, $2, $3, 'inbox', 'Noa Essai', 'noa@example.test', $4, 'Extrait fictif', 'Texte fictif.', '[]', now(), true)`,
    [item.id, account, key, subject],
  );
  await pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, needs_reply) VALUES ($1, 'done', 'action', $2, 'rules', true)`,
    [item.id, urgency],
  );
  ids.push(item.id);
  return item.id;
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
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ($1, 'gmail', 'Gmail e2e-11b', false, '{"address":"alex@example.test","provider":"google"}')
     ON CONFLICT (id) DO NOTHING`,
    [account],
  );
  await mail("u1", "Accord à donner ce soir (11b)", 4);
  await mail("u2", "Salle fermée demain (11b)", 4);
  await mail("n", "Simple question (11b)", 2);
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM mail_outbox WHERE connector_id = $1`, [account]);
  await pool?.query(`UPDATE items SET archived_at = now() WHERE id = ANY($1)`, [ids]);
  await pool?.end();
  await page?.context().close();
});

test("Important : la suggestion dit pourquoi, n'entre dans la liste qu'une fois validée", async () => {
  await page.goto(`/mails?vue=important&compte=${account}`);
  await expect(box().getByRole("listitem")).toHaveCount(2);
  await expect(box()).toContainText("Jugé critique par le tri");
  await expect(box()).not.toContainText("Simple question");
  await expect(page.locator(".conv-row")).toHaveCount(0);
  await expectNoA11yViolations(page);
  await capture("vue");
  await box().getByRole("button", { name: "Valider comme important : Accord à donner ce soir (11b)" }).click();
  await expect(page.locator(".conv-row").filter({ hasText: "Accord à donner ce soir (11b)" })).toHaveCount(1);
  await expect(box().getByRole("listitem")).toHaveCount(1);
});

test("dans le fil : Ignorer retire la suggestion, Annuler la remet, puis elle ne revient plus", async () => {
  await page.goto(`/mails?vue=boite&compte=${account}&fil=${ids[1]}`);
  await expect(box()).toContainText("Important ?");
  await capture("fil");
  await box().getByRole("button", { name: "Ignorer" }).click();
  await expect(box().getByRole("status")).toContainText("Suggestion ignorée.");
  await box().getByRole("button", { name: "Annuler" }).click();
  await expect(box().getByRole("button", { name: "Valider" })).toBeVisible();
  await box().getByRole("button", { name: "Ignorer" }).click();
  await expect(box().getByRole("status")).toBeVisible();
  await page.goto(`/mails?vue=important&compte=${account}`);
  await expect(page.locator(".conv-row")).toHaveCount(1);
  await expect(box()).toHaveCount(0);
});

test("sur un téléphone, en sombre : les boutons restent dans l'écran", async () => {
  await pool.query(`DELETE FROM mail_important_dismissals WHERE connector_id = $1`, [account]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`/mails?vue=important&compte=${account}`);
  await expect(box().getByRole("listitem")).toHaveCount(1);
  await box().scrollIntoViewIfNeeded();
  await capture("telephone-sombre");
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
