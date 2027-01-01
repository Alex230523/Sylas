import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { processFinds } from "../../src/automations/homestead-finds";
import type { LinkPreviewer } from "../../src/connectors/link-preview";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_FAKE_AI_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { FakeAnthropicRemote, reply } from "../support/fake-anthropic";
import { expectNoA11yViolations } from "./a11y";

/**
 * Parcours du lot 11 (trouvailles du Homestead) : une idée et un lien ajoutés
 * par le champ unique, un lien partagé deux fois, le partage de l'iPhone par
 * son jeton, la règle du worker (aperçu fictif, proposition du faux Claude),
 * la validation, le rangement à la main, la recherche, la modification, la
 * fenêtre « Équipements et idées » du plan, puis le téléphone. Données
 * fictives ; aucun site n'est contacté (aperçu simulé).
 */
const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
const ai = new FakeAnthropicRemote(E2E_FAKE_AI_URL);

test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;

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
});

test.afterAll(async () => {
  await pool?.end();
  await page?.context().close();
});

const status = (text: string) => page.getByRole("status").filter({ hasText: text });
const quickAdd = async (value: string) => {
  await page.getByLabel("Une trouvaille pour la maison").fill(value);
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
};
const inbox = () => page.getByRole("region", { name: /À trier/ });

/** Aperçu simulé : la page « lue » par le NAS, sans réseau. */
const previewer: LinkPreviewer = {
  async preview() {
    return { title: "Hamac de jardin fictif", description: "Coton bio, deux places", image: null };
  },
};

