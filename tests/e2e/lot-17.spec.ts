import { spawn } from "node:child_process";
import { expect, request, test, type APIRequestContext, type Page } from "@playwright/test";
import { runAction } from "../../src/actions/run";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Parcours du lot 17 (agents, ADR 0047 et 0050) : Alex crée un agent dans
 * Réglages › Agents et range son jeton ; l'agent, par l'API qu'utilisera le
 * serveur MCP du Mac, lit ses tâches, en crée une seule, et propose de placer
 * une tâche dans l'agenda — la proposition attend dans « À valider ». Alex
 * interdit une action à cet agent, pose l'arrêt général, puis le révoque :
 * chaque geste vaut tout de suite. Enfin, partie 2 : Claude Code parle MCP à
 * SYLAS directement, Claude Desktop par le pont (lancé ici comme il le
 * ferait), et l'extension se télécharge avec l'adresse de SYLAS déjà remplie.
 * Les gestes d'Alex demandent une connexion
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
  token = (await shown.locator("code.token").first().innerText()).trim();
  expect(token).toMatch(/^sylas_agt_/);
  // Avec le jeton : la commande de Claude Code (jeton compris) et l'extension de Claude Desktop.
  await expect(shown.locator("code.token").nth(1)).toContainText(`claude mcp add --transport http sylas ${E2E_BASE_URL}/api/agents/v1/mcp`);
  await expect(shown.getByRole("link", { name: "l'extension SYLAS" })).toHaveAttribute("href", "/api/agents/extension");
  await shown.getByRole("button", { name: "J'ai rangé le jeton" }).click();
  await expect(page.getByText(token)).toHaveCount(0);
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

/** Un message MCP à l'adresse de Claude Code ; rend le résultat. */
async function mcp(key: string, id: number, method: string, params: Record<string, unknown> = {}) {
  const response = await api.post("/api/agents/v1/mcp", {
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json, text/event-stream" },
    data: { jsonrpc: "2.0", id, method, params },
  });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { result: Record<string, unknown> }).result;
}

test("Claude Code parle MCP à SYLAS, Claude Desktop par le pont, et l'extension se télécharge", async () => {
  const { token: key } = await runAction(pool, { kind: "owner" }, "agents.create", {
    name: "Claude Code (e2e)",
    client: "claude-code",
    modules: ["taches"],
  });

  // Claude Code : HTTP direct, derrière Tailscale.
  expect((await mcp(key, 1, "initialize", { protocolVersion: "2025-06-18" })).serverInfo).toMatchObject({ name: "sylas" });
  const notified = await api.post("/api/agents/v1/mcp", {
    headers: { Authorization: `Bearer ${key}` },
    data: { jsonrpc: "2.0", method: "notifications/initialized" },
  });
  expect(notified.status()).toBe(202);
  const tools = (await mcp(key, 2, "tools/list")).tools as { name: string }[];
  expect(tools.map((t) => t.name)).toContain("agir");
  const done = (await mcp(key, 3, "tools/call", {
    name: "agir",
    arguments: { action: "tasks.create", entree: { title: "Par Claude Code (e2e-17)" } },
  })) as { content: { text: string }[] };
  expect(done.content[0]!.text).toMatch(/^Fait/);
  // Une page web ne parle pas au serveur MCP à travers le navigateur d'Alex.
  const foreign = await api.post("/api/agents/v1/mcp", {
    headers: { Authorization: `Bearer ${key}`, Origin: "https://ailleurs.example.test" },
    data: { jsonrpc: "2.0", id: 4, method: "ping" },
  });
  expect(foreign.status()).toBe(403);

  // Claude Desktop : le pont, lancé comme Claude Desktop le lance, avec l'adresse et le jeton en variables.
  const bridge = spawn(process.execPath, ["mcp/server/index.js"], {
    env: { ...process.env, SYLAS_URL: E2E_BASE_URL, SYLAS_AGENT_TOKEN: key },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const answers = new Map<number, Record<string, unknown>>();
  let buffer = "";
  bridge.stdout.on("data", (chunk: Buffer) => {
    buffer += chunk.toString();
    for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
      const message = JSON.parse(buffer.slice(0, end)) as { id: number };
      answers.set(message.id, message);
      buffer = buffer.slice(end + 1);
    }
  });
  bridge.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 10, method: "initialize", params: { protocolVersion: "2025-06-18" } })}\n`);
  bridge.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  bridge.stdin.write(
    `${JSON.stringify({ jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "chercher", arguments: { texte: "e2e-17" } } })}\n`,
  );
  await expect.poll(() => answers.size, { timeout: 15_000 }).toBe(2);
  bridge.stdin.end();
  expect(answers.get(10)).toMatchObject({ result: { serverInfo: { name: "sylas" } } });
  expect(JSON.stringify(answers.get(11))).toContain("Par Claude Code (e2e-17)");

  // L'extension : une archive ZIP, l'adresse de SYLAS remplie, aucun jeton dedans.
  const extension = await page.request.get("/api/agents/extension");
  expect(extension.status()).toBe(200);
  expect(extension.headers()["content-disposition"]).toContain("sylas.mcpb");
  const archive = await extension.body();
  expect(archive.subarray(0, 2).toString()).toBe("PK");
  expect(archive.toString("latin1")).toContain('"default": "http://localhost');
  expect(archive.toString("latin1")).not.toContain(key);
  expect((await api.get("/api/agents/extension")).status()).toBe(401);
});
