import { expect, test, type Locator, type Page } from "@playwright/test";
import { runAction } from "../../src/actions/run";
import { createPool, type Pool } from "../../src/lib/db";
import { localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Plan unique 07 : les clics et les fenêtres, sans jamais recharger la page.
 * Aujourd'hui → carte projet → fermer → même carte → précédent → /hub →
 * autre carte → Hall of Fame → trophée, dix fois ; puis la même chose après
 * une veille, un aller-retour chez un fournisseur (OAuth), une perte de réseau
 * et une session expirée. Chaque étape distingue une vraie cible (la carte
 * entière, le trophée d'Aujourd'hui) d'un titre décoratif (le trophée de la
 * page Hall of Fame, qui n'ouvre rien), et une erreur réseau d'une navigation
 * bloquée : à la fin de chaque étape, aucune fenêtre ouverte ne reste en
 * couche supérieure et le focus est sur la carte qui l'avait ouverte.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let trophyId = "";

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
  const created = await runAction(pool, { kind: "owner" }, "hof.trophy.create", {
    title: "Trophée d'essai (e2e-07)",
    category: "vie",
    earnedOn: localDate(),
  });
  trophyId = created.id;
});

test.afterAll(async () => {
  if (trophyId) await runAction(pool, { kind: "owner" }, "hof.trophy.remove", { id: trophyId }).catch(() => undefined);
  await pool?.query(`DELETE FROM allowances WHERE note LIKE '%(e2e-07)'`);
  await pool?.end();
  await page?.context().close();
});

const card = (name: string, on: Page = page) => on.getByRole("region", { name: /^Projets/ }).getByRole("link", { name, exact: true });
const nav = (name: RegExp) => page.getByRole("navigation").getByRole("link", { name }).first();

/** Ni fenêtre ouverte en couche supérieure, ni élément inerte : la page entière répond. */
async function expectPageFree() {
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => document.querySelectorAll("dialog[open], [inert]").length)).toBe(0);
}

async function expectFocusOn(target: Locator) {
  await expect(target).toBeFocused();
}

