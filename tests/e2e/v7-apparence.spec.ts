import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 03 : le thème (Système, Clair, Sombre) sans éclair, le fond et la transparence
 * essayés puis appliqués, le rail compact ou déplié, son volet et ses infobulles, la poignée des colonnes,
 * et le même langage visuel sur Mails, Contacts et Messages aux largeurs cibles. Données fictives seulement ;
 * l'apparence d'origine est rendue à la fin.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const folder = process.env.SYLAS_E2E_CAPTURES;
// Une image PNG fictive de 1 × 1 pixel, écrite sous un chemin ASCII.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

async function resetAppearance() {
  await pool.query("DELETE FROM appearance_settings");
  await pool.query("DELETE FROM appearance_wallpaper");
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
  await resetAppearance();
});

test.afterAll(async () => {
  await resetAppearance().catch(() => undefined);
  await pool?.end();
  await page?.context().close();
});

const root = (name: string) => page.evaluate((n) => document.documentElement.getAttribute(n), name);
const bg = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());

test("le thème Système suit l'appareil sans recharger, et la première image est déjà la bonne", async () => {
  await page.emulateMedia({ colorScheme: "dark" });
  // Le HTML arrive déjà avec son thème : rien à attendre d'un script.
  const response = await page.request.get("/reglages/apparence");
  expect(await response.text()).toMatch(/<html[^>]*data-theme="system"/);
  await page.goto("/reglages/apparence");
  await expect(page.getByRole("heading", { name: "Apparence", level: 1 })).toBeVisible();
  expect(await bg()).toBe("#080b16");
  await page.emulateMedia({ colorScheme: "light" });
  expect(await bg()).toBe("#eef2f7");
  await expectNoA11yViolations(page);
});

test("un thème s'essaie, s'annule, puis s'applique et reste après rechargement", async () => {
  await page.goto("/reglages/apparence");
  await page.getByText("Sombre", { exact: true }).click();
  expect(await root("data-theme")).toBe("dark");
  await page.getByRole("button", { name: "Annuler" }).click();
  expect(await root("data-theme")).toBe("system");

  await page.getByText("Sombre", { exact: true }).click();
  await page.getByRole("button", { name: "Appliquer" }).click();
  await expect(page.getByText("Apparence enregistrée.")).toBeVisible();
  await page.reload();
  expect(await root("data-theme")).toBe("dark");
  expect(await bg()).toBe("#080b16");
  // Le sombre passe l'analyse WCAG sur les trois écrans de la communication.
  await expectNoA11yViolations(page);
  for (const path of ["/mails", "/contacts", "/messages"]) {
    await page.goto(path);
    await expectNoA11yViolations(page);
  }
});

test("quitter la page sans appliquer rend l'apparence enregistrée", async () => {
  await page.goto("/reglages/apparence");
  await page.getByText("Clair", { exact: true }).click();
  expect(await root("data-theme")).toBe("light");
  // Le nom du lien porte aussi le compteur des mails à traiter (« Mails 3 mails à traiter ») quand il y en a.
  await page
    .getByRole("navigation", { name: "Navigation principale" })
    .getByRole("link", { name: /^Mails( \d+ mails? à traiter)?$/ })
    .click();
  await expect(page).toHaveURL(/\/mails$/);
  expect(await root("data-theme")).toBe("dark");
});

test("la transparence règle le verre, et 0 % rend les surfaces opaques", async () => {
  await page.goto("/reglages/apparence");
  const slider = page.getByRole("slider", { name: /Transparence des panneaux/ });
  await slider.fill("30");
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--glass-panel"))).toBe("70%");
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--glass-reader"))).toBe("98%");
  await slider.fill("0");
  expect(await root("data-glass")).toBe("opaque");
  const frame = await page.locator(".content").evaluate((el) => getComputedStyle(el, "::before").backdropFilter);
  expect(frame).toBe("none");
  await page.getByRole("button", { name: "Annuler" }).click();
  expect(await root("data-glass")).toBe("frosted");
});

