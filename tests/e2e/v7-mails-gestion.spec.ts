import { expect, test, type Page } from "@playwright/test";
import { createItem } from "../../src/lib/items/items";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 05B : sélection multiple, menu contextuel, annulation de 20 secondes (qui survit au
 * rechargement), corbeille et restauration, mise en attente. Un faux compte, des mails fictifs (example.test) ;
 * rien ne part chez un fournisseur : la boîte d'envoi se lit en base.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const ids: Record<string, string> = {};
const view = "/mails?compte=e2e-05b";

async function mail(key: string, subject: string, minutes: number) {
  const item = await createItem(pool, { kind: "mail", title: subject, source: "e2e-05b", externalId: key }, "connector:e2e-05b");
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, subject, snippet, body_text, attachments,
                                received_at, is_read)
     VALUES ($1, 'e2e-05b', $2, 'inbox', 'Noa Essai', 'noa.essai@example.test', $3, 'Extrait fictif', 'Texte fictif.', '[]',
             now() - make_interval(mins => $4), false)`,
    [item.id, key, subject, minutes],
  );
  await pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, needs_reply) VALUES ($1, 'done', 'action', 2, 'rules', true)`,
    [item.id],
  );
  ids[key] = item.id;
}

const folder = async (key: string) =>
  (await pool.query<{ folder: string }>(`SELECT folder FROM mail_messages WHERE item_id = $1`, [ids[key]])).rows[0]!.folder;
