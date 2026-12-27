import { expect, test } from "@playwright/test";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { pageReady } from "../support/page-ready";

/**
 * 27/12/2026 : chaque page affichée lançait 33 à 50 préchargements de liens, qui ne ramenaient rien et faisaient
 * attendre le clic suivant. Aucun lien de SYLAS ne précharge plus (src/components/link.tsx) ; la navigation, elle,
 * marche comme avant.
 */
test("aucune page ne précharge ses liens, et un clic mène toujours à sa page", async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  const preloads: string[] = [];
  let reads = 0;
  page.on("request", (request) => {
    const headers = request.headers();
    if (headers["rsc"] !== "1") return;
    if (headers["next-router-prefetch"] || headers["next-router-segment-prefetch"]) preloads.push(new URL(request.url()).pathname);
    else reads += 1;
  });
  for (const route of ["/", "/taches", "/mails", "/contacts"]) {
    await page.goto(route);
    await pageReady(page);
    await page.waitForLoadState("networkidle");
    // Survoler le menu ne précharge pas non plus.
    await page.locator("aside.side").getByRole("link", { name: "Agenda", exact: true }).first().hover();
    await page.waitForTimeout(400);
  }
  expect(preloads).toEqual([]);
  await page.locator("aside.side").getByRole("link", { name: "Agenda", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Agenda", level: 1 })).toBeVisible();
  await expect(page).toHaveURL(`${E2E_BASE_URL}/agenda`);
  // La page a bien été demandée au clic, une fois.
  expect(reads).toBe(1);
  expect(preloads).toEqual([]);
  await context.close();
});