async function cycle(n: number) {
  const step = (name: string, work: () => Promise<void>) => test.step(`cycle ${n} · ${name}`, work);
  await step("carte Tigerstorm", async () => {
    await card("Tigerstorm").click();
    await expect(page.getByRole("dialog", { name: "Tigerstorm" })).toBeVisible();
    await expect(page).toHaveURL(/\/projets\/tigerstorm$/);
  });
  await step("fermer : focus rendu à la carte", async () => {
    await page.getByRole("dialog", { name: "Tigerstorm" }).getByRole("button", { name: "Fermer" }).click();
    await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
    await expectPageFree();
    await expectFocusOn(card("Tigerstorm"));
  });
  await step("même carte", async () => {
    await card("Tigerstorm").click();
    await expect(page.getByRole("dialog", { name: "Tigerstorm" })).toBeVisible();
  });
  await step("précédent du navigateur : fenêtre fermée, focus rendu", async () => {
    await page.goBack();
    await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
    await expectPageFree();
    await expectFocusOn(card("Tigerstorm"));
  });
  await step("menu Projets", async () => {
    await nav(/^Projets$/).click();
    await expect(page).toHaveURL(/\/hub$/);
  });
  await step("autre carte, fermée par Échap", async () => {
    await card("Prêt").click();
    await expect(page.getByRole("dialog", { name: "Prêt" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/hub$/);
    await expectPageFree();
    await expectFocusOn(card("Prêt"));
  });
  await step("Aujourd'hui puis trophée (cible réelle)", async () => {
    await nav(/^Aujourd'hui/).click();
    await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
    await page
      .getByRole("region", { name: /^Hall of Fame/ })
      .getByRole("link", { name: /Trophée d'essai \(e2e-07\)/ })
      .click();
    await expect(page).toHaveURL(new RegExp(`/hall-of-fame#trophee-${trophyId}$`));
    await expect(page.locator(`#trophee-${trophyId}`)).toBeInViewport();
    await expectPageFree();
  });
  await step("retour à Aujourd'hui", async () => {
    await nav(/^Aujourd'hui/).click();
    await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
    await expect(card("Tigerstorm")).toBeVisible();
  });
}

test("dix cycles sans recharger : cartes, fermer, précédent, Échap, trophée", async () => {
  await page.goto("/");
  for (let n = 1; n <= 10; n++) await cycle(n);
});

test("Hall of Fame : les trophées en grille, celui visé encadré, aucun n'est une fausse cible", async () => {
  await page.goto(`/hall-of-fame#trophee-${trophyId}`);
  const list = page.locator("ul.trophies").first();
  // La rangée d'Aujourd'hui écrasait la grille de cette page (« display: flex »).
  expect(await list.evaluate((el) => getComputedStyle(el).display)).toBe("grid");
  const target = page.locator(`#trophee-${trophyId}`);
  await expect(target).toBeInViewport();
  // Un trophée de cette page n'ouvre rien : ni lien, ni curseur de lien.
  await expect(target.getByRole("link")).toHaveCount(0);
  expect(await target.evaluate((el) => getComputedStyle(el).cursor)).not.toBe("pointer");
  await expectNoA11yViolations(page);
});

test("un lien suivi depuis la fenêtre la ferme, et la page suivante répond", async () => {
  await page.goto("/");
  for (let n = 1; n <= 5; n++) {
    await card("Tigerstorm").click();
    const dialog = page.getByRole("dialog", { name: "Tigerstorm" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("link", { name: "Mails du projet" }).click();
    await expect(page).toHaveURL(/\/mails\?/);
    await expectPageFree();
    await nav(/^Aujourd'hui/).click();
    await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
    await expectPageFree();
  }
});

test("l'en-tête de la carte s'ouvre au clavier et au toucher ; le lien direct est une page", async ({ browser }) => {
  await page.goto("/");
  await card("Tigerstorm").focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Tigerstorm" });
  await expect(dialog).toBeVisible();
  // Le focus entre dans la fenêtre, puis revient sur la carte.
  await expect(dialog.getByRole("button", { name: "Fermer" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expectFocusOn(card("Tigerstorm"));

  const phone = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const touch = await phone.newPage();
    await touch.goto("/");
    const item = touch
      .getByRole("region", { name: /^Projets/ })
      .getByRole("listitem")
      .filter({ has: touch.getByRole("link", { name: "Prêt", exact: true }) });
    await item.scrollIntoViewIfNeeded();
    // Un toucher loin du titre, au bas de l'en-tête de la carte (initiale, nom, sous-titre) : tout l'en-tête est
    // la cible. Depuis le plan unique 29, le reste de la carte porte ses propres actions et n'ouvre pas le projet.
    const box = (await item.locator(".pc-head").boundingBox())!;
    await touch.touchscreen.tap(box.x + box.width - 10, box.y + box.height - 4);
    await expect(touch.getByRole("dialog", { name: "Prêt" })).toBeVisible();
    await touch.getByRole("dialog", { name: "Prêt" }).getByRole("button", { name: "Fermer" }).tap();
    await expect(touch).toHaveURL(`${E2E_BASE_URL}/`);
    await expect(touch.getByRole("dialog")).toHaveCount(0);
    // Ouvert directement (favori, lien partagé), c'est une page entière, sans fenêtre.
    await touch.goto("/projets/tigerstorm");
    await expect(touch.getByRole("heading", { level: 1, name: "Tigerstorm" })).toBeVisible();
    await expect(touch.getByRole("dialog")).toHaveCount(0);
  } finally {
    await phone.close();
  }
});

test("une action qui échoue dans la fenêtre : message en français, saisie gardée, nouvel essai sûr", async () => {
  await page.goto("/");
  await card("Tigerstorm").click();
  const dialog = page.getByRole("dialog", { name: "Tigerstorm" });
  await expect(dialog).toBeVisible();
  await dialog.getByText("Noter une journée défrayée").click();
  await dialog.getByLabel("Note (facultatif)").fill("Hors ligne (e2e-07)");
  await page.context().setOffline(true);
  try {
    await dialog.getByRole("button", { name: "Noter la journée" }).click();
    await expect(dialog.getByRole("alert")).toHaveText(/SYLAS ne répond pas : vérifie ta connexion \(Tailscale\), puis réessaie\./);
    await expect(dialog.getByLabel("Note (facultatif)")).toHaveValue("Hors ligne (e2e-07)");
    await expect(dialog.getByRole("button", { name: "Noter la journée" })).toBeEnabled();
  } finally {
    await page.context().setOffline(false);
  }
  await dialog.getByRole("button", { name: "Noter la journée" }).click();
  const saved = async () => (await pool.query(`SELECT 1 FROM allowances WHERE note = 'Hors ligne (e2e-07)'`)).rowCount;
  await expect.poll(saved).toBe(1);
  await dialog.getByRole("button", { name: "Fermer" }).click();
  await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
  await expectPageFree();
  // Un seul enregistrement : l'essai hors ligne n'a rien écrit en double.
  expect(await saved()).toBe(1);
});

test("après une veille, un aller-retour chez un fournisseur, une perte de réseau et une session expirée", async () => {
  await page.goto("/");
  await test.step("veille : la page gelée puis réveillée", async () => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
    await page.waitForTimeout(500);
    await cdp.send("Page.setWebLifecycleState", { state: "active" });
    await cdp.detach();
    for (let n = 1; n <= 2; n++) await cycle(n);
  });

  await test.step("retour OAuth : une page externe, puis « précédent » deux fois", async () => {
    await page.route("https://accounts.google.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Google (simulé)</title><p>Simulé</p>" }),
    );
    await card("Tigerstorm").click();
    await expect(page.getByRole("dialog", { name: "Tigerstorm" })).toBeVisible();
    await page.evaluate(() => window.location.assign("https://accounts.google.com/o/oauth2/v2/auth?essai=1"));
    await page.waitForURL(/accounts\.google\.com/);
    await page.goBack();
    // Revenue du cache du navigateur ou rechargée, l'adresse du projet s'affiche : rien ne bloque.
    await page.waitForURL(/\/projets\/tigerstorm$/);
    await expect(page.getByRole("heading", { name: "Tigerstorm" }).first()).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
    await page.unroute("https://accounts.google.com/**");
    await cycle(1);
  });

  await test.step("perte de réseau : la page hors ligne, puis retour", async () => {
    // Le service worker doit avoir préparé la page hors ligne (lot 19) : c'est elle qui répond sans réseau.
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      if (!(await caches.match("/hors-ligne", { cacheName: "sylas-hors-ligne" })))
        registration.active?.postMessage({ type: "prepare-offline" });
    });
    await expect
      .poll(() => page.evaluate(async () => Boolean(await caches.match("/hors-ligne", { cacheName: "sylas-hors-ligne" }))), {
        timeout: 15_000,
      })
      .toBe(true);
    await page.context().setOffline(true);
    try {
      await card("Tigerstorm").click();
      // Erreur réseau, pas navigation bloquée : la page hors ligne le dit et offre un chemin de retour.
      await page.waitForURL(/\/hors-ligne/);
      await expect(page.getByText("Sans réseau")).toBeVisible();
    } finally {
      await page.context().setOffline(false);
    }
    await page.getByRole("link", { name: "Revenir à SYLAS" }).click();
    await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
    await cycle(1);
  });

  await test.step("session expirée : la connexion, sans fenêtre fantôme", async () => {
    // Une autre fenêtre du navigateur, dont la session disparaît pendant qu'elle est ouverte (cookie effacé à
    // l'expiration) : la session partagée des autres tests reste intacte.
    const other = await page
      .context()
      .browser()!
      .newContext({
        baseURL: E2E_BASE_URL,
        locale: "fr-BE",
        timezoneId: "Europe/Brussels",
        storageState: E2E_OWNER_STATE,
        viewport: { width: 1440, height: 1000 },
      });
    try {
      const expired = await other.newPage();
      await expired.goto("/");
      await other.clearCookies();
      await card("Tigerstorm", expired).click();
      await expired.waitForURL(/\/connexion/);
      await expect(expired.getByRole("dialog")).toHaveCount(0);
    } finally {
      await other.close();
    }
    await cycle(1);
  });
});