const isRead = async (key: string) =>
  (await pool.query<{ is_read: boolean }>(`SELECT is_read FROM mail_messages WHERE item_id = $1`, [ids[key]])).rows[0]!.is_read;
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-mails-${name}.png` }) : Promise.resolve();
const row = (subject: string) => page.locator(".conv-row").filter({ hasText: subject });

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
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('e2e-05b', 'gmail', 'Gmail e2e-05b', false, '{"address":"alex@example.test","provider":"google"}')
     ON CONFLICT (id) DO NOTHING`,
  );
  await mail("un", "Premier fictif (e2e-05b)", 40);
  await mail("deux", "Deuxième fictif (e2e-05b)", 30);
  await mail("trois", "Troisième fictif (e2e-05b)", 20);
  await mail("quatre", "Quatrième fictif (e2e-05b)", 10);
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM mail_outbox WHERE connector_id = 'e2e-05b'`);
  await pool?.query(`DELETE FROM mail_snoozes WHERE connector_id = 'e2e-05b'`);
  await pool?.query(`UPDATE items SET archived_at = now() WHERE id = ANY($1)`, [Object.values(ids)]);
  await pool?.end();
  await page?.context().close();
});

test("sélection multiple : case, Maj pour une plage, Ctrl sans ouvrir ; la barre dit la portée", async () => {
  await page.goto(view);
  await page.getByRole("checkbox", { name: "Sélectionner : Quatrième fictif (e2e-05b)" }).click();
  await page.getByRole("checkbox", { name: "Sélectionner : Deuxième fictif (e2e-05b)" }).click({ modifiers: ["Shift"] });
  const bar = page.getByRole("region", { name: "Sélection" });
  await expect(bar).toContainText("3 conversations sélectionnées parmi les lignes visibles");
  // Ctrl sur une ligne : elle rejoint la sélection, sans ouvrir la conversation.
  await row("Premier fictif (e2e-05b)")
    .getByRole("link")
    .click({ modifiers: ["ControlOrMeta"] });
  await expect(bar).toContainText("4 conversations sélectionnées");
  await capture("selection");
  await expect(page).not.toHaveURL(/fil=/);
  await expectNoA11yViolations(page);
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
});

test("archiver une sélection : fait tout de suite, annulable 20 s, même après un rechargement", async () => {
  await page.goto(view);
  await page.getByRole("checkbox", { name: "Sélectionner : Premier fictif (e2e-05b)" }).click();
  await page.getByRole("checkbox", { name: "Sélectionner : Deuxième fictif (e2e-05b)" }).click();
  await page.getByRole("region", { name: "Sélection" }).getByRole("button", { name: "Archiver" }).click();
  // La ligne part au clic, avant l'écriture : on attend la base.
  await expect(row("Premier fictif (e2e-05b)")).toHaveCount(0);
  await expect.poll(() => folder("un")).toBe("archive");
  const undo = page.locator(".undo-bar");
  await expect(undo).toContainText("2 mails archivés");
  await capture("annuler");
  await page.reload();
  await expect(undo).toContainText("2 mails archivés");
  await undo.getByRole("button", { name: "Annuler" }).click();
  await expect(row("Premier fictif (e2e-05b)")).toHaveCount(1);
  expect(await folder("un")).toBe("inbox");
  expect(
    (await pool.query(`SELECT count(*)::int AS n FROM mail_outbox WHERE connector_id = 'e2e-05b' AND status = 'pending'`)).rows[0],
  ).toEqual({
    n: 0,
  });
});

test("menu contextuel : clic droit ou Maj+F10, sans ouvrir ni marquer lu ; Échap rend le focus", async () => {
  await page.goto(view);
  await row("Troisième fictif (e2e-05b)").click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Actions pour « Troisième fictif (e2e-05b) »" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Ouvrir dans un nouvel onglet" })).toBeFocused();
  await capture("menu");
  await expectNoA11yViolations(page);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(page).not.toHaveURL(/fil=/);
  expect(await isRead("trois")).toBe(false);

  const link = row("Troisième fictif (e2e-05b)").getByRole("link");
  await link.focus();
  await page.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(link).toBeFocused();
});

test("corbeille depuis le menu, puis Restaurer depuis la Corbeille", async () => {
  await page.goto(view);
  await row("Troisième fictif (e2e-05b)").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Mettre à la corbeille" }).click();
  await expect(row("Troisième fictif (e2e-05b)")).toHaveCount(0);
  await expect.poll(() => folder("trois")).toBe("trash");
  await page.goto(`${view}&vue=corbeille`);
  await row("Troisième fictif (e2e-05b)").hover();
  await page.getByRole("button", { name: "Restaurer : Troisième fictif (e2e-05b)" }).click();
  await expect(row("Troisième fictif (e2e-05b)")).toHaveCount(0);
  await expect.poll(() => folder("trois")).toBe("inbox");
});

test("mettre en attente : l'instant exact avant de valider, hors de la boîte, dans « En attente »", async () => {
  await page.goto(view);
  await row("Quatrième fictif (e2e-05b)").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Mettre en attente…" }).click();
  const dialog = page.getByRole("dialog", { name: "Mettre en attente" });
  await dialog.getByRole("radio", { name: /Semaine prochaine/ }).check();
  await expect(dialog.getByRole("status")).toContainText(/^Retour le lundi \d+ [a-zéû]+ à 08:00\.$/);
  await dialog.getByRole("radio", { name: "Autre moment" }).check();
  await dialog.getByLabel("Date et heure (heure de Bruxelles)").fill("2020-01-01T08:00");
  await expect(dialog.getByRole("status")).toHaveText("Ce moment est passé : choisis un moment à venir.");
  await expect(dialog.getByRole("button", { name: "Mettre en attente" })).toBeDisabled();
  await dialog.getByRole("radio", { name: /Semaine prochaine/ }).check();
  await dialog.getByRole("button", { name: "Mettre en attente" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row("Quatrième fictif (e2e-05b)")).toHaveCount(0);
  await page.getByRole("navigation", { name: "Vues des mails" }).getByRole("link", { name: "En attente", exact: true }).click();
  await expect(row("Quatrième fictif (e2e-05b)")).toContainText("En attente jusqu'à lun.");
  await expectNoA11yViolations(page);
});
