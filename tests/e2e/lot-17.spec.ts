import { expect, request, test, type APIRequestContext, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Parcours du lot 17 (agents, ADR 0047 et 0050) : Alex crée un agent dans
 * Réglages › Agents et range son jeton ; l'agent, par l'API qu'utilisera le
 * serveur MCP du Mac, lit ses tâches, en crée une seule, et propose de placer
 * une tâche dans l'agenda — la proposition attend dans « À valider ». Alex
 * interdit une action à cet agent, pose l'arrêt général, puis le révoque :
 * chaque geste vaut tout de suite. Les gestes d'Alex demandent une connexion
 * récente : le test la « reconfirme » en rajeunissant la session en base.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let api: APIRequestContext;
let token = "";

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  // L'agent n'a ni cookie ni session : seulement son jeton.
  api = await request.newContext({ baseURL: E2E_BASE_URL });
});

test.afterAll(async () => {
  await api?.dispose();
  await pool?.end();
  await page?.context().close();
});

async function reconfirm() {
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
}

const auth = () => ({ Authorization: `Bearer ${token}` });

test("Alex crée un agent : le jeton n'est montré qu'une fois", async () => {
  await reconfirm();
  await page.goto("/reglages/agents");
  await expect(page.getByRole("heading", { name: "Agents", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);

  const form = page.getByRole("form", { name: "Créer un agent" });
  await form.getByLabel("Nom de l'agent").fill("Claude Desktop (e2e)");
  // Tâches, agenda et notes sont cochés d'office ; santé, journal et finances ne sont pas proposés.
  await expect(form.getByRole("checkbox", { name: "Tâches", exact: true })).toBeChecked();
  await expect(form.getByRole("checkbox", { name: /Santé/ })).toHaveCount(0);
  await form.getByRole("button", { name: "Créer l'agent" }).click();
  const shown = page.getByRole("status").filter({ hasText: "plus jamais affiché" });
  token = (await shown.locator("code.token").innerText()).trim();
  expect(token).toMatch(/^sylas_agt_/);
  await shown.getByRole("button", { name: "J'ai rangé le jeton" }).click();
  await expect(page.getByText(/sylas_agt_/)).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Agents" })).toContainText("Claude Desktop (e2e)");
  await expectNoA11yViolations(page);
});

test("l'agent lit ce qui lui est ouvert, agit seul ou propose, selon la matrice", async () => {
  expect((await api.get("/api/agents/v1")).status()).toBe(401);
  const catalog = await api.get("/api/agents/v1", { headers: auth() });
  expect(catalog.status()).toBe(200);
  const body = (await catalog.json()) as { actions: { name: string; policy: string }[]; tools: { name: string }[] };
  expect(body.actions.find((a) => a.name === "tasks.create")?.policy).toBe("autonomous");
  expect(body.actions.some((a) => a.name.startsWith("health."))).toBe(false);
  expect(body.tools.map((t) => t.name)).not.toContain("mails_a_traiter");

  const created = await api.post("/api/agents/v1/actions/tasks.create", { headers: auth(), data: { title: "Tâche d'un agent (e2e-17)" } });
  expect(created.status()).toBe(200);
  const { id } = (await created.json()) as { id: string };
  const read = await api.post("/api/agents/v1/lire/chercher", { headers: auth(), data: { texte: "e2e-17" } });
  expect(((await read.json()) as { content: string }).content).toContain("Tâche d'un agent (e2e-17)");
  expect((await api.post("/api/agents/v1/lire/mails_a_traiter", { headers: auth(), data: {} })).status()).toBe(403);

  const plan = await api.post("/api/agents/v1/actions/tasks.plan", {
    headers: auth(),
    data: { id, slot: { date: "2027-02-01", time: "10:00", durationMinutes: 30 } },
  });
  expect(plan.status()).toBe(202);
  await page.goto("/assistant#propositions");
  await expect(page.getByText(/L'agent « Claude Desktop \(e2e\) » demande : Placer une tâche/).first()).toBeVisible();
  await expectNoA11yViolations(page);
});

test("une règle, l'arrêt général et la révocation valent tout de suite", async () => {
  await reconfirm();
  await page.goto("/reglages/agents");
  const agentRow = page.getByRole("list", { name: "Agents" }).getByRole("listitem").filter({ hasText: "Claude Desktop (e2e)" });
  await agentRow.getByText(/^Règles par action/).click();
  await agentRow.getByRole("combobox", { name: "Règle pour tasks.create" }).selectOption("forbidden");
  await expect(page.getByText("Règle enregistrée.")).toBeVisible();
  expect((await api.post("/api/agents/v1/actions/tasks.create", { headers: auth(), data: { title: "Refusée (e2e-17)" } })).status()).toBe(
    403,
  );

  await page.getByRole("button", { name: "Arrêter tous les agents" }).click();
  await expect(page.getByRole("button", { name: "Reprendre les agents" })).toBeVisible();
  expect((await api.get("/api/agents/v1", { headers: auth() })).status()).toBe(403);
  await page.getByRole("button", { name: "Reprendre les agents" }).click();
  await expect(page.getByRole("button", { name: "Arrêter tous les agents" })).toBeVisible();
  expect((await api.get("/api/agents/v1", { headers: auth() })).status()).toBe(200);

  page.once("dialog", (dialog) => void dialog.accept());
  await agentRow.getByRole("button", { name: "Révoquer Claude Desktop (e2e)" }).click();
  await expect(agentRow).toContainText("révoqué");
  expect((await api.get("/api/agents/v1", { headers: auth() })).status()).toBe(401);
  await agentRow.getByText(/^Journal/).click();
  await expect(agentRow.getByRole("table")).toContainText("refusé");
  await expectNoA11yViolations(page);
});
