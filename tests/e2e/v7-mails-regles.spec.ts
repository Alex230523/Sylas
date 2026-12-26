import { expect, test, type Page } from "@playwright/test";
import { createItem } from "../../src/lib/items/items";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 11A : spam, blocage, désabonnement, règles de classement et « tous les résultats », dans
 * l'écran. Un faux compte, des mails fictifs (example.test) ; rien ne part ; la page de désabonnement est en « .invalid », un domaine qui n'existe jamais.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const ids: Record<string, string> = {};
const account = "e2e-11a";
const inbox = `/mails?vue=boite&compte=${account}`;

async function mail(key: string, subject: string, from: string, minutes: number, unsubscribe: string | null = null) {
  const item = await createItem(pool, { kind: "mail", title: subject, source: account, externalId: key }, `connector:${account}`);
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, subject, snippet, body_text, attachments,
                                received_at, is_read, list_unsubscribe)
     VALUES ($1, $2, $3, 'inbox', $4, $5, $6, 'Extrait fictif', 'Texte fictif.', '[]', now() - make_interval(mins => $7), true, $8)`,
    [item.id, account, key, from.split("@")[0], from, subject, minutes, unsubscribe],
  );
  await pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, needs_reply) VALUES ($1, 'done', 'info', 1, 'rules', false)`,
    [item.id],
  );
  ids[key] = item.id;
}
const folder = async (key: string) =>
  (await pool.query<{ folder: string }>(`SELECT folder FROM mail_messages WHERE item_id = $1`, [ids[key]])).rows[0]!.folder;
const project = async (key: string) =>
  (await pool.query<{ c: string | null }>(`SELECT context_id AS c FROM items WHERE id = $1`, [ids[key]])).rows[0]!.c;
