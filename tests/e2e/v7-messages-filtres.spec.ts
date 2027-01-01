import { expect, test, type Page } from "@playwright/test";
import { createPerson } from "../../src/domains/crm/people";
import { setPhoto } from "../../src/domains/crm/photos";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 16B : plusieurs plateformes à la fois, familles combinées, filtres actifs retirables et retrouvés
 * en revenant de Contacts, résumé qui les suit ; portrait composé d'un groupe. Relève fictive ; rien ne part.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let lou: string | undefined;
/** Une image fictive d'un pixel, pour la photo d'une fiche. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let tokenId = "";
let threads: string[] = [];
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-filtres-${name}.png` });
};
const list = () => page.getByRole("region", { name: "Conversations" });
const rows = () => list().getByRole("button", { name: /e2e-16b/ });
const active = () => list().getByRole("group", { name: "Filtres actifs" });
const recap = () => page.getByRole("region", { name: "Derniers messages reçus" });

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
  const created = await createCaptureToken(pool, { label: "Relève (e2e-16b)", scope: "messages" }, "owner");
  tokenId = created.record.id;
  const send = async (platform: string, chat: { id: string; type: "single" | "group"; title: string }, senders: string[]) => {
    const response = await page.request.post("/api/capture/messages", {
      headers: { Authorization: `Bearer ${created.token}` },
      data: {
        version: 2,
        platform,
        account: `compte-e2e-16b-${platform}`,
        chats: [chat],
        items: senders.map((sender, i) => ({
          chat: chat.id,
          id: `${chat.id}-${i}`,
          outgoing: false,
          sender,
          timestamp: new Date(Date.now() - (30 - i) * 60_000).toISOString(),
          sortKey: String(40_000_000 + i),
          text: `Message fictif ${i + 1}`,
        })),
      },
    });
    expect(response.ok()).toBe(true);
  };
  // Une seule fiche « Lou Fictive », avec une photo : elle prend la place de l'initiale dans la mosaïque du groupe.
  lou = (await createPerson(pool, { givenName: "Lou", familyName: "Fictive", inICloud: false }, "owner")).id;
  await setPhoto(pool, { id: lou, bytes: PNG }, "owner");
  await send("WhatsApp", { id: "f-equipe", type: "group", title: "Équipe (e2e-16b)" }, ["Zoé Fictive", "Ada Fictive", "Lou Fictive"]);
  await send("Messenger", { id: "f-ada", type: "single", title: "Ada (e2e-16b)" }, ["Ada Fictive"]);
  await send("Instagram", { id: "f-lou", type: "single", title: "Lou (e2e-16b)" }, ["Lou Fictive"]);
  threads = (await pool.query<{ id: string }>("SELECT id FROM message_threads WHERE created_at > now() - interval '1 minute'")).rows.map(
    (r) => r.id,
  );
});

test.afterAll(async () => {
  await pool
    ?.query("DELETE FROM message_accounts WHERE id IN (SELECT account_id FROM message_threads WHERE id = ANY($1))", [threads])
    .catch(() => {});
  if (lou) await pool?.query("UPDATE items SET archived_at = now() WHERE id = $1", [lou]).catch(() => {});
  if (tokenId) await revokeCaptureToken(pool, tokenId, "owner").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("deux plateformes à la fois, puis un type ; chaque filtre se retire ; le résumé suit", async () => {
  await page.goto("/messages");
  await expect(rows()).toHaveCount(3);
  await list()
    .getByRole("button", { name: /^Filtres/ })
    .click();
  await list().getByRole("checkbox", { name: "WhatsApp" }).check();
  await list().getByRole("checkbox", { name: "Messenger" }).check();
  await expect(rows()).toHaveCount(2);
  await expect(recap().getByRole("heading", { name: "Équipe (e2e-16b)" })).toBeVisible();
  await expect(recap().getByRole("heading", { name: "Lou (e2e-16b)" })).toHaveCount(0);
  await capture("panneau");
  await expectNoA11yViolations(page);
  await list().getByRole("checkbox", { name: "Groupes" }).check();
  await expect(rows()).toHaveCount(1);
  await expect(rows()).toContainText("Équipe");
  await active().getByRole("button", { name: "Retirer le filtre Groupes" }).click();
  await expect(rows()).toHaveCount(2);
});

test("retrouvés au retour de Contacts ; un lien direct ouvre une conversation filtrée ; réinitialiser", async () => {
  await page.goto("/contacts");
  await page.goto("/messages");
  await expect(active().getByRole("button", { name: "Retirer le filtre Messenger" })).toBeVisible();
  await expect(rows()).toHaveCount(2);
  const lou = (
    await pool.query<{ id: string }>(
      "SELECT t.id FROM message_threads t JOIN message_accounts a ON a.id = t.account_id WHERE t.id = ANY($1) AND a.platform = 'Instagram'",
      [threads],
    )
  ).rows[0]!.id;
  await page.goto(`/messages?fil=${lou}`);
  await expect(active()).toBeVisible();
  await expect(page.getByRole("log", { name: /Lou/ })).toContainText("Message fictif 1");
  await active().getByRole("button", { name: "Réinitialiser" }).click();
  await expect(active()).toHaveCount(0);
  await expect(rows()).toHaveCount(3);
});

test("le portrait d'un groupe : qui y a écrit, dans la liste, l'en-tête et les bulles ; téléphone en sombre", async () => {
  // Lou a une fiche avec photo : sa tuile montre la photo ; Ada et Zoé, sans fiche, gardent leur initiale.
  const tiles = rows().filter({ hasText: "Équipe" }).locator(".avatar-tile");
  await expect(tiles).toHaveText(["A", "", "Z"]);
  await expect(tiles.nth(1).locator("img")).toHaveAttribute("src", new RegExp(`^/api/people/${lou}/photo`));
  await expect(tiles.nth(1).locator("img")).toHaveJSProperty("complete", true);
  await rows().filter({ hasText: "Équipe" }).click();
  await expect(page.getByText("Ont écrit récemment : Ada Fictive, Lou Fictive, Zoé Fictive")).toBeVisible();
  await expect(page.getByRole("log", { name: /Équipe/ }).locator(".msg-author .avatar")).toHaveCount(3);
  await expect(page.getByRole("log", { name: /Équipe/ }).locator(".msg-author .avatar img")).toHaveCount(1);
  await capture("groupe");
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByText("Ont écrit récemment").evaluate((e) => e.scrollIntoView({ block: "center" }));
  await capture("telephone");
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "Conversations", exact: true }).click();
  await rows().filter({ hasText: "Équipe" }).click();
  await page.getByRole("button", { name: "Résumé", exact: true }).click();
  await expect(recap()).toBeVisible();
  await page.getByRole("button", { name: "Conversations", exact: true }).click();
  await list()
    .getByRole("button", { name: /^Filtres/ })
    .click();
  await list().getByRole("checkbox", { name: "WhatsApp" }).check();
  await list().evaluate((e) => e.scrollIntoView());
  await capture("telephone-filtres");
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
