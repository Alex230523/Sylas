import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { createPool } from "../../src/lib/db";
import { createItem } from "../../src/lib/items/items";
import { E2E_BASE_URL, E2E_SETUP_TOKEN } from "../support/e2e-settings";
import { secretFromUri, totpCode } from "../support/totp";

/**
 * Parcours complet du socle (lot 0), dans l'ordre où Alex le vivra :
 * installation → second facteur TOTP → passkey → cockpit → recherche ⌘K →
 * reconnexion par passkey → reconnexion par mot de passe + code TOTP.
 *
 * Les tests s'enchaînent (mode « serial ») sur UNE page, munie d'un
 * authentificateur WebAuthn virtuel de Chrome qui joue le rôle de Face ID.
 */
const OWNER = { name: "Alex", email: "alex@example.test", password: "Phrase-de-passe-e2e-2026" };
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.describe.configure({ mode: "serial" });

let page: Page;
let totpSecret = "";
const usedCodes = new Set<string>();

/** Un code TOTP pas encore utilisé (un code déjà servi peut être refusé : on attend le suivant). */
async function freshCode(): Promise<string> {
  for (;;) {
    const code = totpCode(totpSecret);
    if (!usedCodes.has(code)) {
      usedCodes.add(code);
      return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

async function expectNoA11yViolations(target: Page) {
  const { violations } = await new AxeBuilder({ page: target }).withTags(WCAG).analyze();
  expect(violations.map((v) => `${v.id} : ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

async function signOutWithPalette() {
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Rechercher dans SYLAS ou lancer une commande" }).fill("déconnecter");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/connexion$/);
}

test.beforeAll(async ({ browser }) => {
  // Un contexte explicite (et non browser.newPage) : axe ouvre ses propres pages dedans.
  const context = await browser.newContext({ baseURL: E2E_BASE_URL, locale: "fr-BE", timezoneId: "Europe/Brussels" });
  page = await context.newPage();
  // Authentificateur de plateforme virtuel : passkey découvrable, biométrie validée.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
});

test.afterAll(async () => {
  await page?.context().close();
});

test("sans compte, toute page mène à l'installation", async () => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/installation$/);
  await expect(page.getByText("Création du compte du propriétaire")).toBeVisible();
  await expectNoA11yViolations(page);
});

test("l'installation refuse un mauvais jeton, puis crée le compte", async () => {
  await page.getByLabel("Jeton d'installation").fill("mauvais-jeton-0123456789");
  await page.getByLabel("Prénom").fill(OWNER.name);
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Mot de passe (12 caractères minimum)").fill(OWNER.password);
  await page.getByLabel("Confirmer le mot de passe").fill(OWNER.password);
  await page.getByRole("button", { name: "Créer le compte" }).click();
  // (Next.js ajoute sa propre zone role="alert" vide pour annoncer les changements de page.)
  await expect(page.getByRole("alert").filter({ hasText: "Jeton d'installation incorrect." })).toBeVisible();

  await page.getByLabel("Jeton d'installation").fill(E2E_SETUP_TOKEN);
  await page.getByRole("button", { name: "Créer le compte" }).click();
  await expect(page).toHaveURL(/\/reglages\/securite\?premiere-connexion=1$/);
  await expect(page.getByText("Dernière étape de l'installation.")).toBeVisible();

  // Tant que passkey et TOTP manquent, le cockpit renvoie vers la sécurité.
  await page.goto("/");
  await expect(page).toHaveURL(/\/reglages\/securite\?premiere-connexion=1$/);
});

test("active le second facteur TOTP avec 10 codes de récupération", async () => {
  await page.getByLabel("Mot de passe actuel").fill(OWNER.password);
  await page.getByRole("button", { name: "Activer le second facteur" }).click();
  await expect(page.getByLabel("Codes de récupération").locator("span")).toHaveCount(10);
  await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
  const uri = await page.getByRole("link", { name: "Ouvrir dans l'app" }).getAttribute("href");
  totpSecret = secretFromUri(uri!);

  await page.getByLabel("3. Code à 6 chiffres affiché par l'application").fill(await freshCode());
  await page.getByRole("button", { name: "Confirmer et activer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Second facteur activé." })).toBeVisible();
  await expect(page.getByText("TOTP ✓")).toBeVisible();
});

test("ajoute une passkey, ce qui ouvre le cockpit", async () => {
  await page.getByLabel("Nom de l'appareil").fill("Chrome de test");
  await page.getByRole("button", { name: "Ajouter une passkey" }).click();
  await expect(page.getByText("Passkey « Chrome de test » ajoutée.")).toBeVisible();
  await expect(page.getByText("Dernière étape de l'installation.")).toBeHidden();

  await page.goto("/");
  await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
  await expect(page.getByRole("heading", { name: "Cockpit", level: 1 })).toBeAttached();
  for (const panel of ["SYLAS", "Système", "Notifications", "Journal", "Contextes", "Sécurité", "Feuille de route", "Connecteurs"]) {
    await expect(page.getByRole("heading", { name: `◢ ${panel}`, level: 2 })).toBeVisible();
  }
  await expect(page.getByText(`${OWNER.name}.`, { exact: false }).first()).toBeVisible();
  await expectNoA11yViolations(page);
});

test("la palette ⌘K ouvre une page et retrouve un élément sans accents", async () => {
  const pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  const item = await createItem(pool, { kind: "event", title: "Réunion budget Tigerstorm", contextId: "tigerstorm" }, "owner").finally(() =>
    pool.end(),
  );

  await page.keyboard.press("Control+k");
  const input = page.getByRole("combobox", { name: "Rechercher dans SYLAS ou lancer une commande" });
  await input.fill("journal d'ev");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/journal$/);
  await expect(page.getByRole("heading", { name: "Journal", level: 1 })).toBeVisible();

  await page.getByRole("button", { name: /Demande à SYLAS/ }).click();
  await input.fill("reunion");
  await expect(page.getByRole("option", { name: /Réunion budget Tigerstorm/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/elements/${item.id}$`));
  await expect(page.getByRole("heading", { name: "Réunion budget Tigerstorm", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("se reconnecte avec la passkey, sans email ni mot de passe", async () => {
  await signOutWithPalette();
  await page.goto("/");
  await expect(page).toHaveURL(/\/connexion$/);
  await page.getByRole("button", { name: "Se connecter avec une passkey" }).click();
  await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
  await expect(page.getByRole("heading", { name: "◢ Système", level: 2 })).toBeVisible();
});

test("se reconnecte avec le mot de passe, toujours suivi du code TOTP", async () => {
  test.setTimeout(90_000);
  await signOutWithPalette();
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "Utiliser le mot de passe et le code de secours" }).click();
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Mot de passe").fill(OWNER.password);
  await page.getByRole("button", { name: "Continuer" }).click();

  const code = page.getByLabel("Code à 6 chiffres de l'application d'authentification");
  await expect(code).toBeVisible();
  // Le mot de passe seul n'ouvre rien : le cockpit renvoie encore vers la connexion.
  const response = await page.request.get("/api/auth/get-session");
  expect(await response.json()).toBeNull();

  await code.fill(await freshCode());
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
});

test("garde l'installation fermée et expose une santé sans donnée", async () => {
  const again = await page.request.post("/api/installation", {
    headers: { origin: E2E_BASE_URL },
    data: { token: E2E_SETUP_TOKEN, name: "Intrus", email: "intrus@example.test", password: "mot-de-passe-intrus" },
  });
  expect(again.status()).toBe(409);
  const signUp = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: E2E_BASE_URL },
    data: { name: "Intrus", email: "intrus@example.test", password: "mot-de-passe-intrus" },
  });
  expect(signUp.status()).toBe(404);
  const csrf = await page.request.post("/api/installation", { headers: { origin: "https://pirate.example" }, data: {} });
  expect(csrf.status()).toBe(403);

  const health = await page.request.get("/api/health");
  expect(health.status()).toBe(200);
  // Aucun worker ne tourne pendant les tests : la santé le signale sans rien révéler d'autre.
  expect(await health.json()).toEqual({ status: "ok", database: "ok", worker: "stale" });

  const home = await page.request.get("/connexion");
  const csp = home.headers()["content-security-policy"] ?? "";
  expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  expect(home.headers()["x-frame-options"]).toBe("DENY");
  expect(home.headers()["x-content-type-options"]).toBe("nosniff");
});