test("trouvailles : une idée et un lien en un geste, le partage de l'iPhone, un doublon refusé", async () => {
  await page.goto("/homestead/trouvailles");
  await expect(page.getByRole("heading", { name: "Trouvailles", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Trouvailles" })).toHaveAttribute("aria-current", "page");
  await expectNoA11yViolations(page);

  await quickAdd("un banc de pierre sous l'olivier (e2e)");
  await expect(status("Ajoutée à « À trier »")).toBeVisible();
  await quickAdd("https://hamac.example.test/modele?utm_source=insta");
  await expect(inbox().getByRole("article", { name: "À trier : hamac.example.test" })).toBeVisible();
  await quickAdd("https://hamac.example.test/modele pour la pergola");
  await expect(status("Ce lien est déjà dans tes trouvailles.")).toBeVisible();

  // L'iPhone : un jeton « Homestead » et le lien partagé.
  // Le mode d'emploi de chaque raccourci est dans l'étage « Avancé », replié : le lien qui le vise le déplie.
  await page.goto("/reglages/raccourcis#homestead");
  await expect(page.getByRole("region", { name: /Pour le Homestead/ })).toBeVisible();
  await page.getByLabel("Nom de l'appareil").fill("iPhone e2e (Homestead)");
  await page.getByLabel("Portée").selectOption("homestead");
  await page.getByRole("button", { name: "Créer un jeton" }).click();
  const token = (await page.locator("code.token").textContent())!.trim();
  await page.getByRole("button", { name: "J'ai copié le jeton" }).click();
  const shared = await page.request.post("/api/capture/homestead", {
    headers: { authorization: `Bearer ${token}` },
    data: { texte: "Un projecteur d'aurore boréale pour la chambre (e2e)", source: "dictee" },
  });
  expect(shared.status()).toBe(201);
  expect(JSON.stringify(await shared.json())).not.toContain("aurore");
  // Ce jeton n'ouvre pas les autres portes.
  expect(
    (await page.request.post("/api/capture/note", { headers: { authorization: `Bearer ${token}` }, data: { texte: "x" } })).status(),
  ).toBe(401);
  await page.goto("/homestead/trouvailles");
  await expect(inbox().getByRole("article")).toHaveCount(3);
  await expect(inbox()).toContainText("Claude prépare une proposition…");
});

test("trouvailles : le worker lit le lien, Claude propose, Alex valide ou range lui-même", async () => {
  const space = (await pool.query<{ item_id: string }>(`SELECT item_id FROM homestead_spaces LIMIT 1`)).rows[0]?.item_id ?? null;
  await ai.queue(
    reply.json({ kind: "idea", theme: "garden", title: "Banc de pierre sous l'olivier", space: 0, element: 0, price: null, summary: "" }),
    reply.json({
      kind: "product",
      theme: "decor",
      title: "Hamac de jardin fictif",
      space: space ? 1 : 0,
      element: 0,
      price: 129,
      summary: "Un hamac deux places.",
    }),
    reply.json({ kind: "idea", theme: "tech", title: "Projecteur d'aurore boréale", space: 0, element: 0, price: null, summary: "" }),
  );
  const run = await processFinds(
    pool,
    { keyring, env: { SYLAS_ANTHROPIC_BASE_URL: E2E_FAKE_AI_URL } },
    "automation:trouvailles-homestead",
    false,
    previewer,
  );
  expect(run).toMatchObject({ previews: 1, failed: 0 });
  expect(run.proposals).toHaveLength(3);

  await page.reload();
  const hamac = inbox().getByRole("article", { name: "À trier : Hamac de jardin fictif" });
  await expect(hamac).toContainText("Proposition de Claude");
  await expect(hamac.getByLabel("Sorte")).toHaveValue("product");
  await expect(hamac.getByLabel("Thème")).toHaveValue("decor");
  await expectNoA11yViolations(page);
  await hamac.getByLabel("État").selectOption({ label: "Retenu" });
  await hamac.getByRole("button", { name: "Ranger : Hamac de jardin fictif" }).click();
  await expect(inbox().getByRole("article", { name: "À trier : Hamac de jardin fictif" })).toHaveCount(0);

  // Alex corrige la proposition avant de ranger.
  const bench = inbox().getByRole("article", { name: "À trier : Banc de pierre sous l'olivier" });
  await bench.getByLabel("Thème").selectOption({ label: "Construction et architecture" });
  await bench.getByRole("button", { name: /^Ranger/ }).click();
  await expect(bench).toHaveCount(0);
  const aurora = inbox().getByRole("article", { name: /Projecteur/ });
  await aurora.getByRole("button", { name: /^Ranger/ }).click();
  await expect(inbox()).toHaveCount(0);

  const card = page.getByRole("article", { name: "Hamac de jardin fictif" });
  await expect(card).toContainText("Équipement · Retenu · Déco et mobilier");
  await expect(card).toContainText("129 €");
  await expect(card.getByRole("link", { name: /hamac\.example\.test/ })).toHaveAttribute("href", "https://hamac.example.test/modele");
});

test("trouvailles : chercher par mot, thème et sorte ; modifier une fiche", async () => {
  await page.getByLabel("Mots").fill("hamac");
  await page.getByRole("button", { name: "Chercher" }).click();
  await expect(page).toHaveURL(/q=hamac/);
  await expect(page.getByRole("status").filter({ hasText: "1 trouvaille pour cette recherche." })).toBeVisible();
  await page.getByRole("link", { name: "Tout voir" }).click();
  await page
    .getByRole("navigation", { name: "Thèmes" })
    .getByRole("link", { name: /Construction et architecture/ })
    .click();
  await expect(page.getByRole("article", { name: "Banc de pierre sous l'olivier" })).toBeVisible();
  await expect(page.getByRole("article", { name: "Hamac de jardin fictif" })).toHaveCount(0);
  await page.goto("/homestead/trouvailles?sorte=idea");
  await expect(page.getByRole("article")).toHaveCount(2);

  await page.goto("/homestead/trouvailles");
  const card = page.getByRole("article", { name: "Hamac de jardin fictif" });
  await card.getByText("Modifier").click();
  await card.getByLabel("État").selectOption({ label: "Choisi" });
  await card.getByLabel("Pour (une ligne par point)").fill("Coton bio\nDeux places");
  await card.getByLabel("Contre (une ligne par point)").fill("À rentrer l'hiver");
  await card.getByRole("button", { name: "Enregistrer : Hamac de jardin fictif" }).click();
  await expect(status("Enregistrée.")).toBeVisible();
  await expect(card.getByRole("listitem").filter({ hasText: "Coton bio" })).toBeVisible();
  await expect(card).toContainText("Équipement · Choisi");
  await expectNoA11yViolations(page);

  // La palette mène au champ unique, curseur dedans (une vraie navigation, pas un simple saut d'ancre).
  await page.goto("/homestead");
  await page.goto("/homestead/trouvailles#ajouter");
  await expect(page.getByLabel("Une trouvaille pour la maison")).toBeFocused();
});

test("trouvailles : la fenêtre « Équipements et idées » du plan 3D, la fiche de l'espace", async () => {
  // Un espace avec une partie sur le plan, et le hamac rangé dans cet espace.
  const { rows } = await pool.query<{ item_id: string }>(
    `SELECT p.space_id AS item_id FROM homestead_parts p WHERE p.space_id IS NOT NULL AND p.archived_at IS NULL AND p.parent_id IS NULL LIMIT 1`,
  );
  test.skip(!rows[0], "aucune partie planifiée sur le plan (parcours du lot 10)");
  const spaceId = rows[0]!.item_id;
  const hamac = (
    await pool.query<{ item_id: string }>(
      `SELECT f.item_id FROM homestead_finds f JOIN items i ON i.id = f.item_id WHERE i.title = 'Hamac de jardin fictif'`,
    )
  ).rows[0]!.item_id;
  await pool.query(`UPDATE homestead_finds SET space_id = $1 WHERE item_id = $2`, [spaceId, hamac]);
  const partName = (await pool.query<{ name: string }>(`SELECT name FROM homestead_parts WHERE space_id = $1`, [spaceId])).rows[0]!.name;

  await page.goto("/homestead/plan");
  await page.getByRole("button", { name: `Ouvrir ${partName}` }).click();
  const pane = page.getByRole("region", { name: `Fenêtres de ${partName}` }).getByRole("region", { name: "Équipements et idées" });
  await expect(pane.getByRole("link", { name: /Hamac de jardin fictif/ })).toBeVisible();
  await pane.getByRole("link", { name: "Trouvailles de l'espace" }).click();
  await expect(page).toHaveURL(new RegExp(`espace=${spaceId}`));
  await expect(page.getByRole("article", { name: "Hamac de jardin fictif" })).toBeVisible();

  await page.goto(`/homestead/espaces/${spaceId}`);
  await expect(page.getByRole("region", { name: /Trouvailles/ }).getByRole("link", { name: /Hamac de jardin fictif/ })).toBeVisible();
});

test("trouvailles : sur téléphone, ajouter et retrouver", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/homestead/trouvailles");
  await expect(page.getByLabel("Une trouvaille pour la maison")).toBeVisible();
  await expect(page.getByRole("article", { name: "Hamac de jardin fictif" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
});
