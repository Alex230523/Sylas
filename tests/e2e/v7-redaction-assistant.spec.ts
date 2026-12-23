import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { getAiSettings, setApiKey } from "../../src/ai/settings";
import { FAKE_ANTHROPIC_KEY, FakeAnthropicRemote, reply } from "../support/fake-anthropic";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_FAKE_AI_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 07D (première partie) : l'assistant de rédaction dans la fenêtre des mails. Corrections
 * locales pendant la frappe (compteur, liste, « Tout corriger » qui se défait d'un coup), puis un passage choisi
 * retravaillé par l'IA après accord explicite, et un passage sensible qui ne part pas. Faux serveur Claude.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let hadKey = false;
const ai = new FakeAnthropicRemote(E2E_FAKE_AI_URL);
const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
const SUBJECT = "Assistant (e2e-07d)";
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES
    ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-assistant-${name}.png` })
    : Promise.resolve();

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
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('e2e-07d', 'gmail', 'Gmail e2e-07d', true, '{"address":"alex.e2e07d@example.test","provider":"google"}')
     ON CONFLICT (id) DO UPDATE SET enabled = true`,
  );
  hadKey = (await getAiSettings(pool, {})).keySource === "sylas";
  if (!hadKey) await setApiKey(pool, keyring, FAKE_ANTHROPIC_KEY, "owner");
  await ai.reset();
});

test.afterAll(async () => {
  if (!hadKey) await setApiKey(pool, keyring, null, "owner").catch(() => {});
  await pool?.query(`DELETE FROM mail_drafts WHERE connector_id = 'e2e-07d'`).catch(() => {});
  await pool?.query(`DELETE FROM connectors WHERE id = 'e2e-07d'`).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const composer = () => page.locator(".composer-window").filter({ visible: true });
const paragraph = (n: number) => composer().getByRole("textbox", { name: `Paragraphe ${n}`, exact: true });

test("corrections locales pendant la frappe : compteur, liste, « Tout corriger » avec aperçu, une seule annulation", async () => {
  await page.goto("/mails");
  await page.getByRole("button", { name: "Nouveau mail", exact: true }).click();
  await composer().getByLabel("De").selectOption("e2e-07d");
  await composer().getByLabel("Objet").fill(SUBJECT);
  await paragraph(1).fill("Bonjour  Camille ,merci pour pour l'acceuil.");
  const open = composer().getByRole("button", { name: /^Assistant \d+ suggestions?$/ });
  await expect(open).toHaveText("Assistant 5 suggestions");

  await open.click();
  const panel = page.getByRole("dialog", { name: "Suggestions de l'assistant" });
  await expect(panel.getByRole("status").first()).toHaveText("5 suggestions");
  await expect(panel.getByText("Orthographe")).toBeVisible();
  await expectNoA11yViolations(page);
  await capture("suggestions");

  await panel.getByRole("button", { name: "Accepter : accueil" }).click();
  await expect(paragraph(1)).toHaveText("Bonjour  Camille ,merci pour pour l'accueil.");
  await expect(panel.getByRole("status").first()).toHaveText("4 suggestions");

  await panel.getByRole("button", { name: "Tout corriger (4)" }).click();
  await expect(panel.getByRole("group", { name: "Corrections appliquées ensemble" })).toContainText("pour » → « (rien) »");
  await panel.getByRole("button", { name: "Appliquer ces 4 corrections" }).click();
  await expect(paragraph(1)).toHaveText("Bonjour Camille, merci pour l'accueil.");
  await expect(panel.getByText("Aucune suggestion : le texte reste modifiable.")).toBeVisible();

  // Les quatre corrections groupées se défont en un geste ; la correction acceptée à part reste.
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await composer().getByRole("button", { name: "Annuler la dernière action" }).click();
  await expect(paragraph(1)).toHaveText("Bonjour  Camille ,merci pour pour l'accueil.");
});

test("un passage choisi part chez l'IA seulement après accord ; avant et après, puis Remplacer", async () => {
  await paragraph(1).fill("Je voulais vraiment te remercier pour ton accueil chaleureux de samedi dernier au club.");
  await paragraph(1).press("ControlOrMeta+a");
  await page.getByRole("button", { name: "Assistant de rédaction pour la sélection" }).click();
  const panel = page.getByRole("dialog", { name: "Assistant de rédaction" });
  await expect(panel.getByRole("textbox", { name: "Passage choisi (modifiable)" })).toHaveText(
    "Je voulais vraiment te remercier pour ton accueil chaleureux de samedi dernier au club.",
  );
  const before = (await ai.state()).count;
  await panel.getByRole("button", { name: "Raccourcir" }).click();
  const consent = panel.getByRole("group", { name: "Accord avant l'envoi" });
  await expect(consent).toContainText("partira chez Claude (Anthropic)");
  await expect(consent).toContainText("coût maximal");
  expect((await ai.state()).count).toBe(before);
  await expectNoA11yViolations(page);

  await ai.queue(reply.json({ text: "Merci pour ton accueil chaleureux de samedi au club.", note: "Plus court, même sens." }));
  await consent.getByRole("button", { name: "Envoyer ce passage" }).click();
  const result = panel.getByRole("group", { name: "Proposition : Raccourcir" });
  await expect(result.locator("del").first()).toContainText("Je voulais vraiment te remercier");
  await expect(result).toContainText("Plus court, même sens.");
  const sent = await ai.state();
  expect(sent.count).toBe(before + 1);
  expect(sent.lastUserText).toContain("<passage>");
  expect(sent.lastUserText).not.toContain(SUBJECT);
  await capture("avant-apres");
  await result.getByRole("button", { name: "Remplacer" }).click();
  await expect(paragraph(1)).toHaveText("Merci pour ton accueil chaleureux de samedi au club.");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

test("un passage qui semble contenir un mot de passe ne part chez aucune IA ; la rédaction continue", async () => {
  await paragraph(1).fill("Le mot de passe : Exemple-Fictif-42 pour la salle.");
  await paragraph(1).press("ControlOrMeta+a");
  await page.getByRole("button", { name: "Assistant de rédaction pour la sélection" }).click();
  const panel = page.getByRole("dialog", { name: "Assistant de rédaction" });
  const before = (await ai.state()).count;
  await panel.getByRole("button", { name: "Reformuler" }).click();
  await panel.getByRole("group", { name: "Accord avant l'envoi" }).getByRole("button", { name: "Envoyer ce passage" }).click();
  await expect(panel.getByRole("alert")).toContainText("il ne part chez aucune IA");
  expect((await ai.state()).count).toBe(before);
  await page.keyboard.press("Escape");
  await expect(paragraph(1)).toHaveText("Le mot de passe : Exemple-Fictif-42 pour la salle.");
  await composer().getByRole("button", { name: "Supprimer le brouillon" }).click();
});
