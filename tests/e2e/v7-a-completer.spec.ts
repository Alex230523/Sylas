import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { createItem } from "../../src/lib/items/items";
import { createPerson } from "../../src/domains/crm/people";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 08B : la file « À compléter » (C8, C12) et les langues parlées. Une question montre le fait,
 * la source et l'avant / après ; la réponse met la fiche à jour et s'annule ; la fiche pose ses propres questions et
 * garde l'historique de ses compléments. Données fictives, aucune IA, rien vers iCloud.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const tag = "e2e08b";
const created: string[] = [];
let rose = "";
let tim = "";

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
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ($1, 'gmail', 'Gmail e2e-08b', true, '{}') ON CONFLICT (id) DO NOTHING`,
    [`gmail-${tag}`],
  );
  rose = (
    await createPerson(
      pool,
      {
        givenName: "Rose",
        familyName: "Zorglub",
        jobTitle: "Bénévole",
        emails: [{ label: null, value: `rose-${tag}@example.test` }],
        inICloud: false,
      },
      "owner",
    )
  ).id;
  tim = (
    await createPerson(
      pool,
      { givenName: "Tim", familyName: "Zorglub", phones: [{ label: "mobile", value: "0470" }], inICloud: false },
      "owner",
    )
  ).id;
  const item = await createItem(
    pool,
    { kind: "mail", title: "Planning (e2e08b)", source: `gmail-${tag}`, externalId: `${tag}-1` },
    "owner",
  );
  created.push(item.id);
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, subject, snippet, body_text, received_at)
     VALUES ($1, $2, $3, 'inbox', 'Rose Zorglub', $4, 'Planning (e2e08b)', '', $5, now() - interval '2 days')`,
    [
      item.id,
      `gmail-${tag}`,
      `${tag}-p-1`,
      `rose-${tag}@example.test`,
      "Bonjour,\n\nÀ jeudi.\n\nRose Zorglub\nCoordinatrice des bénévoles | Club Zorglub",
    ],
  );
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM items WHERE id = ANY($1)`, [[...created, rose, tim]]).catch(() => {});
  await pool?.query(`DELETE FROM crm_queue_decisions WHERE person_id = ANY($1)`, [[rose, tim]]).catch(() => {});
  await pool?.query(`DELETE FROM connectors WHERE id = $1`, [`gmail-${tag}`]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("la file : fait, source, avant / après ; confirmer met la fiche à jour, Annuler remet l'ancienne valeur", async () => {
  await page.goto("/contacts/a-completer?filtre=questions");
  await expect(page.getByRole("heading", { name: "À compléter", level: 1 })).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Filtres de la file" }).getByRole("link", { name: /Questions récentes/ }),
  ).toHaveAttribute("aria-current", "page");
  const card = page.getByRole("article", { name: /Rose Zorglub$/ });
  await expect(card).toContainText("Cette signature indique une nouvelle fonction. Est-elle toujours actuelle ?");
  await expect(card).toContainText("Bénévole");
  await expect(card).toContainText("Coordinatrice des bénévoles · Club Zorglub");
  await expect(card.getByRole("link", { name: /^Mail du/ })).toHaveAttribute("href", `/mails/${created[0]}`);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-a-completer.png`, fullPage: true });

  await card.getByRole("button", { name: "Oui, mettre à jour : Rose Zorglub" }).click();
  const status = page.getByRole("status").filter({ hasText: /Fiche mise à jour/ });
  await expect(status).toContainText("Rose Zorglub");
  await expect(card).toHaveCount(0);
  await expect
    .poll(async () => (await pool.query(`SELECT job_title FROM crm_people WHERE item_id = $1`, [rose])).rows[0].job_title)
    .toBe("Coordinatrice des bénévoles");
  await status.getByRole("button", { name: "Annuler" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Ancienne valeur remise." })).toBeVisible();
  expect((await pool.query(`SELECT job_title, organization FROM crm_people WHERE item_id = $1`, [rose])).rows[0]).toEqual({
    job_title: "Bénévole",
    organization: null,
  });
});

test("la fiche pose ses questions et garde l'historique ; les langues parlées s'enregistrent et se cherchent", async () => {
  await page.goto(`/contacts/${tim}`);
  const panel = page.getByRole("region", { name: /^À compléter/ });
  const card = panel.getByRole("article", { name: /Ce numéro est-il complet/ });
  await card.getByRole("button", { name: /Corriger le numéro/ }).click();
  await card.getByLabel("Bonne valeur").fill("+32 470 12 34 56");
  await card.getByRole("button", { name: "Enregistrer" }).click();
  await expect
    .poll(async () => (await pool.query(`SELECT phones FROM crm_people WHERE item_id = $1`, [tim])).rows[0].phones)
    .toEqual([{ label: "mobile", value: "+32 470 12 34 56" }]);
  // Plus rien à demander sur cette fiche : le bloc disparaît (l'annulation reste dans l'historique).
  await expect(page.getByRole("region", { name: /^À compléter/ })).toHaveCount(0);
  await expectNoA11yViolations(page);

  await page.goto(`/contacts/${tim}?onglet=details`);
  const history = page.getByRole("list", { name: "Compléments et corrections de la fiche" });
  await expect(history).toContainText("Téléphones : « 0470 » → « +32 470 12 34 56 »");
  await expect(history).toContainText("corrigé");
  await page.getByText("Modifier la fiche").click();
  await page.getByLabel(/Langues parlées/).fill("néerlandais, anglais");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect
    .poll(async () => (await pool.query(`SELECT languages FROM crm_people WHERE item_id = $1`, [tim])).rows[0].languages)
    .toEqual(["néerlandais", "anglais"]);
  await page.goto(`/contacts/${tim}`);
  await expect(page.getByRole("region", { name: "Coordonnées" })).toContainText("néerlandais, anglais");

  await page.goto(`/recherche?q=${encodeURIComponent("Qui parle néerlandais ?")}`);
  await expect(page.getByRole("region", { name: /^Contacts/ }).getByRole("link", { name: "Tim Zorglub" })).toHaveAttribute(
    "href",
    `/contacts/${tim}`,
  );
});
