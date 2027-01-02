import { expect, test, type Page } from "@playwright/test";
import { getAiSettings, setApiKey } from "../../src/ai/settings";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { createPool, type Pool } from "../../src/lib/db";
import { createItem } from "../../src/lib/items/items";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_FAKE_AI_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { FAKE_ANTHROPIC_KEY, FakeAnthropicRemote, reply } from "../support/fake-anthropic";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 13A : une signature mise en forme, du réglage à l'aperçu ; « Mon style personnel » relevé avec
 * accord, corrigé, puis utilisé par l'assistant. Données fictives, faux serveur Claude, aucun envoi.
 */
test.describe.configure({ mode: "serial" });

const account = "e2e-13a";
const label = "Gmail e2e-13a";
const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
const ai = new FakeAnthropicRemote(E2E_FAKE_AI_URL);
let page: Page;
let pool: Pool;
let hadKey = false;
const mailIds: string[] = [];
const composer = () => page.locator(".composer-window").filter({ visible: true });
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-style-${name}.png` }) : Promise.resolve();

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
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ($1, 'gmail', $2, true, '{"address":"alex.e2e13a@example.test","provider":"google"}')
     ON CONFLICT (id) DO UPDATE SET enabled = true`,
    [account, label],
  );
  for (let i = 0; i < 6; i++) {
    const item = await createItem(
      pool,
      { kind: "mail", title: "Envoyé (e2e-13a)", source: account, externalId: `s${i}`, contextId: "volte" },
      `connector:${account}`,
    );
    mailIds.push(item.id);
    await pool.query(
      `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_address, to_addresses, subject, body_text, received_at, is_read)
       VALUES ($1, $2, $3, 'sent', 'alex.e2e13a@example.test', '[{"name":null,"address":"inconnu13a@example.test"}]', 'Envoyé (e2e-13a)', $4, now() - interval '40 days', true)`,
      [item.id, account, `s${i}`, "Salut Noa,\nTu peux regarder le plan ? Du coup on avance !\nÀ bientôt"],
    );
  }
  hadKey = (await getAiSettings(pool, {})).keySource === "sylas";
  if (!hadKey) await setApiKey(pool, keyring, FAKE_ANTHROPIC_KEY, "owner");
  await ai.reset();
});

test.afterAll(async () => {
  if (!hadKey) await setApiKey(pool, keyring, null, "owner").catch(() => {});
  await pool.query("DELETE FROM writing_styles WHERE context_id = 'volte'");
  await pool.query("DELETE FROM mail_drafts WHERE connector_id = $1", [account]);
  await pool.query("UPDATE items SET archived_at = now() WHERE id = ANY($1)", [mailIds]);
  await pool.query("DELETE FROM connectors WHERE id = $1", [account]);
  await pool.query("DELETE FROM mail_logos");
  await pool.end();
  await page?.context().close();
});

