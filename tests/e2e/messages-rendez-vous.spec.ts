import { expect, test, type Page } from "@playwright/test";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * « SYLAS propose » (31/12/2026) : un rendez-vous lu dans une conversation s'ajoute à l'agenda en un clic, ou
 * s'ignore. Données fictives ; une heure inhabituelle pour ne croiser aucun autre événement d'essai.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let tokenId = "";
let token = "";
let eventId = "";
const TITLE = "Lou Rendez-Vous (e2e-rdv)";
const bubble = () => page.getByRole("region", { name: "SYLAS propose" });

async function receive(id: string, text: string) {
  const response = await page.request.post("/api/capture/messages", {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      version: 2,
      platform: "WhatsApp",
      account: "compte-e2e-rdv",
      chats: [{ id: "e2e-rdv", type: "single", title: TITLE }],
      items: [{ chat: "e2e-rdv", id, outgoing: false, sender: TITLE, timestamp: new Date().toISOString(), sortKey: id, text }],
    },
  });
  expect(response.ok()).toBe(true);
}
const open = async () => {
  await page.goto("/messages");
  await page
    .getByRole("region", { name: "Conversations" })
    .getByRole("button", { name: /Lou Rendez-Vous/ })
    .first()
    .click();
};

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
  const created = await createCaptureToken(pool, { label: "Relève (e2e-rdv)", scope: "messages" }, "owner");
  tokenId = created.record.id;
  token = created.token;
});

test.afterAll(async () => {
  if (eventId) await pool?.query("UPDATE items SET archived_at = now() WHERE id = $1", [eventId]).catch(() => {});
  await pool
    ?.query(
      "DELETE FROM message_accounts WHERE id IN (SELECT account_id FROM message_threads WHERE id IN (SELECT thread_id FROM message_meeting_answers))",
    )
    .catch(() => {});
  if (tokenId) await revokeCaptureToken(pool, tokenId, "owner").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("un message sans rendez-vous ne propose rien", async () => {
  await receive("1001", "Bien reçu, merci (e2e-rdv)");
  await open();
  await expect(page.getByText("Bien reçu, merci (e2e-rdv)").first()).toBeVisible();
  await expect(bubble()).toHaveCount(0);
});

test("un jour et une heure : la bulle propose, « Ignorer » la retire pour de bon", async () => {
  await receive("1002", "Petit-déjeuner du club demain à 6h40");
  await open();
  await expect(bubble()).toContainText("SYLAS propose : « Petit-déjeuner du club,");
  await expect(bubble()).toContainText("à 06:40 » dans l'agenda");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/messages-sylas-propose.png` });
  await bubble().getByRole("button", { name: "Ignorer" }).click();
  await expect(bubble()).toHaveCount(0);
  await open();
  await expect(page.getByText("Petit-déjeuner du club demain à 6h40").first()).toBeVisible();
  await expect(bubble()).toHaveCount(0);
});

test("« Ajouter » crée l'événement et donne son lien", async () => {
  await receive("1003", "Entraînement après-demain à 6h50");
  await open();
  await expect(bubble()).toContainText("Entraînement");
  await bubble().getByRole("button", { name: "Ajouter" }).click();
  const link = page.getByRole("link", { name: "Voir l'événement" });
  await expect(link).toBeVisible();
  eventId = (await link.getAttribute("href"))!.split("/").pop()!;
  await link.click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Entraînement");
});
