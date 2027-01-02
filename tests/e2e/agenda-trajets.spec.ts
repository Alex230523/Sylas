import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { createCaptureToken } from "../../src/domains/tasks/capture";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";
import { FAKE_ROUTES_KEY } from "../support/fake-google-routes";
import { openFrom, openOnly } from "./fenetres";

/**
 * Agenda › Trajets et lieux (ADR 0085) : deux lieux fictifs, les signaux « je pars » et « j'arrive » d'un jeton
 * de portée « trajets », le trajet mesuré, son moyen de transport, la durée apprise. Tout est retiré à la fin.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const folder = process.env.SYLAS_E2E_CAPTURES;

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
  await pool?.query(`DELETE FROM route_settings`).catch(() => {});
  await pool?.query(`DELETE FROM frequent_places WHERE name LIKE '%(e2e-trajets)'`).catch(() => {});
  await pool?.query(`DELETE FROM capture_tokens WHERE label LIKE '%(e2e-trajets)'`).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("l'onglet de l'Agenda, deux lieux, un trajet mesuré par l'iPhone et sa durée", async () => {
  await page.goto("/agenda");
  await page.getByRole("navigation", { name: "Agenda" }).getByRole("link", { name: "Trajets et lieux" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Trajets et lieux" })).toBeVisible();
  await expect(page.getByRole("region", { name: /Trains \(SNCB\)/ })).toBeVisible();

  // Deux lieux, chacun depuis la fenêtre « + Ajouter un lieu ».
  for (const [name, kind] of [
    ["Domicile (e2e-trajets)", "Domicile"],
    ["Bureau (e2e-trajets)", "Travail"],
  ] as const) {
    const window = await openOnly(page, "Ajouter un lieu");
    await window.getByLabel("Nom").fill(name);
    await window.getByLabel("Genre").selectOption({ label: kind });
    await window.getByRole("button", { name: "Ajouter le lieu" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  const places = page.getByRole("region", { name: /^Lieux/ });
  await expect(places.getByRole("listitem")).toHaveCount(2);

  // L'iPhone : un jeton « trajets » signale un départ puis une arrivée ; un autre jeton est refusé.
  const made = async (scope: "trajets" | "sport") =>
    (await createCaptureToken(pool, { label: `iPhone ${scope} (e2e-trajets)`, scope }, "owner")).token;
  const [phone, wrong] = [await made("trajets"), await made("sport")];
  const send = (token: string, data: unknown) =>
    page.request.post("/api/capture/trajets", { headers: { authorization: `Bearer ${token}` }, data });
  expect((await send(wrong, { lieu: "Domicile (e2e-trajets)", sens: "depart" })).status()).toBe(401);
  expect((await send(phone, { lieu: "Nulle part", sens: "depart" })).status()).toBe(404);
  expect((await send(phone, { lieu: "Domicile (e2e-trajets)", sens: "ailleurs" })).status()).toBe(400);
  expect(await (await send(phone, { lieu: "domicile (E2E-trajets)", sens: "depart" })).json()).toMatchObject({
    ok: true,
    message: "Noté.",
  });
  // Le départ a eu lieu il y a 24 minutes : on recule le signal, puis l'arrivée fait le trajet.
  await pool.query(`UPDATE place_signals SET at = at - interval '24 minutes' WHERE kind = 'leave'`);
  const arrived = await (await send(phone, { lieu: "Bureau (e2e-trajets)", sens: "arrivee" })).json();
  expect(arrived).toMatchObject({ ok: true, repeated: false, message: "Trajet noté : 24 min." });
  expect(await (await send(phone, { lieu: "Bureau (e2e-trajets)", sens: "arrivee" })).json()).toMatchObject({ repeated: true });

  await page.reload();
  const recent = page.getByRole("region", { name: "Derniers trajets" });
  await expect(recent.getByRole("listitem")).toHaveCount(1);
  await expect(recent.getByRole("listitem")).toContainText("Domicile (e2e-trajets) vers Bureau (e2e-trajets) · 24 min");
  const habits = page.getByRole("region", { name: /Durées apprises/ });
  await expect(habits.getByRole("listitem")).toContainText("24 min la dernière fois");
  await expect(habits.getByRole("listitem")).toContainText("moyen non précisé");

  // Dire que c'était à vélo : la ligne apprise le reprend.
  await recent.getByRole("combobox", { name: /Moyen de transport/ }).selectOption({ label: "Vélo" });
  await expect(habits.getByRole("listitem")).toContainText("Vélo");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/agenda-trajets-1440.png`, fullPage: true });

  // Le mode d'emploi de l'iPhone se déplie ; il donne l'adresse à appeler.
  const phonePanel = page.getByRole("region", { name: /Mesure automatique/ });
  await phonePanel.getByText("Comment le régler (une fois par lieu)").click();
  await expect(phonePanel.getByText(/\/api\/capture\/trajets/)).toBeVisible();

  // Téléphone : rien ne dépasse de l'écran.
  await page.setViewportSize({ width: 390, height: 900 });
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/agenda-trajets-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.reload();

  // Modifier un lieu, retirer un trajet, retirer un lieu.
  const window = await openFrom(page, places.getByRole("button", { name: "Modifier : Bureau (e2e-trajets)" }));
  await window.getByLabel("Adresse (facultative)").fill("1 rue de l'Exemple, 1000 Bruxelles");
  await window.getByRole("button", { name: "Enregistrer" }).click();
  await expect(window.getByText("Lieu enregistré.")).toBeVisible();
  await window.getByRole("button", { name: "Fermer", exact: true }).click();
  await expect(places.getByText("1 rue de l'Exemple, 1000 Bruxelles")).toBeVisible();
  await recent.getByRole("button", { name: /^Retirer le trajet Domicile/ }).click();
  await expect(recent.getByText("Aucun trajet mesuré.")).toBeVisible();
  await expect(habits.getByText("Rien encore.", { exact: false })).toBeVisible();
  const second = await openFrom(page, places.getByRole("button", { name: "Modifier : Bureau (e2e-trajets)" }));
  await second.getByRole("button", { name: "Retirer le lieu Bureau (e2e-trajets)" }).click();
  await expect(places.getByRole("listitem")).toHaveCount(1);
});

test("itinéraires Google : rien sans clé, une clé essayée, une estimation comptée dans le quota", async () => {
  await pool.query(`DELETE FROM route_calls`);
  // Deux lieux avec une adresse (fictive).
  for (const [name, address] of [
    ["Maison (e2e-trajets)", "1 rue de l'Exemple, 1000 Bruxelles"],
    ["Club (e2e-trajets)", "2 avenue Témoin, 1050 Bruxelles"],
  ] as const) {
    await pool.query(`INSERT INTO frequent_places (name, kind, address, position) VALUES ($1, 'other', $2, 50)`, [name, address]);
  }
  await page.goto("/agenda/trajets");
  const panel = page.getByRole("region", { name: "Itinéraires Google" });
  await expect(panel.getByText("Rien ne part tant que tu", { exact: false })).toBeVisible();

  // Brancher une clé demande une connexion récente : la session de la chaîne de tests a plus de 30 minutes.
  const window = await openFrom(page, panel.getByRole("button", { name: "Brancher Google" }));
  await window.getByLabel("Clé de l'API Routes").fill("une-mauvaise-cle-de-vingt-caracteres");
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '2 hours'`);
  await window.getByRole("button", { name: "Brancher", exact: true }).click();
  await expect(window.getByRole("alert")).toContainText("reconfirme ton identité");
  await expect(window.getByRole("button", { name: "Reconfirmer mon identité" })).toBeVisible();
  // Le test « reconfirme » en rajeunissant la session en base, comme le parcours du lot 3.
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);

  // Une mauvaise clé est refusée et n'est pas gardée.
  await window.getByRole("button", { name: "Brancher", exact: true }).click();
  await expect(window.getByRole("alert")).toContainText("Google refuse cette clé");
  await expectNoA11yViolations(page);

  await window.getByLabel("Clé de l'API Routes").fill(FAKE_ROUTES_KEY);
  await window.getByLabel("Appels par mois, au plus").fill("4");
  await window.getByRole("button", { name: "Brancher", exact: true }).click();
  await expect(panel.getByText(/Branché\./)).toBeVisible();
  await expect(panel).toContainText("2 appels ce mois-ci sur 4 au plus");
  if (await page.getByRole("dialog").count()) await page.getByRole("dialog").getByRole("button", { name: "Fermer", exact: true }).click();

  // Une estimation : un appel de plus ; la redemander n'en coûte pas.
  await panel.getByRole("combobox", { name: "De", exact: true }).selectOption({ label: "Maison (e2e-trajets)" });
  await panel.getByLabel("Vers").selectOption({ label: "Club (e2e-trajets)" });
  await panel.getByLabel("Moyen").selectOption({ label: "Vélo" });
  await panel.getByRole("button", { name: "Demander à Google" }).click();
  const estimates = panel.getByRole("list", { name: "Estimations de Google" });
  await expect(estimates.getByRole("listitem")).toContainText("Maison (e2e-trajets) vers Club (e2e-trajets)");
  await expect(estimates.getByRole("listitem")).toContainText("19 min · 6,2 km");
  await expect(panel).toContainText("3 appels ce mois-ci sur 4 au plus");
  await panel.getByRole("button", { name: "Demander à Google" }).click();
  await expect(panel.getByText("Google n'a pas été rappelé", { exact: false })).toBeVisible();
  await expect(panel).toContainText("3 appels ce mois-ci sur 4 au plus");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/agenda-trajets-google-1440.png`, fullPage: true });

  // Le quota : le quatrième appel passe, le cinquième est refusé sans partir.
  await panel.getByLabel("Moyen").selectOption({ label: "À pied" });
  await panel.getByRole("button", { name: "Demander à Google" }).click();
  await expect(panel).toContainText("4 appels ce mois-ci sur 4 au plus");
  await panel.getByLabel("Moyen").selectOption({ label: "Voiture" });
  await panel.getByRole("button", { name: "Demander à Google" }).click();
  await expect(panel.getByRole("alert")).toContainText("Quota du mois atteint");

  // La clé n'est nulle part en clair ; débrancher l'efface.
  const stored = (await pool.query<{ k: string }>(`SELECT api_key_encrypted AS k FROM route_settings`)).rows[0]!.k;
  expect(stored).not.toContain(FAKE_ROUTES_KEY);
  await panel.getByRole("button", { name: "Débrancher Google" }).click();
  await expect(panel.getByRole("button", { name: "Brancher Google" })).toBeVisible();
  expect((await pool.query(`SELECT 1 FROM route_settings`)).rowCount).toBe(0);
});
