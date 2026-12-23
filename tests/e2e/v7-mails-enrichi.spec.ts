import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import AxeBuilder from "@axe-core/playwright";
import { expectNoA11yViolations, WCAG } from "./a11y";

/**
 * Communication V7, étape 07B : l'éditeur enrichi (11.2). Un titre par le style du bloc, du gras au clavier, une liste
 * numérotée et un séparateur par les commandes « / », une adresse tapée qui n'ouvre pas le menu, un lien à libellé
 * distinct, un collage nettoyé, un tableau ; puis le document en base et l'aperçu (HTML et texte) de la même révision.
 * Un faux compte : rien ne part.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const SUBJECT = "Programme du tournoi (e2e-07b)";
const PLAN = "https://club.example.test/plan";
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES
    ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-mails-enrichi-${name}.png` })
    : Promise.resolve();
type Block = { type: string; level?: number; ordered?: boolean; runs?: { text: string; b?: true; href?: string }[]; rows?: string[][] };
const blocks = async () =>
  (
    await pool.query<{ document: { blocks: Block[] } }>(
      `SELECT document FROM mail_drafts WHERE kind = 'new' AND subject = $1 ORDER BY created_at DESC LIMIT 1`,
      [SUBJECT],
    )
  ).rows[0]?.document.blocks ?? [];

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
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('e2e-07b', 'gmail', 'Gmail e2e-07b', true, '{"address":"alex.e2e07b@example.test","provider":"google"}')
     ON CONFLICT (id) DO UPDATE SET enabled = true`,
  );
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM mail_drafts WHERE connector_id = 'e2e-07b'`).catch(() => {});
  await pool?.query(`DELETE FROM connectors WHERE id = 'e2e-07b'`).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const composer = () => page.locator(".composer-window").filter({ visible: true });
const bar = () => composer().getByRole("toolbar", { name: "Mise en forme" });

test("titre, gras au clavier, liste et séparateur par « / » ; une adresse n'ouvre pas le menu", async () => {
  await page.goto("/mails");
  await page.getByRole("button", { name: "Nouveau mail", exact: true }).click();
  await composer().getByLabel("De").selectOption("e2e-07b");
  await composer().getByLabel("À").fill("equipe@example.test");
  await composer().getByLabel("Objet").fill(SUBJECT);

  const first = composer().getByRole("textbox", { name: "Paragraphe 1", exact: true });
  await first.fill("Programme");
  await bar().getByLabel("Style du bloc").selectOption("h1");
  const title = composer().getByRole("textbox", { name: "Titre 1", exact: true });
  await expect(title).toBeVisible();
  await title.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Rendez-vous à la salle.");
  for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("ControlOrMeta+b");
  await expect(bar().getByRole("button", { name: "Gras (Ctrl+B)" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("End");

  await page.keyboard.press("Enter");
  await page.keyboard.type("/liste");
  const menu = composer().getByRole("listbox", { name: "Commandes" });
  await expect(menu.getByRole("option")).toHaveCount(2);
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("option", { name: /Liste numérotée/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Arriver");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Jouer");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter"); // ligne vide : on sort de la liste
  await page.keyboard.type("/sépar");
  await page.keyboard.press("Enter");
  await expect(composer().getByRole("separator")).toHaveCount(1);

  await page.keyboard.type(PLAN);
  await expect(menu).toHaveCount(0);
  await page.keyboard.type("/");
  await expect(menu).toHaveCount(0);
  await page.keyboard.press("Backspace");

  await expect
    .poll(async () => (await blocks()).map((b) => b.type))
    .toEqual(["heading", "paragraph", "list-item", "list-item", "divider", "paragraph"]);
  const saved = await blocks();
  expect(saved[1]!.runs).toEqual([{ text: "Rendez-vous à la " }, { text: "salle.", b: true }]);
  expect(saved[2]).toMatchObject({ ordered: true, runs: [{ text: "Arriver" }] });
});

test("un lien a son propre libellé ; un collage perd scripts et événements ; un tableau s'ajoute", async () => {
  await page.keyboard.press("Shift+Home");
  await bar().getByRole("button", { name: "Lien", exact: true }).click();
  const panel = composer().getByRole("dialog", { name: "Ajouter un lien" });
  await expect(panel.getByLabel("Texte du lien")).toBeFocused();
  await panel.getByLabel("Texte du lien").fill("Voir le plan");
  await panel.getByLabel("Adresse du lien").fill("javascript:alert(1)");
  await panel.getByRole("button", { name: "Ajouter le lien" }).click();
  await expect(panel.getByRole("alert")).toBeVisible();
  await panel.getByLabel("Adresse du lien").fill(PLAN);
  await panel.getByRole("button", { name: "Ajouter le lien" }).click();
  const last = composer().getByRole("textbox", { name: "Paragraphe 6", exact: true });
  await expect(last.getByRole("link", { name: "Voir le plan" })).toHaveAttribute("href", PLAN);

  await last.click();
  await page.keyboard.press("End");
  await last.evaluate((el) => {
    const data = new DataTransfer();
    data.setData("text/html", ' et <b onclick="alert(1)">la carte</b><script>alert(2)</script><img src=x onerror="alert(3)">');
    data.setData("text/plain", " et la carte");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(last).toContainText("Voir le plan et la carte");
  expect(
    await composer()
      .locator(".block-editor")
      .evaluate((el) => el.querySelectorAll("script, img, [onclick], [onerror]").length),
  ).toBe(0);

  await bar().getByRole("button", { name: "Plus d'outils" }).click();
  await bar().getByRole("button", { name: "Tableau", exact: true }).click();
  await expect(composer().getByLabel("En-tête, colonne 1")).toBeFocused();
  await composer().getByLabel("En-tête, colonne 1").fill("Heure");
  await composer().getByLabel("En-tête, colonne 2").fill("Lieu");
  await composer().getByLabel("Ligne 1, colonne 1").fill("10 h");
  await composer().getByLabel("Ligne 1, colonne 2").fill("Salle fictive");
  await expectNoA11yViolations(page);
  await capture("editeur");

  await expect
    .poll(async () => (await blocks()).at(-2)?.rows)
    .toEqual([
      ["Heure", "Lieu"],
      ["10 h", "Salle fictive"],
    ]);
  const saved = await blocks();
  expect(saved[5]!.runs).toEqual([{ text: "Voir le plan", href: PLAN }, { text: " et " }, { text: "la carte", b: true }]);
});

test("l'aperçu montre la version sérialisée : HTML enrichi et texte de la même révision", async () => {
  await composer().getByRole("button", { name: "Aperçu" }).click();
  const preview = page.getByRole("dialog", { name: "Aperçu du mail" });
  const frame = preview.frameLocator("iframe");
  await expect(frame.getByRole("heading", { name: "Programme" })).toBeVisible();
  await expect(frame.locator("strong")).toHaveText(["salle.", "la carte"]);
  await expect(frame.getByRole("link", { name: "Voir le plan" })).toHaveAttribute("href", PLAN);
  await expect(frame.locator("ol > li")).toHaveText(["Arriver", "Jouer"]);
  await expect(frame.locator("hr")).toHaveCount(1);
  await expect(frame.locator("th")).toHaveText(["Heure", "Lieu"]);
  await preview.getByRole("tab", { name: "Téléphone (390 px)" }).click();
  await preview.getByText("Version texte (clients sans HTML)").click();
  await expect(preview.locator("pre")).toContainText("1. Arriver\n2. Jouer");
  await expect(preview.locator("pre")).toContainText(`Voir le plan (${PLAN}) et la carte`);
  // Analyse directe : ici, Playwright ne voit jamais le cadre isolé de l'aperçu « au repos » (aucune requête, aucune
  // mutation mesurées), et l'attente réseau d'expectNoA11yViolations ne se termine pas. La page est stable.
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
  await capture("apercu");
  await preview.getByRole("button", { name: "Fermer" }).click();
});
