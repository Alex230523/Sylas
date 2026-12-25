import { expect, test, type Locator, type Page } from "@playwright/test";
import { addPersonRole } from "../../src/domains/crm/identities";
import { createPerson } from "../../src/domains/crm/people";
import { createPool, type Pool } from "../../src/lib/db";
import { createItem } from "../../src/lib/items/items";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 14B : la photo d'une personne, choisie et cadrée sur sa fiche, puis visible dans l'annuaire,
 * les favoris, le réseau et les mails. Image dessinée par le test, données fictives ; rien ne part vers iCloud.
 */
test.describe.configure({ mode: "serial" });

const account = "e2e-14b";
let page: Page;
let pool: Pool;
let lou = "";
let mailId = "";
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-photos-${name}.png` });
};
/** L'image est chargée pour de vrai, pas seulement écrite dans la page. */
const shown = (image: Locator) =>
  expect.poll(() => image.evaluate((node) => (node instanceof HTMLImageElement ? node.complete && node.naturalWidth : 0))).toBe(384);

/** Une image de deux moitiés, rouge puis bleue, avec un repère de lieu dans ses métadonnées. */
async function picture(): Promise<Buffer> {
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 400;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#d00000";
    context.fillRect(0, 0, 400, 400);
    context.fillStyle = "#0000d0";
    context.fillRect(400, 0, 400, 400);
    return canvas.toDataURL("image/jpeg", 0.95).split(",")[1]!;
  });
  const jpeg = Buffer.from(data, "base64");
  const comment = Buffer.from("GPS-FICTIF-50.85-4.35");
  const segment = Buffer.concat([Buffer.from([0xff, 0xfe, 0, comment.length + 2]), comment]);
  return Buffer.concat([jpeg.subarray(0, 2), segment, jpeg.subarray(2)]);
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
  lou = (
    await createPerson(
      pool,
      { givenName: "Lou", familyName: "Portrait (e2e-14b)", inICloud: false, emails: [{ label: null, value: "lou.e2e14b@example.test" }] },
      "owner",
    )
  ).id;
  await pool.query("UPDATE crm_people SET favorite_at = now() WHERE item_id = $1", [lou]);
  await addPersonRole(pool, { personId: lou, typeId: "ami" }, "owner");
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ($1, 'gmail', 'Gmail e2e-14b', true, '{"address":"alex.e2e14b@example.test","provider":"google"}')
     ON CONFLICT (id) DO UPDATE SET enabled = true`,
    [account],
  );
  const mail = await createItem(
    pool,
    { kind: "mail", title: "Portrait (e2e-14b)", source: account, externalId: "p1" },
    `connector:${account}`,
  );
  mailId = mail.id;
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, to_addresses, subject, body_text, received_at, is_read)
     VALUES ($1, $2, 'p1', 'inbox', 'Lou Portrait', 'lou.e2e14b@example.test', '[]', 'Portrait (e2e-14b)', 'Bonjour', now(), true)`,
    [mailId, account],
  );
  await pool.query(`INSERT INTO mail_triage (item_id, status, skip_reason) VALUES ($1, 'skipped', 'exemple fictif')`, [mailId]);
});

test.afterAll(async () => {
  await pool?.query("UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-14b)%' AND archived_at IS NULL").catch(() => {});
  await pool?.query("DELETE FROM connectors WHERE id = $1", [account]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("choisir, cadrer, enregistrer : l'image est redessinée, sans ses métadonnées", async () => {
  await page.goto(`/contacts/${lou}`);
  await page.getByRole("button", { name: "Ajouter une photo de Lou Portrait (e2e-14b)" }).click();
  const box = page.getByRole("dialog", { name: "Photo" });
  await box
    .getByLabel("Choisir une image")
    .setInputFiles({ name: "note.txt", mimeType: "image/png", buffer: Buffer.from("pas une image") });
  await expect(box.getByRole("alert")).toContainText("ne s'ouvre pas");
  await expect(box.getByRole("button", { name: "Enregistrer" })).toHaveCount(0);

  const original = await picture();
  await box.getByLabel("Choisir une image").setInputFiles({ name: "lou.jpg", mimeType: "image/jpeg", buffer: original });
  await expect(box.getByRole("img", { name: "Aperçu de la photo" })).toBeVisible();
  // Tout à droite : le carré ne montre plus que la moitié bleue.
  await box.getByLabel("Cadrage").fill("100");
  await expectNoA11yViolations(page);
  await capture("cadrage");
  await box.getByRole("button", { name: "Enregistrer" }).click();
  await expect(box).toHaveCount(0);
  const trigger = page.getByRole("button", { name: "Changer la photo de Lou Portrait (e2e-14b)" });
  await shown(trigger.locator("img"));

  const row = (await pool.query<{ bytes: Buffer }>("SELECT bytes FROM crm_person_photos WHERE person_item_id = $1", [lou])).rows[0]!;
  expect(original.includes("GPS-FICTIF")).toBe(true);
  expect(row.bytes.includes("GPS-FICTIF")).toBe(false);
  const pixel = await trigger.locator("img").evaluate((node) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 384;
    const context = canvas.getContext("2d")!;
    context.drawImage(node as HTMLImageElement, 0, 0);
    return [...context.getImageData(20, 190, 1, 1).data];
  });
  expect(pixel[2]!).toBeGreaterThan(150);
  expect(pixel[0]!).toBeLessThan(80);
  await expectNoA11yViolations(page);
});

test("la même photo dans l'annuaire, les favoris, le réseau et les mails", async () => {
  await page.goto("/contacts?q=Portrait%20(e2e-14b)");
  await shown(page.locator(`#carte-${lou} .avatar img`));
  await page.goto("/contacts");
  await shown(
    page
      .getByRole("region", { name: "Favoris" })
      .getByRole("link", { name: /Lou Portrait/ })
      .locator("img"),
  );
  await capture("annuaire");
  await page.goto("/contacts/reseau");
  await expect(page.locator(`svg image[href*="${lou}"]`)).toHaveCount(1);
  await capture("reseau");
  await page.goto(`/mails?vue=boite&fil=${mailId}`);
  await shown(page.locator(`#message-${mailId} .avatar img`));
  await shown(page.locator(".conv-list li").filter({ hasText: "Portrait (e2e-14b)" }).locator(".avatar img"));
  await capture("mails");
  await expectNoA11yViolations(page);
});

test("sans session, aucune photo ; un autre site ne peut rien changer", async ({ browser }) => {
  const stranger = await browser.newContext({ baseURL: E2E_BASE_URL, storageState: { cookies: [], origins: [] } });
  expect((await stranger.request.get(`/api/people/${lou}/photo`)).status()).toBe(401);
  await stranger.close();
  const forged = await page.request.delete(`/api/people/${lou}/photo`, { headers: { origin: "https://pirate.example.test" } });
  expect(forged.status()).toBe(403);
});

test("téléphone en sombre, puis retrait : les initiales reviennent", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`/contacts/${lou}`);
  await page.getByRole("button", { name: /^Changer la photo/ }).click();
  const box = page.getByRole("dialog", { name: "Photo" });
  await expectNoA11yViolations(page);
  await capture("telephone");
  page.once("dialog", (d) => void d.accept());
  await box.getByRole("button", { name: "Retirer la photo" }).click();
  await expect(page.getByRole("button", { name: /^Ajouter une photo/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
