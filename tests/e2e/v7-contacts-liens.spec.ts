import { expect, test, type Page } from "@playwright/test";
import { createPerson } from "../../src/domains/crm/people";
import { createPool, type Pool } from "../../src/lib/db";
import { createItem } from "../../src/lib/items/items";
import { localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 14C : opérations de Finances d'une personne (proposées, reliées, écartées, dissociées) et proche
 * noté qui mène à sa fiche. Données fictives ; IBAN d'exemple des documentations publiques.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let lou = "";
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-liens-${name}.png`, fullPage: true });
};
const details = () => page.goto(`/contacts/${lou}?onglet=details`);
const box = (name: string) => page.getByRole("dialog", { name });
const privatePanel = () => page.getByRole("region", { name: "Privé", exact: true });
const openPrivate = () => privatePanel().getByText("Notes privées et coordonnées bancaires").click();
const linked = () => privatePanel().getByRole("list", { name: "Opérations reliées" });
const proposed = () => privatePanel().getByRole("list", { name: "Opérations proposées" });

async function operation(id: string, title: string, imported: string, cents: number) {
  const item = await createItem(pool, { kind: "transaction", title, source: "e2e-14c", externalId: id }, "owner");
  await pool.query(
    `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, imported_payee, fingerprint)
     VALUES ($1, 'e2e-14c', $2, 'compte', $3, $4, $5, $6, 'x')`,
    [item.id, id, localDate(), cents, title, imported],
  );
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
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await pool.query(`INSERT INTO connectors (id, kind, label, enabled) VALUES ('e2e-14c', 'demo-finances', 'Fictif 14c', false)`);
  lou = (await createPerson(pool, { givenName: "Lou", familyName: "Quatorzec", inICloud: false }, "owner")).id;
  await createPerson(pool, { givenName: "Sacha", familyName: "Quatorzec", inICloud: false }, "owner");
  await operation("exact", "Virement fictif", "BE68 5390 0754 7034", 2500);
  await operation("nom", "Quatorzec Lou", "QUATORZEC LOU", -4000);
});

test.afterAll(async () => {
  await pool?.query("DELETE FROM connectors WHERE id = 'e2e-14c'").catch(() => {});
  await pool
    ?.query("UPDATE items SET archived_at = now() WHERE (title LIKE '%Quatorzec%' OR source = 'e2e-14c') AND archived_at IS NULL")
    .catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("opérations : proposées avec leur raison, reliées, vues depuis Finances, dissociées, écartées", async () => {
  await details();
  await openPrivate();
  // Sans compte noté, seul le nom parle.
  await expect(proposed().getByRole("listitem")).toHaveCount(1);
  await privatePanel().getByRole("button", { name: "Ajouter un compte" }).click();
  await box("Coordonnées bancaires").getByLabel("IBAN").fill("BE68 5390 0754 7034");
  await box("Coordonnées bancaires").getByRole("button", { name: "Enregistrer" }).click();
  await expect(proposed().getByRole("listitem")).toHaveCount(2);
  await expect(proposed().getByRole("listitem").first()).toContainText(/compte reconnu.*Virement fictif/);
  await expect(proposed().getByRole("listitem").last()).toContainText(/nom seulement.*Quatorzec Lou/);
  await capture("proposees");
  await expectNoA11yViolations(page);

  await proposed().getByRole("button", { name: "Relier Virement fictif" }).click();
  await expect(linked().getByRole("listitem")).toHaveCount(1);
  await expect(privatePanel()).toContainText(/1 opération reliée.*25,00/);
  await proposed().getByRole("button", { name: "Écarter Quatorzec Lou" }).click();
  await expect(proposed()).toHaveCount(0);

  await linked().getByRole("link", { name: "Virement fictif" }).click();
  await expect(page.getByRole("link", { name: /Lou Quatorzec/ }).first()).toBeVisible();
  await details();
  await openPrivate();
  await linked().getByRole("button", { name: "Dissocier Virement fictif" }).click();
  await expect(proposed().getByRole("listitem")).toHaveCount(1);
  await expect(linked()).toHaveCount(0);
  expect((await pool.query("SELECT count(*)::int AS n FROM finance_transactions WHERE connector_id = 'e2e-14c'")).rows[0].n).toBe(2);
});

test("un proche noté mène à sa fiche, et le lien se déclare une seule fois", async () => {
  await details();
  const panel = page.getByRole("region", { name: /^Détails/ });
  await panel.getByRole("button", { name: "Ajouter un détail" }).click();
  const form = box("Ajouter un détail");
  await form.getByLabel("Champ").selectOption({ label: "Conjoint ou partenaire" });
  await form.getByLabel(/^Sa fiche/).fill("Sacha");
  await form.getByRole("button", { name: /Sacha Quatorzec/ }).click();
  await expect(form.getByLabel("Valeur", { exact: true })).toHaveValue("Sacha Quatorzec");
  await form.getByRole("checkbox", { name: /^Déclarer aussi ce lien/ }).check();
  await capture("proche");
  await expectNoA11yViolations(page);
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await expect(form).toHaveCount(0);
  await expect(panel.getByRole("link", { name: "Sacha Quatorzec" })).toBeVisible();
  const links = await pool.query("SELECT 1 FROM crm_links WHERE $1 IN (from_person_id, to_person_id)", [lou]);
  expect(links.rowCount).toBe(1);
  await panel.getByRole("link", { name: "Sacha Quatorzec" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Sacha Quatorzec/ })).toBeVisible();
});

test("téléphone en sombre, sans débordement ; Finances éteint, plus rien ne se propose", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await details();
  await openPrivate();
  await expect(proposed().getByRole("listitem")).toHaveCount(1);
  await capture("telephone");
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await pool.query(
    "INSERT INTO module_settings (module_id, enabled) VALUES ('finances', false) ON CONFLICT (module_id) DO UPDATE SET enabled = false",
  );
  try {
    await details();
    await openPrivate();
    await expect(privatePanel()).toContainText("•••• 7034");
    await expect(privatePanel()).not.toContainText("Opérations de Finances");
  } finally {
    await pool.query("UPDATE module_settings SET enabled = true WHERE module_id = 'finances'");
  }
});
