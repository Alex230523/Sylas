import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Parcours du lot 16 (proches, ADR 0046) : Alex invite Camille avec la
 * Maison en écriture ; le lien n'est montré qu'une fois. Camille crée son
 * compte depuis ce lien, arrive sur sa page Sécurité, et ne voit rien d'autre :
 * le cockpit la renvoie vers ses espaces, les API d'Alex lui répondent 403, et
 * le lien ne sert plus. Alex retire ensuite son accès.
 *
 * Les gestes d'Alex demandent une connexion de moins de 10 minutes : le test
 * la « reconfirme » en rajeunissant sa session en base (comme lot-03).
 */
test.describe.configure({ mode: "serial" });

let owner: Page;
let pool: Pool;
let link = "";

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
  });
  owner = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM "user" WHERE role = 'member'`);
  await pool?.query(`DELETE FROM member_invitations`);
  await pool?.end();
  await owner?.context().close();
});

test("Alex invite un proche : le lien n'est montré qu'une fois", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  await owner.goto("/reglages/proches");
  await expect(owner.getByRole("heading", { level: 1, name: "Proches" })).toBeVisible();
  // Sans connexion récente, la page demande de confirmer son identité.
  await expect(owner.getByRole("heading", { name: "Confirmer ton identité" })).toBeVisible();
  await pool.query(`UPDATE "session" SET "createdAt" = now() WHERE "userId" IN (SELECT id FROM "user" WHERE role = 'owner')`);
  await owner.reload();
  await expect(owner.getByRole("heading", { name: "Confirmer ton identité" })).toBeHidden();
  await expectNoA11yViolations(owner);

  const form = owner.getByRole("form", { name: "Inviter un proche" });
  await form.getByLabel("Prénom du proche").fill("Camille");
  await form.getByLabel(/^Maison/).selectOption("write");
  await form.getByLabel(/^Calendrier/).selectOption("read");
  await form.getByRole("button", { name: "Créer le lien d'invitation" }).click();
  const shown = owner.locator("code.token");
  await expect(shown).toContainText("/invitation/sylas_inv_");
  link = (await shown.textContent())!.trim();
  await expect(owner.getByRole("list", { name: "Invitations en attente" })).toContainText("Camille");
  await owner.getByRole("button", { name: "J'ai envoyé le lien" }).click();
  await expect(owner.locator("code.token")).toHaveCount(0);
});

test("Camille crée son compte depuis le lien, puis ne voit que ses espaces", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: E2E_BASE_URL, locale: "fr-BE", timezoneId: "Europe/Brussels" });
  const camille = await context.newPage();
  await camille.goto(new URL(link).pathname);
  await expect(camille.getByText("Bienvenue, Camille.")).toContainText("Maison, Calendrier");
  await expectNoA11yViolations(camille);
  await camille.getByLabel("Email").fill("camille@example.test");
  await camille.getByLabel("Mot de passe (12 caractères minimum)").fill("Phrase-de-passe-camille-2026");
  await camille.getByLabel("Confirmer le mot de passe").fill("Phrase-de-passe-camille-2026");
  await camille.getByRole("button", { name: "Créer mon compte" }).click();

  await expect(camille).toHaveURL(/\/proches\/securite$/);
  await expect(camille.getByRole("heading", { level: 1, name: "Sécurité" })).toBeVisible();
  await expect(camille.getByText("Dernière étape.")).toBeVisible();
  await expectNoA11yViolations(camille);

  // Le cockpit et ses API sont à Alex seul ; sans passkey ni TOTP, ses espaces restent fermés.
  await camille.goto("/");
  await expect(camille).toHaveURL(/\/proches\/securite$/);
  for (const path of ["/api/search?q=maison", "/api/notifications", "/api/homestead/plan"]) {
    expect((await camille.request.get(path)).status()).toBe(403);
  }
  // Le lien ne sert plus.
  await camille.goto(new URL(link).pathname);
  await expect(camille.getByText("Ce lien d'invitation ne vaut plus")).toBeVisible();
  await context.close();

  const rows = await pool.query<{ role: string; spaces: string }>(
    `SELECT u.role, string_agg(s.space || ':' || s.level, ',' ORDER BY s.space) AS spaces
       FROM "user" u JOIN member_spaces s ON s.user_id = u.id WHERE u.email = 'camille@example.test' GROUP BY u.role`,
  );
  expect(rows.rows).toEqual([{ role: "member", spaces: "calendrier:read,maison:write" }]);
});

test("Alex voit Camille, change ses espaces, puis retire son accès", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now() WHERE "userId" IN (SELECT id FROM "user" WHERE role = 'owner')`);
  await owner.goto("/reglages/proches");
  const list = owner.getByRole("list", { name: "Proches" });
  await expect(list).toContainText("Camille");
  await expect(list).toContainText("sécurité à terminer");
  await list.getByLabel(/^Livres/).selectOption("read");
  await list.getByRole("button", { name: "Enregistrer les espaces de Camille" }).click();
  await expect(owner.getByText("Espaces enregistrés.")).toBeVisible();

  owner.once("dialog", (dialog) => void dialog.accept());
  await list.getByRole("button", { name: "Retirer l'accès de Camille" }).click();
  await expect(owner.getByText("Accès retiré.")).toBeVisible();
  await expect(owner.getByRole("list", { name: "Proches" })).toHaveCount(0);
  expect((await pool.query(`SELECT 1 FROM "user" WHERE email = 'camille@example.test'`)).rowCount).toBe(0);
});
