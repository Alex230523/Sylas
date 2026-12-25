import { expect, test } from "@playwright/test";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";

/**
 * Audit de vitesse du 25/12/2026 : le code envoyé à une page simple a un plafond. La fenêtre de rédaction des
 * mails (environ 170 Ko avec ses schémas) était chargée sur toutes les pages ; elle l'est à sa première ouverture.
 */
const BUDGET_KB = Number(process.env.SYLAS_JS_BUDGET_KB ?? 620);

test("une page simple reste sous le plafond de code, et l'hôte de rédaction répond sans la fenêtre", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: E2E_BASE_URL, locale: "fr-BE", storageState: E2E_OWNER_STATE });
  const page = await context.newPage();
  await page.goto("/courses");
  await page.waitForLoadState("networkidle");
  const scripts = await page.evaluate(() =>
    (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
      .filter((r) => r.name.includes("/_next/static/") && r.name.endsWith(".js"))
      .map((r) => ({ name: r.name.split("/").pop()!, bytes: r.decodedBodySize })),
  );
  const total = Math.round(scripts.reduce((sum, s) => sum + s.bytes, 0) / 1024);
  console.log(`code d'une page simple : ${total} Ko en ${scripts.length} fichiers`);
  expect(scripts.length).toBeGreaterThan(5);
  expect(total).toBeLessThanOrEqual(BUDGET_KB);
  // L'hôte, lui, est là : sans compte de mail, il le dit au lieu d'ouvrir une fenêtre.
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("sylas:compose", { detail: { id: null } })));
  await expect(page.locator(".composer-toast")).toContainText(/Branche d'abord un compte de mail|n'a pas pu s'ouvrir/);
  await context.close();
});
