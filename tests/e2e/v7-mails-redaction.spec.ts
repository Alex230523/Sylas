import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 07A : la fenêtre de rédaction et le bouton cliquable (M11, 11.1), sur le scénario du cahier :
 * une invitation, « /bouton », « Confirmer ma présence », une adresse HTTPS, centré, déplacé, prévisualisé sur
 * téléphone, repris après rechargement à l'identique, puis envoyé une fois. Un faux compte : rien ne part chez un
 * fournisseur, l'envoi reste dans la boîte d'envoi, qu'on lit en base.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const SUBJECT = "Invitation au tournoi (e2e-07)";
const HREF = "https://forms.example.test/inscription?evt=42#ok";
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES
    ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-mails-redaction-${name}.png` })
    : Promise.resolve();
const draft = async () =>
  (
    await pool.query<{
      id: string;
      status: string;
      document: { blocks: { type: string; label?: string; href?: string; align?: string; text?: string }[] };
    }>(`SELECT id, status, document FROM mail_drafts WHERE kind = 'new' AND subject = $1 ORDER BY created_at DESC LIMIT 1`, [SUBJECT])
  ).rows[0];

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
  // Un compte actif (sans secret : il ne peut rien relever ni envoyer) pour que « De » le propose.
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('e2e-07', 'gmail', 'Gmail e2e-07', true, '{"address":"alex.e2e07@example.test","provider":"google"}')
     ON CONFLICT (id) DO UPDATE SET enabled = true`,
  );
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM mail_outbox WHERE connector_id = 'e2e-07'`).catch(() => {});
  await pool?.query(`DELETE FROM mail_drafts WHERE connector_id = 'e2e-07'`).catch(() => {});
  await pool?.query(`DELETE FROM connectors WHERE id = 'e2e-07'`).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const composer = () => page.locator(".composer-window").filter({ visible: true });

test("« /bouton » ouvre le panneau, le focus va au libellé ; une destination non sécurisée est refusée", async () => {
  await page.goto("/mails");
  await page.getByRole("button", { name: "Nouveau mail" }).click();
  await expect(composer().getByRole("heading", { name: "Nouveau mail" })).toBeVisible();
  await composer().getByLabel("De").selectOption("e2e-07");
  await composer().getByLabel("À").fill("Équipe <equipe@example.test>");
  await composer().getByLabel("Objet").fill(SUBJECT);
  await composer()
    .getByRole("textbox", { name: "Paragraphe 1", exact: true })
    .fill("Bonjour à toutes et à tous,\nVoici l'invitation au tournoi fictif.");
  await composer().getByRole("button", { name: "Ajouter un paragraphe" }).click();
  await composer().getByRole("textbox", { name: "Paragraphe 2", exact: true }).fill("Alex");
  await composer().getByRole("button", { name: "Ajouter un paragraphe" }).click();
  await composer().getByRole("textbox", { name: "Paragraphe 3", exact: true }).fill("/bouton");
  await composer().getByRole("textbox", { name: "Paragraphe 3", exact: true }).press("Enter");
  const panel = composer().getByRole("dialog", { name: "Insérer un bouton" });
  await expect(panel.getByLabel("Texte du bouton")).toBeFocused();
  await panel.getByLabel("Texte du bouton").fill("Confirmer ma présence");
  await panel.getByLabel("Destination (adresse https://)").fill("http://forms.example.test/inscription");
  await panel.getByRole("button", { name: "Insérer" }).click();
  await expect(panel.getByRole("alert")).toContainText("sécurisée");
  await panel.getByLabel("Destination (adresse https://)").fill(HREF);
  await expect(panel.getByRole("status")).toContainText("forms.example.test");
  await panel.getByRole("radio", { name: "Centre" }).check();
  await expectNoA11yViolations(page);
  await capture("panneau");
  await panel.getByRole("button", { name: "Insérer" }).click();
  await expect(composer().getByRole("button", { name: `Bouton « Confirmer ma présence » vers ${HREF}` })).toBeVisible();
});

test("le bouton se déplace au-dessus de la signature, la dernière manipulation se défait ; aperçu téléphone", async () => {
  const button = composer().getByRole("button", { name: `Bouton « Confirmer ma présence » vers ${HREF}` });
  await button.click();
  const tools = composer().getByRole("toolbar", { name: "Actions du bouton « Confirmer ma présence »" });
  await tools.getByRole("button", { name: "Monter" }).click();
  await expect(composer().locator(".block-row").nth(1)).toHaveAttribute("data-type", "button");
  await composer().getByRole("button", { name: "Annuler la dernière action" }).click();
  await expect(composer().locator(".block-row").nth(2)).toHaveAttribute("data-type", "button");
  await button.click();
  await tools.getByRole("button", { name: "Monter" }).click();
  await expect(composer().getByRole("status").filter({ hasText: "Enregistré" })).toBeVisible({ timeout: 10_000 });

  await composer().getByRole("button", { name: "Aperçu" }).click();
  const preview = page.getByRole("dialog", { name: "Aperçu du mail" });
  await preview.getByRole("tab", { name: "Téléphone (390 px)" }).click();
  await expect(preview.locator(".compose-preview-frame")).toHaveCSS("width", "390px");
  const frame = preview.frameLocator("iframe");
  await expect(frame.getByRole("link", { name: "Confirmer ma présence" })).toHaveAttribute("href", HREF);
  await preview.getByText("Version texte (clients sans HTML)").click();
  await expect(preview.locator("pre")).toContainText(`Confirmer ma présence — ${HREF}`);
  await expectNoA11yViolations(page);
  await capture("apercu");
  await preview.getByRole("button", { name: "Fermer" }).click();
});

test("après rechargement, le brouillon revient à l'identique ; il part une seule fois dans la boîte d'envoi", async () => {
  const saved = (await draft())!;
  expect(saved.document.blocks.map((b) => b.type)).toEqual(["paragraph", "button", "paragraph"]);
  expect(saved.document.blocks[1]).toMatchObject({ label: "Confirmer ma présence", href: HREF, align: "center" });

  await page.reload();
  await page
    .getByRole("navigation", { name: "Brouillons ouverts" })
    .getByRole("button", { name: new RegExp(SUBJECT.replace(/[()]/g, "\\$&")) })
    .click();
  await expect(composer().getByRole("button", { name: `Bouton « Confirmer ma présence » vers ${HREF}` })).toBeVisible();
  await expect(composer().getByRole("textbox", { name: "Paragraphe 3", exact: true })).toHaveValue("Alex");

  await composer().getByRole("button", { name: "Envoyer" }).click();
  await expect(page.getByText("Mail placé dans la boîte d'envoi").first()).toBeVisible();
  await expect.poll(async () => (await draft())!.status).toBe("queued");
  const outbox = await pool.query(`SELECT count(*)::int AS n FROM mail_outbox WHERE draft_id = $1 AND operation = 'send'`, [saved.id]);
  expect(outbox.rows[0].n).toBe(1);
});

test("sur téléphone, la rédaction prend tout l'écran", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/mails?vue=brouillons");
  await page.getByRole("button", { name: "Nouveau mail" }).click();
  const box = await composer().boundingBox();
  expect(Math.round(box!.width)).toBe(390);
  await expectNoA11yViolations(page);
  await capture("telephone");
  await composer().getByRole("button", { name: "Fermer en gardant le brouillon" }).click();
  await page.setViewportSize({ width: 1440, height: 1000 });
});
