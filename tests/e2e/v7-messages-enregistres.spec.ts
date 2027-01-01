import { expect, test, type Page } from "@playwright/test";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 15A : enregistrer une bulle et y revenir, suivre une citation loin dans le fil, filtrer un
 * groupe, ranger une conversation dans deux projets. Relève fictive ; rien ne part vers une messagerie.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let tokenId = "";
let accountId = "";
const GROUP = "Groupe Repères (e2e-15a)";
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-repere-${name}.png` });
};
const log = () => page.getByRole("log", { name: `Messages de ${GROUP}` });
const bubble = (text: string) => log().locator(".msg-row").filter({ hasText: text });
const openThread = async () => {
  await page.goto("/messages");
  await page
    .getByRole("region", { name: "Conversations" })
    .getByRole("button", { name: /Groupe Repères/ })
    .click();
  await expect(bubble("Et pour la salle ?")).toBeVisible();
};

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
  const created = await createCaptureToken(pool, { label: "Relève (e2e-15a)", scope: "messages" }, "owner");
  tokenId = created.record.id;
  const now = Date.now();
  const item = (id: string, minutesAgo: number, text: string, sender?: string, replyTo?: string) => ({
    chat: "e2e-15a",
    id,
    outgoing: !sender,
    sender: sender ?? "Alex",
    timestamp: new Date(now - minutesAgo * 60_000).toISOString(),
    sortKey: String(20_000_000 - minutesAgo),
    text,
    replyTo,
  });
  // Assez de messages entre la question et sa réponse pour que la question ne soit pas dans la première page.
  const filler = Array.from({ length: 90 }, (_, i) => item(`f${i}`, 200 - i, `Remplissage ${i}`, i % 2 ? "Sam Fictif" : "Lou Fictive"));
  const items = [
    item("q", 400, "Qui apporte les cônes de repère ?"),
    ...filler,
    item("r", 20, "Moi, je les prends demain.", "Lou Fictive", "q"),
    item("fin", 10, "Et pour la salle ?", "Sam Fictif"),
  ];
  for (let i = 0; i < items.length; i += 50) {
    const response = await page.request.post("/api/capture/messages", {
      headers: { Authorization: `Bearer ${created.token}` },
      data: {
        version: 2,
        platform: "WhatsApp",
        account: "compte-e2e-15a",
        chats: [{ id: "e2e-15a", type: "group", title: GROUP }],
        items: items.slice(i, i + 50),
      },
    });
    expect(response.ok()).toBe(true);
  }
  accountId = (await pool.query<{ id: string }>("SELECT id FROM message_accounts ORDER BY created_at DESC LIMIT 1")).rows[0]!.id;
});

test.afterAll(async () => {
  if (accountId) await pool?.query("DELETE FROM message_accounts WHERE id = $1", [accountId]).catch(() => {});
  if (tokenId) await revokeCaptureToken(pool, tokenId, "owner").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("une citation mène au message d'origine, plus haut que la page affichée, et on revient à la réponse", async () => {
  await openThread();
  await expect(bubble("Qui apporte les cônes de repère ?").filter({ hasNotText: "demain" })).toHaveCount(0);
  await capture("citation");
  await expectNoA11yViolations(page);
  await bubble("Moi, je les prends demain.")
    .getByRole("button", { name: /^Voir le message cité/ })
    .click();
  const origin = log().locator('.msg-row[data-target="true"]');
  await expect(origin).toContainText("Qui apporte les cônes de repère ?");
  await expect(origin).toBeInViewport();
  await page.getByRole("button", { name: "Revenir à la réponse" }).click();
  await expect(bubble("Moi, je les prends demain.")).toBeInViewport();
  await expect(page.getByRole("button", { name: "Revenir à la réponse" })).toHaveCount(0);
});

test("filtrer le groupe : réponses à mes messages, une personne, dates ; ce qui n'est pas transmis est dit", async () => {
  await page.getByRole("button", { name: "Filtrer", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Filtrer la conversation" });
  await expect(dialog.getByRole("listitem")).toHaveCount(1);
  await expect(dialog.getByRole("listitem")).toContainText("Moi, je les prends demain.");
  await expect(dialog).toContainText("ni les mentions, ni les administrateurs, ni les sondages");
  await capture("filtre");
  await expectNoA11yViolations(page);
  await dialog.getByLabel("Montrer").selectOption({ label: "Dates ou échéances" });
  await expect(dialog.getByRole("listitem")).toContainText(/parle du/);
  await dialog.getByLabel("Montrer").selectOption({ label: "Fichiers" });
  await expect(dialog).toContainText("Aucun message ne correspond");
  await dialog.getByLabel("Montrer").selectOption({ label: "Tous les messages" });
  await dialog.getByRole("combobox", { name: /^De/ }).selectOption({ label: "Vous" });
  await expect(dialog.getByRole("listitem")).toHaveCount(1);
  await dialog.getByRole("button", { name: /^Voir dans la conversation/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(log().locator('.msg-row[data-target="true"]')).toContainText("Qui apporte les cônes de repère ?");
});

test("enregistrer une bulle, la retrouver, revenir au message exact, la retirer", async () => {
  const row = log().locator('.msg-row[data-target="true"]');
  await row.getByRole("button", { name: /^Actions du message/ }).click();
  await page.getByRole("dialog", { name: "Actions du message" }).getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(row).toContainText("enregistré");
  await page.getByRole("navigation", { name: "Vues des messages" }).getByRole("link", { name: "Messages enregistrés" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Messages enregistrés" })).toBeVisible();
  const list = page.getByRole("region", { name: /^Enregistrés/ });
  await list.getByLabel("Chercher").fill("cones repere");
  await list.getByRole("button", { name: "Filtrer" }).click();
  await expect(page).toHaveURL(/q=cones/);
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await capture("liste");
  await expectNoA11yViolations(page);
  await list.getByRole("link", { name: /^Voir dans la conversation/ }).click();
  await expect(log().locator('.msg-row[data-target="true"]')).toContainText("Qui apporte les cônes de repère ?");
  await page.goto("/messages/enregistres");
  await page.getByRole("button", { name: /^Retirer/ }).click();
  await expect(page.getByText(/^Aucun message enregistré\./)).toBeVisible();
});

test("deux projets pour une conversation : choisie dans Infos, visible dans chacun ; téléphone en sombre", async () => {
  const projects = (
    await pool.query<{ id: string; label: string }>(
      `SELECT id, label FROM contexts WHERE archived_at IS NULL AND parent_id IS NULL
          AND id NOT IN ('perso','sante','sport','homestead','couple','famille','amis','foyer','vacances') ORDER BY position, id LIMIT 2`,
    )
  ).rows;
  const [main, other] = [projects[0]!, projects[1]!];
  await openThread();
  const infos = page.getByRole("dialog", { name: GROUP });
  const openProjects = async () => {
    await page.getByRole("button", { name: "Infos", exact: true }).click();
    await infos.getByRole("tab", { name: "Projets" }).click();
  };
  await openProjects();
  await expect(infos).toContainText("Choisis d'abord le projet principal");
  await page.keyboard.press("Escape");
  await pool.query("UPDATE message_threads SET context_id = $2 WHERE account_id = $1", [accountId, main.id]);
  await openThread();
  // La liste des conversations va jusqu'au bas de la carte : pas de grand vide sous elle quand le fil est long.
  const bottom = async (locator: ReturnType<typeof page.locator>) => {
    const box = (await locator.boundingBox())!;
    return Math.round(box.y + box.height);
  };
  const detail = page.getByRole("region", { name: "Détail du message" });
  expect((await detail.boundingBox())!.height).toBeGreaterThan(900);
  expect(
    Math.abs((await bottom(page.getByRole("region", { name: "Conversations" }).locator('[class*="rows"]'))) - (await bottom(detail))),
  ).toBeLessThanOrEqual(2);
  await openProjects();
  await infos.getByLabel(other.label, { exact: true }).check();
  await infos.getByRole("button", { name: "Enregistrer les projets" }).click();
  await expect(infos).toContainText("Projets enregistrés.");
  await capture("projets");
  await expectNoA11yViolations(page);
  for (const p of [main, other]) {
    await page.goto(`/messages?projet=${p.id}`);
    await expect(page.getByRole("region", { name: "Conversations" }).getByRole("button", { name: /Groupe Repères/ })).toHaveCount(1);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page
    .getByRole("region", { name: "Conversations" })
    .getByRole("button", { name: /Groupe Repères/ })
    .click();
  // Sur téléphone, la conversation est sous l'en-tête de la page.
  await bubble("Moi, je les prends demain.").scrollIntoViewIfNeeded();
  await capture("telephone");
  // Retour en haut avant la vérification : selon la hauteur du fil (un séparateur de jour en plus juste après
  // minuit), le bouton « Rattraper » restait à moitié glissé sous la barre fixe, ce qu'axe compte comme une
  // cible trop petite. Ce n'est qu'une position de défilement.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
