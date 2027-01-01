import { expect, test, type Page } from "@playwright/test";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 15B : trier et regrouper les conversations, choisir un compte, accepter ou ignorer un projet
 * proposé, retrouver les échanges dans l'onglet Communication du projet. Relève fictive ; rien ne part.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let tokenId = "";
let threads: string[] = [];
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-classement-${name}.png` });
};
const list = () => page.getByRole("region", { name: "Conversations" });
const rows = () => list().getByRole("button", { name: /e2e-15b/ });
const proposal = () => page.getByRole("region", { name: "Associer à un projet" });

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
  const created = await createCaptureToken(pool, { label: "Relève (e2e-15b)", scope: "messages" }, "owner");
  tokenId = created.record.id;
  const send = async (
    account: string,
    chats: { id: string; type: "single" | "group"; title: string; texts: string[]; minutesAgo: number }[],
  ) => {
    const response = await page.request.post("/api/capture/messages", {
      headers: { Authorization: `Bearer ${created.token}` },
      data: {
        version: 2,
        platform: "WhatsApp",
        account,
        chats: chats.map(({ id, type, title }) => ({ id, type, title })),
        items: chats.flatMap((c) =>
          c.texts.map((text, i) => ({
            chat: c.id,
            id: `${c.id}-${i}`,
            outgoing: false,
            sender: "Lou Fictive",
            timestamp: new Date(Date.now() - (c.minutesAgo - i) * 60_000).toISOString(),
            sortKey: String(30_000_000 - c.minutesAgo + i),
            text,
          })),
        ),
      },
    });
    expect(response.ok()).toBe(true);
  };
  await send("compte-e2e-15b-1", [
    {
      id: "b-club",
      type: "group",
      title: "Bureau (e2e-15b)",
      minutesAgo: 60,
      texts: ["Le dossier Tigerstorm avance", "Et le budget Tigerstorm ?", "Réunion Tigerstorm lundi"],
    },
    { id: "b-ada", type: "single", title: "Ada (e2e-15b)", minutesAgo: 10, texts: ["Bonjour"] },
  ]);
  await send("compte-e2e-15b-2", [{ id: "b-zoe", type: "single", title: "Zoé (e2e-15b)", minutesAgo: 5, texts: ["Salut"] }]);
  threads = (await pool.query<{ id: string }>("SELECT id FROM message_threads WHERE created_at > now() - interval '1 minute'")).rows.map(
    (r) => r.id,
  );
});

test.afterAll(async () => {
  await pool
    ?.query("DELETE FROM message_accounts WHERE id IN (SELECT account_id FROM message_threads WHERE id = ANY($1))", [threads])
    .catch(() => {});
  if (tokenId) await revokeCaptureToken(pool, tokenId, "owner").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("trier, regrouper, replier, choisir un compte ; le choix tient au retour", async () => {
  await page.goto("/messages");
  await expect(rows()).toHaveCount(3);
  await expect(rows().first()).toContainText("Zoé");
  await list()
    .getByRole("combobox", { name: /^Trier/ })
    .selectOption({ label: "Nom" });
  await expect(rows().first()).toContainText("Ada");
  await list()
    .getByRole("combobox", { name: /^Regrouper/ })
    .selectOption({ label: "Par projet" });
  await expect(list().locator("summary").filter({ hasText: "Sans projet" })).toBeVisible();
  await capture("liste");
  await expectNoA11yViolations(page);
  await list().locator("summary").filter({ hasText: "Sans projet" }).click();
  await expect(rows().first()).toBeHidden();
  await page.goto("/contacts");
  await page.goto("/messages");
  await expect(list().getByRole("combobox", { name: /^Trier/ })).toHaveValue("nom");
  await expect(list().getByRole("combobox", { name: /^Regrouper/ })).toHaveValue("projet");
  // Le numéro du compte dépend de ceux déjà relevés : on le lit sur la ligne.
  await list().locator("summary").filter({ hasText: "Sans projet" }).waitFor();
  const zoeAccount = /WhatsApp, compte \d+/.exec((await rows().filter({ hasText: "Zoé" }).textContent()) ?? "")![0];
  await list()
    .getByRole("button", { name: /^Filtres/ })
    .click();
  await list()
    .locator("summary")
    .filter({ hasText: /^Compte/ })
    .click();
  await list().getByRole("checkbox", { name: zoeAccount, exact: true }).check();
  await expect(rows()).toHaveCount(1);
  await expect(rows()).toContainText("Zoé");
  await list().getByRole("button", { name: "Réinitialiser" }).click();
  await expect(rows()).toHaveCount(3);
});

test("un projet proposé avec son motif : rien ne change avant la réponse, puis tout le fil est rangé", async () => {
  // Sans conversation ouverte, la liste garde une vraie hauteur : ses lignes se voient et se cliquent.
  expect((await list().boundingBox())!.height).toBeGreaterThan(300);
  await rows().filter({ hasText: "Ada" }).click();
  await expect(page.getByRole("log", { name: /Ada/ })).toContainText("Bonjour");
  await expect(proposal()).toHaveCount(0);
  await rows().filter({ hasText: "Bureau" }).click();
  await expect(proposal()).toContainText(/Tigerstorm.*cité dans 3 messages récents/);
  await capture("proposition");
  await expectNoA11yViolations(page);
  const context = async () =>
    (
      await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM message_threads WHERE id = ANY($1) AND context_id = 'tigerstorm'", [
        threads,
      ])
    ).rows[0]!.n;
  expect(await context()).toBe(0);
  await proposal().getByRole("button", { name: "Associer à Tigerstorm" }).click();
  await expect(proposal()).toHaveCount(0);
  await expect.poll(context).toBe(1);
  await expect(list().locator("summary").filter({ hasText: "Tigerstorm" })).toBeVisible();
});

test("l'onglet Communication du projet : mails, discussions et groupes, un lien vers le fil ; téléphone en sombre", async () => {
  await page.goto("/projets/tigerstorm");
  await page.getByRole("button", { name: /^Communication/ }).click();
  const groups = page.getByRole("region", { name: /^Groupes/ });
  await expect(groups.getByRole("link", { name: "Bureau (e2e-15b)" })).toBeVisible();
  await page
    .getByRole("group", { name: "Montrer" })
    .getByRole("button", { name: /^Discussions/ })
    .click();
  await expect(groups).toBeHidden();
  await expect(page.getByRole("region", { name: /^Mails rangés/ })).toBeHidden();
  await page
    .getByRole("group", { name: "Montrer" })
    .getByRole("button", { name: /^Groupes/ })
    .click();
  await capture("projet");
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await groups.scrollIntoViewIfNeeded();
  await capture("telephone");
  await expectNoA11yViolations(page);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await overflow()).toBeLessThanOrEqual(1);
  await groups.getByRole("link", { name: "Bureau (e2e-15b)" }).click();
  await expect(page.getByRole("log", { name: /Bureau/ })).toContainText("Réunion Tigerstorm lundi");
  await page.goto("/messages?projet=tigerstorm");
  await page
    .getByRole("button", { name: "Conversations", exact: true })
    .click({ timeout: 2000 })
    .catch(() => {});
  await expect(rows()).toHaveCount(1);
  await capture("telephone-liste");
  expect(await overflow()).toBeLessThanOrEqual(1);
});
