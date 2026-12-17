import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agentCatalog, callAgentAction, callAgentRead } from "@/actions/gateway";
import { runAction } from "@/actions/run";
import { authenticateAgent, listAgentCalls, type Agent } from "@/domains/agents/agents";
import { acceptProposal, listProposals } from "@/domains/assistant/proposals";
import { listAudit } from "@/lib/audit/audit";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Les agents (lot 17, ADR 0047 et 0050) contre une vraie base : un jeton
 * montré une fois, des modules ouverts, la matrice appliquée par le serveur
 * (seul, sur validation, interdit), l'arrêt général, la révocation, le débit
 * et le journal. Rien ici ne passe par l'interface : c'est la barrière.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;

beforeAll(async () => {
  db = await createTestDatabase("agents");
});
afterAll(async () => {
  await db?.drop();
});

async function newAgent(input: Record<string, unknown> = {}): Promise<{ agent: Agent; token: string }> {
  return runAction(db.pool, owner, "agents.create", { name: "Claude Desktop (essai)", modules: ["taches", "notes"], ...input });
}

describe("identité d'un agent", () => {
  it("ne garde que l'empreinte du jeton, qui n'ouvre que tant que l'agent vit", async () => {
    const { agent, token } = await newAgent();
    expect(token).toMatch(/^sylas_agt_/);
    const stored = await db.pool.query<{ token_hash: string }>(`SELECT token_hash FROM agents WHERE id = $1`, [agent.id]);
    expect(stored.rows[0]!.token_hash).not.toContain(token.slice(10));
    expect((await authenticateAgent(db.pool, token))?.id).toBe(agent.id);
    expect(await authenticateAgent(db.pool, `${token}x`)).toBeNull();
    await runAction(db.pool, owner, "agents.revoke", { id: agent.id });
    expect(await authenticateAgent(db.pool, token)).toBeNull();
    await db.pool.query(`UPDATE agents SET revoked_at = NULL, expires_at = now() - interval '1 minute' WHERE id = $1`, [agent.id]);
    expect(await authenticateAgent(db.pool, token)).toBeNull();
  });

  it("santé, journal et finances ne s'ouvrent jamais, même par la base", async () => {
    await expect(newAgent({ modules: ["sante"] })).rejects.toMatchObject({ name: "ZodError" });
    await expect(db.pool.query(`UPDATE agents SET modules = '{finances}'`)).rejects.toThrow(/check/i);
  });

  it("aucune IA ne crée d'agent ni ne change ses propres règles", async () => {
    const { agent } = await newAgent();
    for (const principal of [{ kind: "agent", agentId: "assistant" } as const, { kind: "agent", agentId: agent.id } as const]) {
      await expect(runAction(db.pool, principal, "agents.create", { name: "Intrus" })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        runAction(db.pool, principal, "agents.policy.set", { agentId: agent.id, action: "tasks.plan", policy: "autonomous" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    // Une action interdite aux agents ne s'ouvre à aucun agent, même par Alex.
    await expect(
      runAction(db.pool, owner, "agents.policy.set", { agentId: agent.id, action: "members.invite", policy: "autonomous" }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });
});

describe("la matrice d'autonomie, appliquée par le serveur", () => {
  let agent: Agent;
  beforeAll(async () => {
    agent = (await newAgent()).agent;
  });

  it("le catalogue ne montre que les modules ouverts et jamais une action interdite", async () => {
    const catalog = await agentCatalog(db.pool, agent);
    const names = catalog.actions.map((a) => a.name);
    expect(names).toContain("tasks.create");
    expect(catalog.actions.find((a) => a.name === "tasks.plan")?.policy).toBe("validation");
    expect(names.some((n) => n.startsWith("calendar.") || n.startsWith("health.") || n.startsWith("agents."))).toBe(false);
    expect(catalog.tools.map((t) => t.name).sort()).toEqual(["chercher", "lister_taches"]);
    expect(catalog.actions.find((a) => a.name === "tasks.create")?.inputSchema).toMatchObject({ type: "object" });
  });

  it("« seul » s'exécute, au nom de l'IA, et va au journal de l'agent", async () => {
    const result = await callAgentAction(db.pool, agent, "tasks.create", { title: "Relancer le fournisseur (agent)" });
    expect(result).toMatchObject({ status: "done", id: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    const created = await db.pool.query(`SELECT actor FROM events WHERE type = 'item.created' AND item_id = $1`, [
      (result as { id: string }).id,
    ]);
    expect(created.rows[0]?.actor).toBe("ai");
    expect((await listAgentCalls(db.pool, agent.id))[0]).toMatchObject({ kind: "action", name: "tasks.create", outcome: "ok" });
  });

  it("« sur validation » devient une proposition ; Alex la valide, et seulement alors l'action s'exécute", async () => {
    const task = await runAction(db.pool, owner, "tasks.create", { title: "Avant (essai)" });
    await runAction(db.pool, owner, "agents.policy.set", { agentId: agent.id, action: "tasks.update", policy: "validation" });
    const result = await callAgentAction(db.pool, agent, "tasks.update", { id: task.id, patch: { title: "Après (essai)" } });
    expect(result).toMatchObject({ status: "proposed" });
    const proposal = (await listProposals(db.pool, { status: "proposed" })).find((p) => p.kind === "agent_action")!;
    // La phrase est écrite par SYLAS (nom de l'agent, résumé de l'action) ; les paramètres sont cités, entre guillemets.
    expect(proposal.summary).toMatch(/^L'agent « Claude Desktop \(essai\) » demande : Modifier une tâche/);
    expect(proposal.summary).toContain(`id : « ${task.id} », patch : « {"title":"Après (essai)"} »`);
    const before = await db.pool.query(`SELECT title FROM items WHERE id = $1`, [task.id]);
    expect(before.rows[0].title).toBe("Avant (essai)");
    await acceptProposal(db.pool, proposal.id, "owner");
    const after = await db.pool.query(`SELECT title FROM items WHERE id = $1`, [task.id]);
    expect(after.rows[0].title).toBe("Après (essai)");
  });

  it("une proposition validée après la révocation de l'agent ne s'exécute pas", async () => {
    const { agent: other } = await newAgent({ name: "Agent révoqué (essai)" });
    const task = await runAction(db.pool, owner, "tasks.create", { title: "Rien ne bouge (essai)" });
    const proposed = await callAgentAction(db.pool, other, "tasks.plan", { id: task.id, slot: { date: "2027-01-04", time: "10:00" } });
    expect(proposed.status).toBe("proposed");
    await runAction(db.pool, owner, "agents.revoke", { id: other.id });
    const decided = await acceptProposal(db.pool, (proposed as { proposalId: string }).proposalId, "owner");
    expect(decided).toMatchObject({ status: "failed", error: expect.stringContaining("pas actif") });
    const planned = await db.pool.query(`SELECT 1 FROM events WHERE item_id = $1 AND type <> 'item.created'`, [task.id]);
    expect(planned.rowCount).toBe(0);
  });

  it("« interdit » et un module fermé sont refusés, et inscrits à l'audit", async () => {
    await runAction(db.pool, owner, "agents.policy.set", { agentId: agent.id, action: "tasks.archive", policy: "forbidden" });
    const task = await runAction(db.pool, owner, "tasks.create", { title: "À garder (essai)" });
    await expect(callAgentAction(db.pool, agent, "tasks.archive", { id: task.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(callAgentAction(db.pool, agent, "calendar.event.create", {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(callAgentAction(db.pool, agent, "health.profile.save", {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(callAgentAction(db.pool, agent, "n_existe.pas", {})).rejects.toMatchObject({ code: "NOT_FOUND" });
    const denied = (await listAudit(db.pool, { limit: 30 })).filter((a) => a.action === "action.denied");
    expect(denied.map((a) => a.details)).toEqual(
      expect.arrayContaining([expect.objectContaining({ action: "tasks.archive", principal: "agent", agent: agent.id })]),
    );
    const calls = await listAgentCalls(db.pool, agent.id);
    expect(calls.filter((c) => c.outcome === "denied").map((c) => c.name)).toEqual(
      expect.arrayContaining(["tasks.archive", "calendar.event.create", "inconnu"]),
    );
  });

  it("lit les modules ouverts, et rien d'autre", async () => {
    await runAction(db.pool, owner, "tasks.create", { title: "Préparer le dossier ADEPS (essai)" });
    const tasks = await callAgentRead(db.pool, agent, "lister_taches", { vue: "a-venir" });
    expect(tasks.external).toBe(false);
    await expect(callAgentRead(db.pool, agent, "mails_a_traiter", {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(callAgentRead(db.pool, agent, "dernier_texte", { type: "morning" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const found = await callAgentRead(db.pool, agent, "chercher", { texte: "ADEPS" });
    expect(found.content).toContain("Préparer le dossier ADEPS (essai)");
  });
});

describe("arrêt général et débit", () => {
  it("l'arrêt général coupe tous les agents, l'assistant compris, jusqu'à la reprise", async () => {
    const { agent } = await newAgent({ name: "Agent arrêté (essai)" });
    await runAction(db.pool, owner, "agents.pause", { paused: true });
    await expect(callAgentAction(db.pool, agent, "tasks.create", { title: "Pendant l'arrêt" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(callAgentRead(db.pool, agent, "lister_taches", { vue: "a-venir" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      runAction(db.pool, { kind: "agent", agentId: "assistant" }, "tasks.create", { title: "Pendant l'arrêt" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await runAction(db.pool, owner, "agents.pause", { paused: false });
    await expect(callAgentAction(db.pool, agent, "tasks.create", { title: "Après la reprise (essai)" })).resolves.toMatchObject({
      status: "done",
    });
    const audit = (await listAudit(db.pool, { limit: 50 })).map((a) => a.action);
    expect(audit).toEqual(expect.arrayContaining(["agents.paused", "agents.resumed"]));
  });

  it("un agent ne dépasse pas son débit par minute", async () => {
    const { agent } = await newAgent({ name: "Agent pressé (essai)", perMinute: 3 });
    for (let i = 0; i < 3; i++) await callAgentRead(db.pool, agent, "lister_taches", { vue: "a-venir" });
    await expect(callAgentRead(db.pool, agent, "lister_taches", { vue: "a-venir" })).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect((await listAgentCalls(db.pool, agent.id))[0]?.outcome).toBe("limited");
  });

  it("un agent modifié garde ce qu'on ne lui change pas", async () => {
    const { agent } = await newAgent({ name: "Agent à régler (essai)", perDay: 50 });
    const updated = await runAction(db.pool, owner, "agents.update", { id: agent.id, patch: { perMinute: 5 } });
    expect(updated).toMatchObject({ perMinute: 5, perDay: 50, modules: ["notes", "taches"] });
  });
});