test("signature : gras, lien et retour à la ligne, enregistrés puis relus", async () => {
  await page.goto("/reglages/mails");
  const panel = page.getByRole("region", { name: `${label} — alex.e2e13a@example.test` });
  const form = panel.locator("form").filter({ has: page.getByRole("textbox", { name: `Complète (${label})` }) });
  const field = form.getByRole("textbox", { name: `Complète (${label})` });
  // L'éditeur s'ouvre dans une fenêtre, depuis la ligne de la signature (règle 8 des Réglages).
  await panel.getByRole("button", { name: `Écrire : Complète (${label})` }).click();
  const sheet = page.getByRole("dialog", { name: `Signature : Complète (${label})` });
  await field.click();
  // Échap dans le panneau du lien ne ferme que lui : la fenêtre et sa saisie restent.
  await form.getByRole("button", { name: "Lien", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Ajouter un lien" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Ajouter un lien" })).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await field.click();
  await page.keyboard.type("Alex Essai");
  await page.keyboard.press("Shift+Home");
  await form.getByRole("button", { name: "Gras" }).click();
  await expect(form.getByRole("button", { name: "Gras" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await form.getByRole("button", { name: "Lien", exact: true }).click();
  const link = page.getByRole("dialog", { name: "Ajouter un lien" });
  await link.getByLabel("Texte du lien").fill("Club fictif");
  await link.getByLabel("Adresse du lien").fill("https://club.example.test");
  await link.getByRole("button", { name: /^(Ajouter|Enregistrer|Insérer)/ }).click();
  await expect(field.locator("strong")).toHaveText("Alex Essai");
  await expect(field.locator("a")).toHaveAttribute("href", "https://club.example.test");
  await capture("signature");
  await expectNoA11yViolations(page);
  await form.getByRole("button", { name: `Enregistrer : Complète (${label})` }).click();
  await expect(sheet).toBeHidden();
  await expect(panel.getByText("Signature enregistrée.")).toBeVisible();
  await expect(panel.getByText("Alex Essai · Club fictif")).toBeVisible();
  await page.reload();
  // Relue : la fenêtre rouverte montre la signature enregistrée (et reste ouverte pour le logo, juste après).
  await panel.getByRole("button", { name: `Modifier : Complète (${label})` }).click();
  await expect(field.locator("strong")).toHaveText("Alex Essai");
  const row = (await pool.query("SELECT body, runs FROM mail_signatures WHERE connector_id = $1", [account])).rows[0];
  expect(row).toEqual({
    body: "Alex Essai\nClub fictif",
    runs: [{ text: "Alex Essai", b: true }, { text: "\n" }, { text: "Club fictif", href: "https://club.example.test" }],
  });
});

test("logo : un dessin devient une image, réglée, enregistrée avec la signature et reprise ailleurs", async () => {
  const form = (kind: string) => page.locator("form").filter({ has: page.getByRole("textbox", { name: `${kind} (${label})` }) });
  const full = form("Complète");
  // Un SVG large, au bord transparent : SYLAS n'en garde qu'une image.
  await full.getByLabel("Ajouter un logo (facultatif)").setInputFiles({
    name: "club.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><rect x="5" y="5" width="290" height="90" rx="20" fill="#1d4ed8"/><circle cx="60" cy="50" r="25" fill="#fff"/></svg>`,
    ),
  });
  const image = full.getByRole("group", { name: /^Logo/ }).locator("img").first();
  await expect.poll(() => image.evaluate((n: HTMLImageElement) => [n.naturalWidth, n.naturalHeight, n.width])).toEqual([600, 200, 140]);
  await full.getByLabel("Description du logo").fill("Logo du club fictif");
  await full.getByLabel(/^Largeur/).fill("180");
  await full.getByLabel("Lien au clic (facultatif)").fill("https://club.example.test");
  await image.scrollIntoViewIfNeeded();
  await capture("logo-reglage");
  await expectNoA11yViolations(page);
  await full.getByRole("button", { name: `Enregistrer : Complète (${label})` }).click();
  const panel = page.getByRole("region", { name: `${label} — alex.e2e13a@example.test` });
  await expect(panel.getByText("Signature enregistrée.")).toBeVisible();
  await expect(panel.getByText(/Club fictif · avec logo/)).toBeVisible();
  const row = (
    await pool.query(
      "SELECT s.logo, l.mime, l.size_bytes FROM mail_signatures s JOIN mail_logos l ON l.id::text = s.logo->>'id' WHERE s.connector_id = $1",
      [account],
    )
  ).rows[0];
  expect(row).toMatchObject({ mime: "image/png", logo: { alt: "Logo du club fictif", width: 180, href: "https://club.example.test" } });
  await page.reload();
  await panel.getByRole("button", { name: `Modifier : Complète (${label})` }).click();
  await expect.poll(() => image.evaluate((n: HTMLImageElement) => n.naturalWidth)).toBe(600);
  await page
    .getByRole("dialog", { name: `Signature : Complète (${label})` })
    .getByRole("button", { name: "Fermer" })
    .click();
  // La signature courte le reprend sans nouveau dépôt.
  await panel.getByRole("button", { name: `Écrire : Courte (${label})` }).click();
  const short = form("Courte");
  await short.getByRole("button", { name: "Reprendre le logo « Logo du club fictif »" }).click();
  await expect(short.getByLabel("Description du logo")).toHaveValue("Logo du club fictif");
  await short.getByRole("button", { name: /^Retirer le logo/ }).click();
  await expect(short.getByLabel("Ajouter un logo (facultatif)")).toBeVisible();
  await page
    .getByRole("dialog", { name: `Signature : Courte (${label})` })
    .getByRole("button", { name: "Fermer" })
    .click();
});

test("style : relevé seulement après accord, expliqué, corrigé, suspendu puis repris", async () => {
  const panel = page.getByRole("region", { name: "Mon style personnel" });
  await panel.getByRole("button", { name: /^Volte, autres destinataires \(6 mails\)/ }).click();
  const box = page.getByRole("dialog", { name: "Relever mon style" });
  await expect(box).toContainText("rien ne part chez une IA");
  expect((await pool.query("SELECT 1 FROM writing_styles")).rowCount).toBe(0);
  await expectNoA11yViolations(page);
  await box.getByRole("button", { name: "Relire mes mails envoyés" }).click();
  await expect(box).toHaveCount(0);
  await expect(panel).toContainText("« Salut + prénom » · « À bientôt » · tutoiement");
  await expect(panel).toContainText("Tournures : du coup.");
  await panel.getByRole("button", { name: /^Corriger…/ }).click();
  const edit = page.getByRole("dialog", { name: "Corriger mon style" });
  await edit.getByLabel("Formule de fin").selectOption("belle-journee");
  await expectNoA11yViolations(page);
  await edit.getByRole("button", { name: "Enregistrer" }).click();
  await expect(panel).toContainText("« Belle journée »");
  await expect(panel).toContainText("corrigé par toi");
  await panel.getByRole("button", { name: /^Suspendre/ }).click();
  await expect(panel.getByText("Suspendu", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: /^Reprendre/ }).click();
  await expect(panel.getByText("Suspendu", { exact: true })).toHaveCount(0);
  await panel.scrollIntoViewIfNeeded();
  await capture("profil");
});

test("rédaction : la signature garde ses styles, « Mon style » suit le projet et n'envoie que des préférences", async () => {
  await page.goto("/mails");
  await page.getByRole("button", { name: "Nouveau mail", exact: true }).click();
  await composer().getByLabel("De").selectOption(account);
  await composer().getByLabel("Objet").fill("Style (e2e-13a)");
  const signature = composer().locator(".composer-signature-text");
  await expect(signature).toContainText("Club fictif");
  await composer().getByRole("button", { name: "Aperçu" }).click();
  const frame = page.getByRole("dialog", { name: "Aperçu du mail" }).frameLocator("iframe");
  await expect(frame.locator("strong")).toHaveText("Alex Essai");
  await expect(frame.getByRole("link", { name: "Club fictif", exact: true })).toHaveAttribute("href", "https://club.example.test");
  // Le logo de l'aperçu est l'image elle-même : le cadre isolé ne lit aucune adresse.
  const logo = frame.getByRole("img", { name: "Logo du club fictif" });
  await expect(logo).toHaveAttribute("src", /^data:image\/png/);
  await expect.poll(() => logo.evaluate((n: HTMLImageElement) => [n.naturalWidth, n.width])).toEqual([600, 180]);
  await logo.scrollIntoViewIfNeeded();
  await capture("logo-apercu");
  await page.getByRole("dialog", { name: "Aperçu du mail" }).getByRole("button", { name: "Fermer" }).click();
  // Retiré pour ce mail seulement, puis remis en reprenant la signature.
  const inMail = composer().getByRole("img", { name: "Logo du club fictif" });
  await inMail.scrollIntoViewIfNeeded();
  await capture("logo-redaction");
  await composer().getByRole("button", { name: "Modifier pour ce mail" }).click();
  await composer().getByRole("button", { name: "Retirer le logo de ce mail" }).click();
  await expect(inMail).toHaveCount(0);
  await composer().getByRole("button", { name: "Terminer" }).click();
  await composer()
    .getByLabel(/^Signature \(/)
    .selectOption({ label: "Complète — compte" });
  await composer().getByRole("button", { name: "Remplacer ma retouche" }).click();
  await expect(inMail).toBeVisible();

  const text = composer().getByRole("textbox", { name: "Paragraphe 1", exact: true });
  const open = async () => {
    await text.click();
    await text.press("ControlOrMeta+a");
    await page.getByRole("button", { name: "Assistant de rédaction pour la sélection" }).click();
    return page.getByRole("dialog", { name: "Assistant de rédaction" });
  };
  await text.fill("Je vous prie de bien vouloir consulter le plan ci-joint.");
  let panel = await open();
  await expect(panel.getByRole("button", { name: "Reformuler" })).toBeVisible();
  // Hors projet, le profil de Volte n'est pas proposé.
  await expect(panel.getByRole("button", { name: "Mon style" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await composer().getByLabel("Projet").selectOption("volte");
  panel = await open();
  await expect(panel).toContainText("Mon style : « Salut + prénom » · « Belle journée »");
  await panel.getByRole("button", { name: "Mon style" }).click();
  await ai.queue(reply.json({ text: "Tu peux jeter un œil au plan ci-joint ?", note: "Dans ton style." }));
  await panel.getByRole("button", { name: "Envoyer ce passage" }).click();
  const result = panel.getByRole("group", { name: "Proposition : Mon style" });
  await expect(result).toContainText("Dans ton style.");
  const sent = (await ai.state()).lastUserText;
  expect(sent).toContain("préfère « Belle journée »");
  expect(sent).not.toMatch(/Noa|regarder|Volte/);
  await capture("assistant");
  await expectNoA11yViolations(page);
  await result.getByRole("button", { name: "Remplacer" }).click();
  await expect(text).toHaveText("Tu peux jeter un œil au plan ci-joint ?");
  await page.keyboard.press("Escape");
});

test("sur un téléphone, en sombre : réglages lisibles, sans débordement", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/reglages/mails#signatures");
  // La ligne de la signature, puis son éditeur dans la fenêtre : les deux se lisent sans déborder.
  const open = page.getByRole("button", { name: `Modifier : Complète (${label})` });
  await open.scrollIntoViewIfNeeded();
  await capture("telephone-sombre");
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await open.click();
  const sheet = page.getByRole("dialog", { name: `Signature : Complète (${label})` });
  await expect(sheet.getByRole("textbox", { name: `Complète (${label})` })).toBeVisible();
  await capture("telephone-sombre-fenetre");
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await sheet.getByRole("button", { name: "Fermer" }).click();
});
