import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Téléphone (audit du 27/12/2026, G1 et G2) : les onglets tiennent sur une ligne qui défile, et Mails, Messages et
 * Contacts s'ouvrent sur leur contenu, le menu derrière un bouton. Sur ordinateur, rien ne change.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 1000 };

/** La page ne déborde pas en largeur : seule la barre d'onglets défile, pas l'écran. */
const noSideScroll = async () =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

/**
 * Ce qui dépasse du bord droit de l'écran sans être dans une zone qui défile : du contenu coupé, qu'on ne peut pas
 * atteindre. Une barre d'onglets sur une ligne ne doit jamais élargir la carte qui la contient.
 */
const cutOff = () =>
  page.evaluate(() => {
    const scrolls = (start: Element | null): boolean => {
      for (let el = start; el && el !== document.body; el = el.parentElement) {
        const style = getComputedStyle(el);
        if ((style.overflowX === "auto" || style.overflowX === "scroll") && el.scrollWidth > el.clientWidth) return true;
      }
      return false;
    };
    const found: string[] = [];
    for (const el of document.querySelectorAll("main *")) {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (box.width === 0 || box.height === 0 || style.position === "fixed" || style.visibility === "hidden") continue;
      if (box.right > window.innerWidth + 1 && !scrolls(el.parentElement)) {
        found.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} (bord droit à ${Math.round(box.right)} px)`);
      }
    }
    return found.slice(0, 5);
  });

/** Vrai si l'élément est entièrement dans la largeur visible de sa barre. */
const insideBar = (bar: string, item: string) =>
  page.evaluate(
    ([b, i]) => {
      const barBox = document.querySelector(b!)!.getBoundingClientRect();
      const box = document.querySelector(`${b} ${i}`)!.getBoundingClientRect();
      return box.left >= barBox.left - 1 && box.right <= barBox.right + 1;
    },
    [bar, item],
  );

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: PHONE,
  });
  page = await context.newPage();
});

test.afterAll(async () => {
  await page.context().close();
});

test("onglets d'un module : une seule ligne qui défile, l'onglet courant toujours visible", async () => {
  await page.goto("/voyages");
  const tabs = page.getByRole("navigation", { name: "Voyages" });
  await expect(tabs.getByRole("link")).toHaveCount(9);
  // Une ligne : la barre fait la hauteur d'un onglet (44 px), pas trois.
  expect((await tabs.boundingBox())!.height).toBeLessThan(60);
  await expect(tabs).toHaveAttribute("data-more", "end");
  expect(await insideBar(".module-tabs", '[aria-current="page"]')).toBe(true);
  await noSideScroll();
  await expectNoA11yViolations(page);

  // Le dernier onglet est hors de l'écran : on y va par un clic, et il se retrouve visible à l'arrivée.
  await tabs.getByRole("link", { name: "Sources et imports" }).click();
  await expect(page).toHaveURL(/\/voyages\/imports$/);
  await expect(tabs.getByRole("link", { name: "Sources et imports" })).toHaveAttribute("aria-current", "page");
  await expect.poll(() => insideBar(".module-tabs", '[aria-current="page"]')).toBe(true);
  await expect(tabs).toHaveAttribute("data-more", "start");
  await noSideScroll();
});

test("onglets d'une page : les vues des tâches sur une ligne", async () => {
  await page.goto("/taches");
  const views = page.getByRole("navigation", { name: "Vues des tâches" });
  expect((await views.boundingBox())!.height).toBeLessThan(60);
  await views.getByRole("link", { name: /^Faites/ }).click();
  await expect(page).toHaveURL(/vue=faites/);
  await expect.poll(() => insideBar('nav[aria-label="Vues des tâches"]', '[aria-current="page"]')).toBe(true);
  await noSideScroll();
});

test("Mails : la page s'ouvre sur la liste, les vues derrière un bouton qui se referme au choix", async () => {
  await page.goto("/mails");
  const toggle = page.getByRole("button", { name: /^Vue : À traiter/ });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const menu = page.locator("#vues-mails");
  await expect(menu).toBeHidden();
  // La liste commence dans le premier écran, sans faire défiler.
  const list = page.getByRole("heading", { level: 2, name: /^À traiter/ });
  await expect(list).toBeVisible();
  expect((await list.boundingBox())!.y).toBeLessThan(PHONE.height / 2);
  await expectNoA11yViolations(page);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(menu).toBeVisible();
  await expectNoA11yViolations(page);
  await menu.getByRole("link", { name: /^Boîte de réception/ }).click();
  await expect(page).toHaveURL(/vue=boite/);
  await expect(page.getByRole("button", { name: /^Vue : Boîte de réception/ })).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeHidden();
  await noSideScroll();
});

test("Messages : le menu est replié d'office, s'ouvre par son bouton et se referme au choix", async () => {
  await page.goto("/messages");
  const show = page.getByRole("button", { name: "Afficher le menu" });
  await expect(show).toHaveAttribute("aria-expanded", "false");
  const menu = page.locator("#menu-messages");
  await expect(menu).toBeHidden();
  await show.click();
  await expect(menu).toBeVisible();
  await expect(page.getByRole("button", { name: "Masquer le menu" })).toHaveAttribute("aria-expanded", "true");
  await expectNoA11yViolations(page);
  await menu.getByRole("link", { name: /^Non lus/ }).click();
  await expect(page).toHaveURL(/vue=/);
  await expect(menu).toBeHidden();
  await expect(page.getByRole("button", { name: "Afficher le menu" })).toBeVisible();
  await noSideScroll();
});

test("Aujourd'hui : le tableau de la semaine s'atteint au clavier", async () => {
  await page.goto("/");
  const week = page.getByRole("group", { name: "Tableau : Ma semaine" });
  await week.focus();
  await expect(week).toBeFocused();
  await expectNoA11yViolations(page);
});

test("Contacts : les raccourcis de l'en-tête sur une ligne", async () => {
  await page.goto("/contacts");
  const links = page.locator(".quick-links");
  // « Mon réseau » et « Carte » ne font plus qu'un raccourci : « Ma carte » (29/12/2026). Cinq raccourcis fixes ;
  // « Fiches proposées » s'y ajoute quand il y a quelqu'un à proposer.
  await expect(links.getByRole("link", { name: /^Doublons/ })).toBeVisible();
  const count = await links.getByRole("link").count();
  expect(count === 5 || count === 6).toBe(true);
  // 01/01/2027 : des boutons, les mêmes partout, plus des mots bleus suivis d'une flèche.
  expect(await links.locator("a.btn.small").count()).toBe(count);
  await expect(links).not.toContainText("→");
  expect((await links.boundingBox())!.height).toBeLessThan(60);
  await noSideScroll();
  await expectNoA11yViolations(page);
});

test("aucun contenu coupé au bord droit sur les pages qui ont des onglets", async () => {
  for (const path of [
    "/",
    "/messages",
    "/mails",
    "/taches",
    "/contacts",
    "/voyages",
    "/sante",
    "/sante/mesures",
    "/finances",
    "/finances/transactions",
    "/hub",
    "/streameo",
    "/assistant/textes",
    "/inventaire/bibliotheque",
  ]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    expect(await cutOff(), path).toEqual([]);
    await noSideScroll();
  }
});

test("ordinateur : rien ne change (menus ouverts, onglets sans défilement)", async () => {
  await page.setViewportSize(DESKTOP);
  await page.goto("/voyages");
  await expect(page.getByRole("navigation", { name: "Voyages" })).toHaveAttribute("data-more", "none");
  await page.goto("/mails");
  await expect(page.locator("#vues-mails")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Vue :/ })).toBeHidden();
  await page.goto("/messages");
  await expect(page.locator("#menu-messages")).toBeVisible();
  await expect(page.getByRole("button", { name: "Masquer le menu" })).toHaveAttribute("aria-expanded", "true");
});