const row = (subject: string) => page.locator(".conv-row").filter({ hasText: subject });
const dialog = (name: string) => page.getByRole("dialog", { name });
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-regles-${name}.png` }) : Promise.resolve();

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
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ($1, 'gmail', 'Gmail e2e-11a', false, '{"address":"alex@moi.example.test","provider":"google"}')
     ON CONFLICT (id) DO NOTHING`,
    [account],
  );
  await mail("club1", "Convocation fictive (11a)", "camille@club11a.example.test", 10);
  await mail("club2", "Transport fictif (11a)", "sam@club11a.example.test", 20);
  await mail("pub", "Soldes fictives (11a)", "vente@bruit11a.example.test", 30);
  await mail("pub2", "Encore des soldes (11a)", "vente@bruit11a.example.test", 40);
  await mail(
    "lettre",
    "Lettre fictive (11a)",
    "lettre@journal11a.example.test",
    50,
    "<https://pages.prestataire.invalid/stop?u=1>, <mailto:stop@journal11a.example.test?subject=Stop>",
  );
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM mail_outbox WHERE connector_id = $1`, [account]);
  await pool?.query(`DELETE FROM mail_rules`);
  await pool?.query(`DELETE FROM mail_blocked_senders`);
  await pool?.query(`DELETE FROM mail_unsubscribes`);
  await pool?.query(`DELETE FROM mail_sender_contexts WHERE sender LIKE '%11a.example.test'`);
  await pool?.query(`UPDATE mail_drafts SET status = 'discarded' WHERE connector_id = $1 AND status = 'draft'`, [account]);
  await pool?.query(`UPDATE items SET archived_at = now() WHERE id = ANY($1)`, [Object.values(ids)]);
  await pool?.end();
  await page?.context().close();
});

test("classer tout un domaine : le nombre se voit avant, puis s'annule", async () => {
  await page.goto(inbox);
  await row("Convocation fictive (11a)").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Classer…" }).click();
  const box = dialog("Classer");
  await box.getByLabel("Projet ou catégorie").selectOption("project:tigerstorm");
  await box.getByRole("radio", { name: /Tout le domaine/ }).check();
  await expect(box.getByRole("status").first()).toContainText("2 mails déjà là changeront");
  expect(await project("club2")).toBeNull();
  await expectNoA11yViolations(page);
  await capture("classer");
  await box.getByRole("button", { name: "Classer", exact: true }).click();
  await expect(box.getByRole("status").first()).toContainText("2 mails changés");
  expect([await project("club1"), await project("club2")]).toEqual(["tigerstorm", "tigerstorm"]);
  await box.getByRole("button", { name: "Annuler ce classement" }).click();
  await expect(box.getByText("Classement annulé.")).toBeVisible();
  expect(await project("club2")).toBeNull();
});

test("bloquer un expéditeur : sa boîte se vide, puis il se débloque dans les réglages", async () => {
  await page.goto(`${inbox}&fil=${ids.pub}`);
  await page.getByRole("group", { name: "Classement et expéditeur" }).getByRole("button", { name: "Bloquer…" }).click();
  const box = dialog("Bloquer l'expéditeur");
  await expect(box.getByRole("checkbox", { name: /ses 2 mails/ })).toBeChecked();
  await expectNoA11yViolations(page);
  await capture("bloquer");
  await box.getByRole("button", { name: "Bloquer", exact: true }).click();
  await expect(row("Encore des soldes (11a)")).toHaveCount(0);
  expect([await folder("pub"), await folder("pub2")]).toEqual(["spam", "spam"]);
  await expect(page.locator(".undo-bar")).toContainText("2 mails rangés dans les Indésirables");

  await page.goto("/reglages/mails#bloques");
  await capture("reglages");
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "Débloquer vente@bruit11a.example.test" }).click();
  await expect(page.getByText("Débloqué. Ses mails déjà rangés restent dans les Indésirables.")).toBeVisible();
});

test("les Indésirables : « Ce n'est pas du spam » remet le mail, et rien n'y propose un désabonnement", async () => {
  await page.goto(`/mails?vue=indesirables&compte=${account}`);
  await row("Soldes fictives (11a)").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Se désabonner…" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Ce n'est pas du spam" }).click();
  // La ligne part au clic, avant l'écriture : on attend la base.
  await expect(row("Soldes fictives (11a)")).toHaveCount(0);
  await expect.poll(() => folder("pub")).toBe("inbox");
});

test("se désabonner : le domaine se voit, la page s'ouvre au clic, le mail se prépare sans partir", async () => {
  await page.goto(`${inbox}&fil=${ids.lettre}`);
  const tools = page.getByRole("group", { name: "Classement et expéditeur" });
  await tools.getByRole("button", { name: "Se désabonner…" }).click();
  const box = dialog("Se désabonner");
  await expect(box).toContainText("pages.prestataire.invalid");
  await expect(box.getByRole("note")).toContainText("n'est pas celui de l'expéditeur");
  await expectNoA11yViolations(page);
  await capture("desabonner");
  const [popup] = await Promise.all([page.waitForEvent("popup"), box.getByRole("link", { name: /Ouvrir la page/ }).click()]);
  await popup.close();
  await expect(box.getByText("La date est notée.", { exact: false })).toBeVisible();
  await box.getByRole("button", { name: "Préparer le mail" }).click();
  await expect(box).toHaveCount(0);
  await expect
    .poll(
      async () =>
        (
          await pool.query<{ status: string; to: string }>(
            `SELECT status, to_addresses->0->>'address' AS "to" FROM mail_drafts WHERE connector_id = $1`,
            [account],
          )
        ).rows,
    )
    .toEqual([{ status: "draft", to: "stop@journal11a.example.test" }]);
  expect((await pool.query(`SELECT 1 FROM mail_outbox WHERE connector_id = $1 AND operation = 'send'`, [account])).rowCount).toBe(0);
});

test("tous les résultats : au-delà des 100 lignes visibles, avec le nombre exact", async () => {
  test.setTimeout(90_000);
  for (let i = 0; i < 103; i++) await mail(`serie-${i}`, `Série fictive n° ${i} (11a)`, "serie@tous11a.example.test", 100 + i);
  await page.goto(`/mails?compte=${account}&q=${encodeURIComponent("serie@tous11a.example.test")}`);
  await page.getByRole("checkbox", { name: "Sélectionner : Série fictive n° 0 (11a)" }).click();
  const bar = page.getByRole("region", { name: "Sélection" });
  await bar.getByRole("button", { name: "Tout sélectionner (100)" }).click();
  await expect(bar).toContainText("100 conversations sélectionnées parmi les lignes visibles");
  await bar.getByRole("button", { name: "Tous les résultats (103)" }).click();
  await expect(bar).toContainText("103 conversations sélectionnées · tous les résultats");
  await bar.getByRole("button", { name: "Archiver" }).click();
  await expect(page.locator(".undo-bar")).toContainText("103 mails archivés");
  expect(await folder("serie-102")).toBe("archive");
  await page.locator(".undo-bar").getByRole("button", { name: "Annuler" }).click();
  await expect.poll(() => folder("serie-102")).toBe("inbox");
});

test("sur un téléphone, les fenêtres tiennent dans l'écran, en sombre aussi", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  // « Annuler » ne se cache pas derrière la barre du bas.
  await page.goto(`${inbox}&fil=${ids.club1}`);
  await page.getByRole("group", { name: "Actions du fil" }).getByRole("button", { name: "Archiver" }).click();
  // Un geste d'un test précédent peut encore s'annuler (20 s) : attendre la barre de celui-ci avant de cliquer.
  await expect(page.locator(".undo-bar")).toContainText("1 mail archivé");
  await page.locator(".undo-bar").getByRole("button", { name: "Annuler" }).click();
  await expect.poll(() => folder("club1")).toBe("inbox");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`${inbox}&fil=${ids.lettre}`);
  await page.getByRole("group", { name: "Classement et expéditeur" }).getByRole("button", { name: "Classer…" }).click();
  await expect(dialog("Classer").getByLabel("Projet ou catégorie")).toBeVisible();
  await capture("telephone-sombre");
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
