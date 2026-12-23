import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { addLink, addPersonRole } from "../../src/domains/crm/identities";
import { createPerson } from "../../src/domains/crm/people";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 09B (C10) : « Mon réseau » (couronnes, fenêtre ancrée au nœud, « Pourquoi ici ? »,
 * proximité choisie avec confirmation et Annuler, importance des groupes) et la vue Relationnelle d'une fiche
 * (centrée sur la personne, toi identifiable, « Revenir à moi », degré suivant sur demande). Données fictives.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const ids: Record<string, string> = {};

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
  for (const [key, given] of [
    ["iris", "Iris"],
    ["jade", "Jade"],
    ["noe", "Noé"],
  ] as const)
    ids[key] = (await createPerson(pool, { givenName: given, familyName: "Réseau e2e09", inICloud: false }, "owner")).id;
  await addPersonRole(pool, { personId: ids.iris!, typeId: "partenaire-vie" }, "owner");
  await addPersonRole(pool, { personId: ids.jade!, typeId: "ami-proche" }, "owner");
  await addLink(pool, { from: { personId: ids.iris! }, to: { personId: ids.jade! }, typeId: "parent" }, "owner");
  await addLink(pool, { from: { personId: ids.jade! }, to: { personId: ids.noe! }, typeId: "ami" }, "owner");
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM crm_network_groups WHERE group_key = 'couple'`).catch(() => {});
  await pool?.query(`DELETE FROM items WHERE id = ANY($1)`, [Object.values(ids)]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("Mon réseau : couronnes, « Pourquoi ici ? », proximité choisie puis annulée, importance d'un groupe", async () => {
  await page.goto("/contacts/reseau");
  await expect(page.getByRole("heading", { name: "Mon réseau", level: 1 })).toBeVisible();
  const map = page.getByRole("group", { name: "Carte de ton réseau" });
  const iris = map.getByRole("button", { name: "Iris Réseau e2e09, Cercle intime" });
  await expect(iris).toBeVisible();
  await expect(map.getByRole("img", { name: /Iris Réseau e2e09 est parent de Jade Réseau e2e09/ })).toHaveCount(1);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-reseau.png`, fullPage: true });

  await iris.click();
  const card = page.getByRole("region", { name: "Fiche compacte : Iris Réseau e2e09" });
  await expect(card).toContainText("Cercle intime · suggestion");
  await card.getByText("Pourquoi ici ?").click();
  await expect(card).toContainText("Type déclaré : Partenaire");
  await card.getByLabel("Modifier la proximité").selectOption("4");
  await expect(card).toContainText("Passera dans « Connaissance »");
  await card.getByRole("button", { name: "Confirmer" }).click();
  const status = page.getByRole("status").filter({ hasText: "placée dans « Connaissance »" });
  await expect(status).toBeVisible();
  await expect
    .poll(
      async () => (await pool.query(`SELECT manual_level FROM crm_network_people WHERE person_id = $1`, [ids.iris])).rows[0]?.manual_level,
    )
    .toBe(4);
  await status.getByRole("button", { name: "Annuler" }).click();
  await expect
    .poll(
      async () => (await pool.query(`SELECT manual_level FROM crm_network_people WHERE person_id = $1`, [ids.iris])).rows[0]?.manual_level,
    )
    .toBeNull();

  await page.getByLabel("Importance personnelle : Couple").selectOption("majeur");
  await expect
    .poll(
      async () =>
        (await pool.query(`SELECT importance FROM crm_network_groups WHERE group_key = 'couple' AND dimension = 'personnelle'`)).rows[0]
          ?.importance,
    )
    .toBe("majeur");
  await expect(page.getByRole("region", { name: /Le réseau en liste/ })).toContainText("Iris Réseau e2e09");
});

test("vue Relationnelle : centrée sur la fiche, toi identifiable, degré suivant sur demande", async () => {
  await page.goto(`/contacts/${ids.iris}?fiche=relationnelle`);
  const panel = page.getByRole("region", { name: /Carte des relations/ });
  await expect(panel.getByRole("link", { name: "Revenir à moi" })).toHaveAttribute("href", "/contacts/reseau");
  const map = panel.getByRole("group", { name: "Carte des relations de la fiche" });
  await expect(map.getByRole("button", { name: "Toi" })).toBeVisible();
  await expect(map.getByRole("img", { name: /Pour toi : Partenaire/ })).toHaveCount(1);
  await map.getByRole("button", { name: /^Jade Réseau e2e09/ }).click();
  const card = page.getByRole("region", { name: "Fiche compacte : Jade Réseau e2e09" });
  await card.getByRole("button", { name: "Montrer ses relations" }).click();
  await expect(page.getByRole("status").filter({ hasText: "1 relation de Jade Réseau e2e09 ajoutée" })).toBeVisible();
  await expect(map.getByRole("button", { name: /^Noé Réseau e2e09/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-reseau-fiche.png`, fullPage: true });
});
