import { expect, test, type Page } from "@playwright/test";
import { runAction } from "../../src/actions/run";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Parcours du lot 19 (hors ligne, ADR 0049) : Alex ouvre /hors-ligne une
 * fois en ligne (la copie chiffrée et la page se préparent), coupe le réseau,
 * recharge : la page vient du service worker, ses tâches de la copie. Il
 * coche une tâche, en ajoute une, écrit une note ; toute autre adresse le
 * ramène ici. Au retour du réseau, tout part, une seule fois. Enfin, une
 * tâche changée ailleurs pendant qu'il la modifiait donne un conflit qu'il
 * tranche.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const owner = { kind: "owner" } as const;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
});

test.afterAll(async () => {
  await page?.context().setOffline(false);
  await pool?.end();
  await page?.context().close();
});

async function taskStatus(title: string): Promise<string | undefined> {
  const row = await pool.query<{ status: string }>(
    `SELECT t.status FROM tasks t JOIN items i ON i.id = t.item_id WHERE i.title = $1 AND i.archived_at IS NULL`,
    [title],
  );
  return row.rows[0]?.status;
}

/** Attendre que le service worker ait gardé la page et ses fichiers. */
async function waitPrepared() {
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    registration.active?.postMessage({ type: "prepare-offline" });
    for (let i = 0; i < 100; i++) {
      if (await caches.match("/hors-ligne")) return;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error("page hors ligne jamais préparée");
  });
}

test("sans réseau, la copie se lit et s'enrichit, puis tout part au retour", async () => {
  await runAction(pool, owner, "tasks.create", { title: "Arroser les plantes (hors ligne)" });
  await page.goto("/hors-ligne");
  await expect(page.getByRole("heading", { level: 1, name: "Hors ligne" })).toBeVisible();
  await expect(page.getByText(/Dernière synchro :/)).toBeVisible();
  await expect(page.getByText("Arroser les plantes (hors ligne)")).toBeVisible();
  await expectNoA11yViolations(page);
  await waitPrepared();

  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Hors ligne" })).toBeVisible();
  await expect(page.getByText("Sans réseau")).toBeVisible();
  await expect(page.getByText("Arroser les plantes (hors ligne)")).toBeVisible();

  await page.getByRole("button", { name: "Marquer « Arroser les plantes (hors ligne) » comme faite" }).click();
  await page.getByLabel("Nouvelle tâche").fill("Acheter des piles (hors ligne)");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  await page.getByLabel("Nouvelle note").fill("Idées du train (hors ligne)");
  await page.getByRole("textbox", { name: "Texte", exact: true }).fill("Une première idée");
  await page.getByRole("button", { name: "Ajouter la note" }).click();
  await expect(page.getByText("3 modifications en attente.")).toBeVisible();
  await expect(page.getByText("Acheter des piles (hors ligne)")).toBeVisible();
  expect(await taskStatus("Arroser les plantes (hors ligne)")).toBe("todo");

  // Toute autre adresse ramène à la copie, en disant laquelle a manqué.
  await page.goto("/taches");
  await expect(page).toHaveURL(/\/hors-ligne\?depuis=%2Ftaches$/);
  await expect(page.getByText("La page /taches demande le réseau : voici ta copie hors ligne.")).toBeVisible();
  await expect(page.getByText("3 modifications en attente.")).toBeVisible();

  await page.context().setOffline(false);
  await expect(page.getByText("Rien en attente.")).toBeVisible({ timeout: 20_000 });
  expect(await taskStatus("Arroser les plantes (hors ligne)")).toBe("done");
  expect(await taskStatus("Acheter des piles (hors ligne)")).toBe("todo");
  const notes = await pool.query(`SELECT 1 FROM items WHERE title = 'Idées du train (hors ligne)'`);
  expect(notes.rowCount).toBe(1);
  // Une seconde synchro ne double rien.
  await page.getByRole("button", { name: "Synchroniser maintenant" }).click();
  await expect(page.getByText("Rien en attente.")).toBeVisible();
  expect((await pool.query(`SELECT 1 FROM items WHERE title = 'Acheter des piles (hors ligne)'`)).rowCount).toBe(1);
});

test("une tâche changée ailleurs donne un conflit, tranché par Alex", async () => {
  const task = (await runAction(pool, owner, "tasks.create", { title: "Appeler la banque (hors ligne)" })) as { id: string };
  await page.goto("/hors-ligne");
  await expect(page.getByText("Appeler la banque (hors ligne)")).toBeVisible();

  await page.context().setOffline(true);
  const row = page.locator(".task").filter({ hasText: "Appeler la banque (hors ligne)" });
  await row.getByText("Modifier").click();
  await row.getByLabel("Titre").fill("Appeler la banque avant midi");
  await row.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("1 modification en attente.")).toBeVisible();
  // Pendant ce temps, la tâche change sur le Mac.
  await runAction(pool, owner, "tasks.update", { id: task.id, patch: { title: "Appeler la banque (depuis le Mac)" } });

  await page.context().setOffline(false);
  const conflicts = page.getByRole("region", { name: /À trancher/ });
  await expect(conflicts.getByText(/« Appeler la banque avant midi » : la tâche a changé ailleurs/)).toBeVisible({ timeout: 20_000 });
  await expectNoA11yViolations(page);
  await conflicts.getByRole("button", { name: "Réappliquer ma modification" }).click();
  await expect(page.getByRole("region", { name: /À trancher/ })).toHaveCount(0);
  // « Rien en attente » était déjà affiché avant le clic : on attend le fait, en base.
  await expect
    .poll(async () => (await pool.query<{ title: string }>(`SELECT title FROM items WHERE id = $1`, [task.id])).rows[0]!.title, {
      timeout: 20_000,
    })
    .toBe("Appeler la banque avant midi");
  await expect(page.getByText("Rien en attente.")).toBeVisible();
});