test("une image de fond privée s'importe, s'applique, puis se supprime", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sylas-fond-"));
  const file = join(dir, "fond.png");
  writeFileSync(file, PNG);
  await page.goto("/reglages/apparence");
  await expect(page.getByLabel(/Mon image \(à importer\)/)).toBeDisabled();
  await page.getByLabel(/Importer une image/).setInputFiles(file);
  await expect(page.getByText(/Image importée/)).toBeVisible();
  await expect(page.getByLabel("Mon image", { exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Appliquer" }).click();
  await expect(page.getByText("Apparence enregistrée.")).toBeVisible();
  await page.reload();
  expect(await root("data-wallpaper")).toBe("custom");
  const url = await page.evaluate(() => document.documentElement.style.getPropertyValue("--wallpaper-image"));
  expect(url).toMatch(/\/api\/reglages\/apparence\/fond\?v=[0-9a-f]{16}/);
  // L'image n'est servie qu'au propriétaire, sans contenu actif.
  const image = await page.request.get(url.match(/\/api[^")]+/)![0]);
  expect(image.headers()["content-type"]).toBe("image/png");
  expect(image.headers()["content-security-policy"]).toContain("sandbox");
  const anonymous = await page.context().browser()!.newContext({ baseURL: E2E_BASE_URL });
  expect((await anonymous.request.get(url.match(/\/api[^")]+/)![0])).status()).toBe(401);
  await anonymous.close();

  await page.getByRole("button", { name: "Supprimer mon image" }).click();
  await expect(page.getByText("Image supprimée de SYLAS.")).toBeVisible();
  await page.reload();
  expect(await root("data-wallpaper")).toBe("aurore");
});

test("« Réinitialiser » rend Système, Aurore et 36 %", async () => {
  await page.goto("/reglages/apparence");
  await page.getByRole("button", { name: "Réinitialiser" }).click();
  await expect(page.getByText("Apparence d'origine rétablie.")).toBeVisible();
  await page.reload();
  expect(await root("data-theme")).toBe("system");
  expect(await root("data-wallpaper")).toBe("aurore");
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--glass-panel"))).toBe("64%");
});

test("le menu : déplié au départ (232 px) ; replié, 72 px, un volet par section au clic seulement, des infobulles ; le choix mémorisé", async () => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const rail = page.locator(".side");
  // Déplié par défaut depuis le style Givre (ADR 0057) ; on le replie pour vérifier le menu compact.
  expect(Math.round((await rail.boundingBox())!.width)).toBe(232);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/reglages/apparence") && r.ok()),
    page.getByRole("button", { name: "Replier le menu" }).click(),
  ]);
  await expect.poll(async () => Math.round((await rail.boundingBox())!.width)).toBe(72);
  const menu = page.getByRole("navigation", { name: "Navigation principale" });
  // Les pictogrammes gardent leur nom pour les lecteurs d'écran.
  await expect(menu.getByRole("link", { name: "Contacts", exact: true })).toBeVisible();

  // Le survol ne déplie rien ; le clic ouvre le volet à côté du rail ; Échap le ferme et rend le focus.
  const maison = menu.getByRole("button", { name: /^Maison/ });
  await maison.hover();
  await page.waitForTimeout(600);
  await expect(maison).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".rail-tip")).toHaveText("Maison");
  await maison.click();
  await expect(maison).toHaveAttribute("aria-expanded", "true");
  const flyout = page.locator(".side-modules[data-flyout]");
  await expect(flyout.getByRole("link", { name: "Courses", exact: true })).toBeVisible();
  expect((await flyout.boundingBox())!.x).toBeGreaterThan(72);
  await expectNoA11yViolations(page);
  await page.keyboard.press("Escape");
  await expect(maison).toHaveAttribute("aria-expanded", "false");
  await expect(maison).toBeFocused();
  // Au clavier, l'infobulle vient tout de suite.
  await page.keyboard.press("Tab");
  await expect(page.locator(".rail-tip")).toBeVisible();

  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/reglages/apparence") && r.ok()),
    page.getByRole("button", { name: "Déplier le menu" }).click(),
  ]);
  await expect.poll(async () => Math.round((await rail.boundingBox())!.width)).toBe(232);
  await page.reload();
  expect(await root("data-rail")).toBe("expanded");
  expect(Math.round((await rail.boundingBox())!.width)).toBe(232);
  await expectNoA11yViolations(page);
});

test("la poignée des colonnes : flèches de 8 px, bornes, double-clic, mémorisée par format", async () => {
  await page.goto("/messages");
  const handle = page.getByRole("separator", { name: "Largeur de la liste des conversations" });
  if (!(await handle.count())) test.skip(true, "module Messages coupé dans cette base");
  await expect(handle).toHaveAttribute("aria-valuenow", "360");
  await handle.focus();
  await page.keyboard.press("ArrowRight");
  await expect(handle).toHaveAttribute("aria-valuenow", "368");
  await page.keyboard.press("End");
  await expect(handle).toHaveAttribute("aria-valuenow", "520");
  await page.keyboard.press("Home");
  await expect(handle).toHaveAttribute("aria-valuenow", "292");
  await expect
    .poll(async () => (await pool.query(`SELECT pane_sizes FROM appearance_settings`)).rows[0]?.pane_sizes)
    .toEqual({ "messages@large": { liste: 292 } });
  await page.reload();
  await expect(handle).toHaveAttribute("aria-valuenow", "292");
  await handle.dblclick();
  await expect(handle).toHaveAttribute("aria-valuenow", "360");
  await expect.poll(async () => (await pool.query(`SELECT pane_sizes FROM appearance_settings`)).rows[0]?.pane_sizes).toEqual({});
});

test("Mails, Contacts et Messages parlent le même langage visuel aux largeurs cibles", async () => {
  for (const width of [1440, 1280, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
    for (const path of ["/mails", "/contacts", "/messages"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      // Rien ne déborde sur le côté ; le rail n'existe que sur ordinateur.
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const frame = await page.locator(".content").evaluate((el) => {
        const style = getComputedStyle(el);
        return { radius: style.borderTopLeftRadius, filter: style.backdropFilter, transform: style.transform };
      });
      // Plus de grand cadre depuis le style Givre (ADR 0057) : le contenu est posé sur le fond, à toutes les largeurs.
      expect(frame.radius).toBe("0px");
      // Ni flou ni transformation sur le contenu : les fenêtres et menus « fixes » restent placés sur l'écran.
      expect([frame.filter, frame.transform]).toEqual(["none", "none"]);
      if (folder) await page.screenshot({ path: `${folder}/v7-03-${path.slice(1)}-${width}.png`, fullPage: false });
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expectNoA11yViolations(page);
});
