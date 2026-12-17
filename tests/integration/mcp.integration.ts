import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handleMcpMessage } from "@/actions/mcp";
import { runAction } from "@/actions/run";
import type { Agent } from "@/domains/agents/agents";
import { listAgentCalls } from "@/domains/agents/agents";
import { listProposals } from "@/domains/assistant/proposals";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Le protocole MCP de SYLAS (lot 17, partie 2) contre une vraie base : les
 * outils d'un agent suivent ses modules, `agir` passe par la passerelle (seul,
 * sur validation, refusé), et un refus revient lisible au modèle.
 */
let db: TestDatabase;
let agent: Agent;
const owner = { kind: "owner" } as const;
let next = 0;

beforeAll(async () => {
  db = await createTestDatabase("mcp");
  agent = (await runAction(db.pool, owner, "agents.create", { name: "Claude Code (essai)", client: "claude-code", modules: ["taches"] }))
    .agent;
});
afterAll(async () => {
  await db?.drop();
});

async function call(method: string, params: Record<string, unknown> = {}) {
  const response = await handleMcpMessage({ pool: db.pool, agent }, { jsonrpc: "2.0", id: ++next, method, params });
  return (response as { result: { content?: { text: string }[]; isError?: boolean; tools?: { name: string }[] } }).result;
}
const textOf = (result: { content?: { text: string }[] }) => result.content?.map((c) => c.text).join("\n") ?? "";

describe("outils d'un agent", () => {
  it("liste ses lectures et les trois outils pour agir", async () => {
    const tools = (await call("tools/list")).tools!.map((t) => t.name);
    expect(tools.sort()).toEqual(["actions_disponibles", "agir", "chercher", "decrire_action", "lister_taches"]);
  });

  it("décrit ses actions, avec leur règle et leur schéma", async () => {
    const list = textOf(await call("tools/call", { name: "actions_disponibles", arguments: { module: "taches" } }));
    expect(list).toContain("- tasks.create (seul)");
    expect(list).toContain("- tasks.plan (sur validation)");
    const schema = textOf(await call("tools/call", { name: "decrire_action", arguments: { action: "tasks.create" } }));
    expect(schema).toContain('"title"');
    const closed = await call("tools/call", { name: "decrire_action", arguments: { action: "calendar.event.create" } });
    expect(closed.isError).toBe(true);
  });

  it("agit seul, propose ce qui demande Alex, et dit clairement ce qui n'est pas fait", async () => {
    const done = await call("tools/call", {
      name: "agir",
      arguments: { action: "tasks.create", entree: { title: "Écrite par Claude Code (essai)" } },
    });
    expect(textOf(done)).toMatch(/^Fait \(identifiant [0-9a-f-]{36}\)\.$/);
    const id = /identifiant ([0-9a-f-]{36})/.exec(textOf(done))![1];
    const proposed = await call("tools/call", {
      name: "agir",
      arguments: { action: "tasks.plan", entree: { id, slot: { date: "2027-02-01", time: "09:00" } } },
    });
    expect(textOf(proposed)).toMatch(/^Pas fait : proposé à Alex/);
    expect((await listProposals(db.pool, { status: "proposed" })).some((p) => p.kind === "agent_action")).toBe(true);
    const refused = await call("tools/call", { name: "agir", arguments: { action: "members.invite", entree: { name: "Intrus" } } });
    expect(refused).toMatchObject({ isError: true });
    expect(textOf(refused)).toMatch(/^Refusé : /);
  });

  it("lit ce qui lui est ouvert, et le journal de l'agent garde chaque appel", async () => {
    expect(textOf(await call("tools/call", { name: "chercher", arguments: { texte: "Claude Code" } }))).toContain("Écrite par Claude Code");
    expect((await call("tools/call", { name: "mails_a_traiter", arguments: {} })).isError).toBe(true);
    const names = (await listAgentCalls(db.pool, agent.id, 50)).map((c) => `${c.name}:${c.outcome}`);
    expect(names).toEqual(expect.arrayContaining(["tasks.create:ok", "tasks.plan:proposed", "members.invite:denied", "chercher:ok"]));
  });
});
