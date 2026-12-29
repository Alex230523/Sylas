import { expect, test, type Page } from "@playwright/test";
import { runAction } from "../../src/actions/run";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Logos des plateformes (29/12/2026) : sans logo déposé, la pastille d'une conversation garde ses deux lettres ;
 * avec, elle montre l'image servie par SYLAS. L'image d'essai est un carré d'un pixel, pas une marque.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let tokenId = "";
let accountId = "";
const TITLE = "Camille Fictive (e2e-logos)";
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const badge = () =>
  page
    .getByRole("region", { name: "Conversations" })
    .getByRole("button", { name: /Camille Fictive/ })
    .locator(".avatar-badge");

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
  await pool.query("DELETE FROM message_platform_logos");
  const created = await createCaptureToken(pool, { label: "Relève (e2e-logos)", scope: "messages" }, "owner");
  tokenId = created.record.id;
  const response = await page.request.post("/api/capture/messages", {
    headers: { Authorization: `Bearer ${created.token}` },
    data: {
      version: 2,
      platform: "Messenger",
      account: "compte-e2e-logos",
      chats: [{ id: "e2e-logos", type: "single", title: TITLE }],
      items: [
        {
          chat: "e2e-logos",
          id: "m1",
          outgoing: false,
          sender: "Camille Fictive",
          timestamp: new Date(Date.now() - 5 * 60_000).toISOString(),
          sortKey: "1",
          text: "Bonjour, un essai de pastille.",
        },
      ],
    },
  });
  expect(response.ok()).toBe(true);
  accountId = (await pool.query<{ id: string }>("SELECT id FROM message_accounts ORDER BY created_at DESC LIMIT 1")).rows[0]!.id;
});

test.afterAll(async () => {
  await pool?.query("DELETE FROM message_platform_logos").catch(() => {});
  if (accountId) await pool?.query("DELETE FROM message_accounts WHERE id = $1", [accountId]).catch(() => {});
  if (tokenId) await revokeCaptureToken(pool, tokenId, "owner").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("sans logo déposé, la pastille garde ses deux lettres", async () => {
  await page.goto("/messages");
  await expect(badge()).toHaveText("Me");
  await expect(badge()).toHaveCSS("background-image", "none");
  expect((await page.request.get("/api/messages/logos/messenger")).status()).toBe(404);
});

test("avec un logo déposé, la pastille montre l'image servie par SYLAS", async () => {
  await runAction(pool, { kind: "owner" }, "messages.logo.set", { platform: "messenger", image: PIXEL });
  await page.goto("/messages");
  await expect(badge()).toHaveCSS("background-image", /\/api\/messages\/logos\/messenger/);
  await expect(badge()).toHaveCSS("font-size", "0px");
  const box = await badge().boundingBox();
  expect(Math.round(box!.width)).toBe(Math.round(box!.height));
  const image = await page.request.get("/api/messages/logos/messenger");
  expect(image.status()).toBe(200);
  expect(image.headers()["content-type"]).toBe("image/png");
  expect(image.headers()["x-content-type-options"]).toBe("nosniff");
  const again = await page.request.get("/api/messages/logos/messenger", { headers: { "If-None-Match": image.headers()["etag"]! } });
  expect(again.status()).toBe(304);
  await expectNoA11yViolations(page);
});

test("le logo n'est pas servi sans session", async ({ browser }) => {
  const anonymous = await browser.newContext({ baseURL: E2E_BASE_URL });
  const response = await anonymous.request.get("/api/messages/logos/messenger");
  expect(response.status()).toBe(401);
  await anonymous.close();
});
