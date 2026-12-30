import { expect, test, type Page } from "@playwright/test";
import { createWish } from "../../src/domains/inventory/wishes";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Wishlist partagée par un lien, sans compte (30/12/2026) : Alex crée le lien, un visiteur sans session ouvre la page
 * et prend une envie, un second visiteur le voit, Alex non. Envie fictive, liens retirés à la fin.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let wishId = "";
const folder = process.env.SYLAS_E2E_CAPTURES;
const NAME = "Lampe de bureau (e2e-lien)";

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1280, height: 900 },
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  wishId = await createWish(
    pool,
    { name: NAME, price: 49, priority: "high", categories: ["Maison e2e"], notes: "En laiton <si possible>" },
    "owner",
  );
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM wish_share_links WHERE label = 'Famille e2e'`).catch(() => {});
  await pool?.query(`DELETE FROM items WHERE id = $1`, [wishId]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("un lien créé par Alex ; un visiteur sans compte prend une envie ; les autres le voient, Alex non", async ({ browser }) => {
  await page.goto("/inventaire/wishlist");
  const share = page.getByRole("region", { name: /^Partager par un lien/ });
  await share.getByLabel("Pour qui est ce lien").fill("Famille e2e");
  await share.getByRole("button", { name: "Créer un lien" }).click();
  await expect(share.getByText("Copie-le maintenant : SYLAS ne le montrera plus.")).toBeVisible();
  const link = await share.getByLabel("Adresse sur ton réseau Tailscale").inputValue();
  expect(link).toMatch(/\/api\/w\/[A-Za-z0-9_-]{43}$/);
  await expect(share.getByLabel("Adresse sur Internet (une fois la page ouverte, voir ci-dessous)")).toHaveValue(/:8443\/api\/w\//);
  await expect(share.getByRole("list", { name: "Liens actifs" })).toContainText("Famille e2e");
  await expectNoA11yViolations(page);
  if (folder) await share.screenshot({ path: `${folder}/wishlist-partager.png` });

  // Un visiteur : aucun cookie, aucune session.
  const visitorContext = await browser.newContext({ locale: "fr-BE" });
  const visitor = await visitorContext.newPage();
  const response = await visitor.goto(link);
  expect(response!.headers()["content-security-policy"]).toContain("default-src 'none'");
  expect(response!.headers()["x-robots-tag"]).toContain("noindex");
  await expect(visitor.getByRole("heading", { name: "La wishlist de Alex", level: 1 })).toBeVisible();
  const card = visitor.getByRole("listitem").filter({ hasText: NAME });
  await expect(card).toContainText("49 €");
  await expect(card).toContainText("En laiton <si possible>");
  // La page ne charge aucun script ni aucun fichier de SYLAS.
  expect(await visitor.locator("script, link[rel=stylesheet], img").count()).toBe(0);
  await expectNoA11yViolations(visitor);
  if (folder) await visitor.screenshot({ path: `${folder}/wishlist-lien-public.png`, fullPage: true });
  await card.getByLabel("Ton prénom (facultatif)").fill("Zoé");
  await card.getByRole("button", { name: `Je le prends : ${NAME}` }).click();
  await expect(visitor.getByRole("status")).toContainText("C'est noté");
  await expect(card).toContainText("Déjà pris par Zoé");
  await expect(card.getByRole("button")).toHaveCount(0);

  // Un second visiteur voit que c'est pris ; le lien ne donne accès à rien d'autre.
  const other = await (await browser.newContext()).newPage();
  await other.goto(link);
  await expect(other.getByRole("listitem").filter({ hasText: NAME })).toContainText("Déjà pris par Zoé");
  await other.goto("/inventaire/wishlist");
  await expect(other).not.toHaveURL(/\/inventaire\/wishlist$/);
  expect((await other.goto(link.slice(0, -1) + (link.endsWith("A") ? "B" : "A")))!.status()).toBe(404);

  // Alex : sa page ne dit rien de ce qui est pris.
  await page.reload();
  const mine = page.getByRole("listitem").filter({ hasText: NAME });
  await expect(mine.first()).toBeVisible();
  await expect(page.getByText(/pris|Zoé/i)).toHaveCount(0);

  // Retiré, le lien ne s'ouvre plus.
  page.once("dialog", (d) => void d.accept());
  await share.getByRole("button", { name: "Retirer le lien Famille e2e" }).click();
  await expect(share.getByText("Lien retiré.")).toBeVisible();
  expect((await visitor.goto(link))!.status()).toBe(404);
  await visitorContext.close();
});
